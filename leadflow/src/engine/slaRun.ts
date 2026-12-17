import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import type { CrmLead, CrmTask } from "@/domain/types";
import { audit, getSettings } from "@/lib/store";
import { fmtLocal } from "@/lib/time";
import { notify } from "@/modules/notifications";
import { crmAvailability } from "./reconcile";
import { evaluateSla, SLA_STATES, type SlaState } from "./sla";

const { enquiries, crmRecords } = schema;
const LIVE: SlaState[] = ["on_track", "at_risk", "unknown"];

/**
 * Re-evaluate SLA clocks. With ids: those enquiries. Without: every enquiry whose clock can still move
 * (never evaluated, or on track / at risk / unknown). Breaches and warnings raise one alert per enquiry and state.
 */
export async function runSla(db: Db, opts: { ids?: string[]; now?: Date } = {}) {
  const now = opts.now ?? new Date(), st = await getSettings(db);
  const escalating = st.sla.policies.some((p) => p.escalateAfterMinutes > 0);
  const where = opts.ids ? (opts.ids.length ? inArray(enquiries.id, opts.ids) : sql`false`)
    : and(sql`${enquiries.resolution} is distinct from 'merged'`, or(isNull(enquiries.sla), inArray(sql`${enquiries.sla}->>'state'`, LIVE),
      // Open breaches are looked at again only while an escalation could still be due.
      escalating ? and(sql`${enquiries.sla}->>'state' = 'breached'`, isNull(enquiries.resolvedAt), sql`${enquiries.submittedAt} >= ${new Date(now.getTime() - 60 * 86400_000)}`) : undefined));
  const rows = await db.select().from(enquiries).where(where);
  if (!rows.length) return { evaluated: 0, changed: 0, alerts: 0, escalated: 0 };
  const crm = await crmAvailability(db, now);
  const ids = [...new Set(rows.flatMap((r) => [r.dynamicsLeadId, ...r.dynamicsTaskIds]).filter(Boolean))] as string[];
  const recs = new Map((ids.length ? await db.select().from(crmRecords).where(inArray(crmRecords.id, ids)) : []).map((r) => [r.id, r.data]));
  let changed = 0, alerts = 0, escalated = 0;
  for (const e of rows) {
    const lead = e.dynamicsLeadId ? (recs.get(e.dynamicsLeadId) as unknown as CrmLead | undefined) : undefined;
    const tasks = e.dynamicsTaskIds.map((t) => recs.get(t) as unknown as CrmTask | undefined).filter(Boolean) as CrmTask[];
    const r = evaluateSla({ now, settings: st, enquiry: e, lead, existingCustomer: !lead && !!(e.dynamicsContactId || e.dynamicsAccountId), tasks, crmAvailable: crm.available });
    const before = e.sla?.state;
    await db.update(enquiries).set({ sla: r }).where(eq(enquiries.id, e.id));
    // Second level: still breached and outstanding long enough after the due time. One alert per enquiry.
    const esc = st.sla.policies.find((p) => p.id === r.policyId)?.escalateAfterMinutes ?? 0;
    const late = r.state === "breached" && esc > 0 ? r.milestones.find((x) => x.state === "breached" && now.getTime() - new Date(x.dueAt).getTime() >= esc * 60000) : undefined;
    if (late) {
      const out = await notify(db, {
        kind: "sla_escalated", severity: "critical", title: `ENQ-${e.ref}: escalated — ${late.label.toLowerCase()} still outstanding`,
        body: `Breached at ${fmtLocal(late.dueAt, st.scheduling.timezone)} and not done ${esc} minutes later. Policy “${r.policyName}”.`,
        link: `/enquiries/${e.id}`, entity: { type: "enquiry", id: e.id }, department: e.department, dedupeKey: `sla:${e.id}:escalated`, extraRecipients: st.notifications.escalationRecipients,
      }, now);
      if (out === "created") { alerts++; escalated++; await audit(db, "system:sla", "sla.escalated", { type: "enquiry", id: e.id }, { ref: e.ref, policy: r.policyId, dueAt: late.dueAt, afterMinutes: esc }); }
    }
    if (before === r.state) continue;
    changed++;
    if (r.state === "breached" || r.state === "at_risk" || before === "breached") await audit(db, "system:sla", "sla.state_changed", { type: "enquiry", id: e.id }, { ref: e.ref, from: before ?? null, to: r.state, policy: r.policyId, dueAt: r.dueAt });
    if (r.state === "breached" || r.state === "at_risk") {
      const m = r.milestones.find((x) => x.state === r.state)!;
      const out = await notify(db, {
        kind: r.state === "breached" ? "sla_breached" : "sla_at_risk", severity: r.state === "breached" ? "critical" : "warning",
        title: `ENQ-${e.ref}: ${m.label.toLowerCase()} — ${SLA_STATES[r.state].label.toLowerCase()}`, body: `${m.note} Policy “${r.policyName}”.`,
        link: `/enquiries/${e.id}`, entity: { type: "enquiry", id: e.id }, department: e.department, dedupeKey: `sla:${e.id}:${r.state}`,
      }, now);
      if (out === "created") alerts++;
    }
  }
  return { evaluated: rows.length, changed, alerts, escalated };
}
