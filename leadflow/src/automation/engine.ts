import { and, eq, inArray, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { crmProviderFor } from "@/connectors/registry";
import { sendMail } from "@/connectors/graphMail";
import { ACTION_TYPES, CRM_WRITE_ACTIONS, EXCEPTION_STATUSES, type ActionType, type CrmLead, type CrmTask, type EnquiryStatus } from "@/domain/types";
import { env } from "@/lib/env";
import { ConnectorError } from "@/lib/http";
import { audit, getSettings } from "@/lib/store";
import { getAppToken } from "@/lib/tokens";
import { assignRoles } from "@/engine/ingest";
import { reconcile } from "@/engine/reconcile";
import { buildContext, upsertCrm } from "@/engine/sync";
import { recommendOwner } from "@/engine/allocation";
import { addBusinessMinutes } from "@/engine/calendar";
import { calendarOf } from "@/engine/sla";
import { localDay } from "@/lib/time";
import { notify } from "@/modules/notifications";
import { sha256 } from "@/lib/crypto";
import type { CrmOwner } from "@/domain/types";

const { actions, automationRules, enquiries, sourceEvents, eventRefs, sources, crmRecords } = schema;
type Enquiry = typeof enquiries.$inferSelect;
type Action = typeof actions.$inferSelect;

const fill = (tpl: string, e: Enquiry) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(({ ref: `ENQ-${e.ref}`, contactName: e.contactName ?? "unknown contact", company: e.company ?? "", email: e.email ?? "", phone: e.phone ?? "", source: e.originalSource, department: e.department ?? "", form: e.formName ?? "", description: (e.description ?? "").slice(0, 1500) } as Record<string, string>)[k] ?? "")).trim();

/** What a reviewer saw when a proposal was made. If any of it changes, the proposal must be looked at again before it can be approved. */
export const basisOf = (e: Pick<Enquiry, "status" | "dynamicsLeadId" | "contactName" | "email" | "phone" | "company" | "category">) =>
  sha256([e.status, e.dynamicsLeadId ?? "", e.contactName ?? "", e.email ?? "", e.phone ?? "", e.company ?? "", e.category].join("|")).slice(0, 32);

export type TaskTemplate = Awaited<ReturnType<typeof getSettings>>["tasks"]["templates"][number];
/** The named template, or (when allowed) the most specific enabled one whose department and category both fit. */
export function pickTaskTemplate(templates: TaskTemplate[], e: { department?: string | null; category?: string | null }, id?: string, allowAuto = true): TaskTemplate | undefined {
  const on = templates.filter((t) => t.enabled);
  if (id) return on.find((t) => t.id === id);
  if (!allowAuto) return undefined;
  return on.filter((t) => (!t.department || t.department === e.department) && (!t.category || t.category === e.category))
    .sort((a, b) => Number(!!b.department) + Number(!!b.category) - Number(!!a.department) - Number(!!a.category))[0];
}

type RuleLike = Pick<typeof automationRules.$inferSelect, "trigger" | "conditions">;
type RuleSubject = Pick<Enquiry, "status" | "department" | "originalSource" | "category" | "submittedAt" | "sla">;
/** Whether a rule's trigger and conditions fit an enquiry as it stands. The one definition used by proposals, replay and conflict checks. */
export function ruleMatches(r: RuleLike, e: RuleSubject, now: Date): boolean {
  const c = r.conditions;
  if (r.trigger in SLA_TRIGGERS) { if (e.sla?.state !== r.trigger.slice(4)) return false; }
  else if (r.trigger !== "any" && r.trigger !== e.status) return false;
  if (r.trigger === "any" && !EXCEPTION_STATUSES.includes(e.status as EnquiryStatus)) return false;
  if (c.department && c.department !== e.department) return false;
  if (c.originalSource && c.originalSource !== e.originalSource) return false;
  if (c.category && c.category !== e.category) return false;
  if (c.minAgeMinutes && (now.getTime() - e.submittedAt.getTime()) / 60000 < c.minAgeMinutes) return false;
  return true;
}

/** Rule triggers that are not enquiry statuses. */
export const SLA_TRIGGERS = { sla_at_risk: "SLA at risk", sla_breached: "SLA breached" } as const;

/**
 * Evaluate rules for enquiries and record what each rule proposes. Nothing here writes to any
 * external system: proposals wait in the approval centre (or are logged as dry runs).
 * The idempotency key (rule + enquiry) guarantees a rule proposes an action for an enquiry once.
 */
export async function proposeActions(db: Db, enquiryIds: string[], now = new Date()): Promise<number> {
  const st = await getSettings(db);
  if (st.automation.killSwitch || !enquiryIds.length) return 0;
  const rules = (await db.select().from(automationRules).where(eq(automationRules.enabled, true))).sort((a, b) => a.sortOrder - b.sortOrder);
  const rows = await db.select().from(enquiries).where(inArray(enquiries.id, enquiryIds));
  // Loaded once, and only if an owner recommendation is needed.
  let alloc: { owners: Map<string, CrmOwner>; open: Map<string, number> } | undefined;
  const allocation = async () => {
    if (alloc) return alloc;
    const recs = await db.select({ entity: crmRecords.entity, id: crmRecords.id, data: crmRecords.data }).from(crmRecords).where(inArray(crmRecords.entity, ["owner", "lead"]));
    const open = new Map<string, number>();
    for (const r of recs) { const l = r.data as unknown as CrmLead; if (r.entity === "lead" && l.state === "open" && l.ownerId) open.set(l.ownerId, (open.get(l.ownerId) ?? 0) + 1); }
    return (alloc = { owners: new Map(recs.filter((r) => r.entity === "owner").map((r) => [r.id, r.data as unknown as CrmOwner])), open });
  };
  let n = 0;
  for (const e of rows) {
    if (e.resolvedAt) continue;
    for (const r of rules) {
      if (!ruleMatches(r, e, now)) continue;
      const p = r.params as Record<string, unknown>, rec = (e.recommendation?.params ?? {}) as Record<string, unknown>;
      let payload: Record<string, unknown> = {};
      const type = r.action as ActionType;
      if (type === "create_task") {
        const regardingId = rec.regardingId ?? e.dynamicsLeadId ?? e.dynamicsContactId, regardingType = rec.regardingType ?? (e.dynamicsLeadId ? "lead" : "contact");
        if (!regardingId) continue; // a task needs a CRM record to hang from
        // A task template (Dynamics Tasks page) supplies wording and a working-time due date when the rule names one
        // with "templateId", or when the rule has no subject of its own and a template matches the enquiry.
        const tpl = pickTaskTemplate(st.tasks.templates, e, typeof p.templateId === "string" ? p.templateId : undefined, p.subject == null);
        if (tpl) payload = { subject: fill(tpl.subject, e), description: fill(tpl.description, e), dueAt: addBusinessMinutes(now, tpl.dueWorkingMinutes, calendarOf(st)).toISOString(), dueBasis: `${tpl.dueWorkingMinutes} working minutes (template “${tpl.name}”)`, templateId: tpl.id, priority: tpl.priority, category: p.category ?? tpl.category, ownerId: p.ownerId, ownerType: p.ownerType, regardingId, regardingType };
        else payload = { subject: fill(String(p.subject ?? "Follow up enquiry {{ref}}"), e), description: fill(String(p.description ?? "{{description}}"), e), dueInHours: Number(p.dueInHours ?? 24), priority: Number(p.priority ?? 1), category: p.category, ownerId: p.ownerId, ownerType: p.ownerType, regardingId, regardingType };
      } else if (type === "create_lead") {
        const parts = (e.contactName ?? "").trim().split(/\s+/);
        payload = { firstName: parts.length > 1 ? parts.slice(0, -1).join(" ") : undefined, lastName: parts.at(-1) || e.email || "Unknown", email: e.email, phone: e.phone, company: e.company, subject: fill(String(p.subject ?? "{{form}} enquiry ({{ref}})"), e), description: (e.description ?? "").slice(0, 1900), sourceRef: `ENQ-${e.ref}` };
      } else if (type === "assign_owner") {
        const { owners, open } = await allocation(), rec = recommendOwner(e, st, owners, open, localDay(now, st.scheduling.timezone));
        payload = { department: e.department, recommendedOwnerId: rec.ownerId, recommendedOwner: rec.ownerName ?? "no recommendation", reasoning: rec.reasons.join(" "), notSuggested: rec.skipped, suggestedOwnerIds: st.crm.departmentOwners[e.department ?? ""] ?? [], leadId: e.dynamicsLeadId };
      } else if (type === "notify" || type === "escalate") {
        payload = { to: (p.recipients as string[] | undefined) ?? st.reports.recipients, subject: fill(String(p.subject ?? "LeadFlow: {{ref}} needs attention"), e), status: e.status };
      } else continue;
      // A rule can never approve its own Dynamics write, whatever its row says: those always wait for a person.
      const auto = !r.requiresApproval && !r.dryRun && !CRM_WRITE_ACTIONS.includes(type);
      const [ins] = await db.insert(actions).values({
        enquiryId: e.id, type, ruleId: r.id, summary: `${ACTION_TYPES[type]} — ${e.contactName ?? e.email ?? "unknown contact"} (ENQ-${e.ref}) · rule “${r.name}”`, payload,
        idempotencyKey: `rule:${r.id}:${e.id}`, basis: basisOf(e), createdAt: now, dryRun: r.dryRun, status: r.dryRun ? "dry_run" : auto ? "approved" : "pending",
        ...(auto ? { decidedBy: `rule:${r.name}`, decidedAt: now } : {}),
      }).onConflictDoNothing().returning({ id: actions.id });
      if (ins) n++;
    }
  }
  return n;
}

export type ExecOutcome = { status: Action["status"] | "blocked"; message: string; retryable?: boolean };

/** Why a Dynamics write may not happen right now, or null if every gate is open. */
export function writeGate(st: Awaited<ReturnType<typeof getSettings>>, crm?: { mode: string; enabled: boolean }): string | null {
  if (st.automation.killSwitch) return "the emergency stop is engaged";
  if (!crm?.enabled) return "no enabled Dynamics 365 connection";
  if (!st.automation.writesEnabled) return "Dynamics writes are switched off (Automation Rules page)";
  if (crm.mode !== "mock" && !env.dynamicsWriteEnabled) return "the DYNAMICS_WRITE_ENABLED environment gate is not set for this deployment";
  return null;
}

/**
 * Execute one approved action exactly once.
 * The row is claimed atomically (approved -> executing); a second worker, a retry or a double click
 * finds nothing to claim. If the process dies between the Dynamics call and the status update the
 * action stays "executing" and is surfaced for manual verification rather than blindly re-sent.
 */
export async function executeAction(db: Db, actionId: string, actor: string, now = new Date()): Promise<ExecOutcome> {
  const st = await getSettings(db);
  const [a] = await db.select().from(actions).where(eq(actions.id, actionId));
  if (!a) return { status: "failed", message: "Unknown action" };
  if (a.status !== "approved") return { status: a.status, message: `Not executed: action is ${a.status}` };
  const isWrite = CRM_WRITE_ACTIONS.includes(a.type as ActionType);
  const [crm] = await db.select().from(sources).where(eq(sources.kind, "dataverse"));
  if (st.automation.killSwitch) return { status: "blocked", message: "Not executed: the emergency stop is engaged" };
  if (isWrite) {
    const gate = writeGate(st, crm);
    if (gate) { await db.update(actions).set({ error: `Approved, not executed: ${gate}.` }).where(eq(actions.id, a.id)); return { status: "blocked", message: `Approved, but not executed: ${gate}.` }; }
  }
  const [claimed] = await db.update(actions).set({ status: "executing", attempts: sql`${actions.attempts} + 1`, error: null }).where(and(eq(actions.id, a.id), eq(actions.status, "approved"))).returning();
  if (!claimed) return { status: "executing", message: "Already being executed" };
  const finish = async (status: Action["status"], message: string, result?: Record<string, unknown>, retryable = false): Promise<ExecOutcome> => {
    await db.update(actions).set({ status, error: status === "executed" || status === "superseded" ? null : message, result: result ?? null, executedAt: status === "executed" ? now : null }).where(eq(actions.id, a.id));
    await audit(db, actor, `action.${status}`, { type: "action", id: a.id }, { type: a.type, enquiryId: a.enquiryId, message, ...(result ?? {}) });
    if (status === "failed" && !retryable) await notify(db, { kind: "action_failed", severity: "critical", title: `An approved ${a.type.replaceAll("_", " ")} could not be completed`, body: message, link: "/review?tab=failed", entity: { type: "action", id: a.id }, dedupeKey: `action:${a.id}` }, now);
    if (a.enquiryId && status === "failed" && !retryable)
      await db.update(enquiries).set({ status: "synchronisation_failure", explanation: `An approved ${a.type.replace("_", " ")} could not be completed: ${message}` }).where(eq(enquiries.id, a.enquiryId));
    return { status, message, retryable };
  };
  try {
    const p = a.payload as Record<string, string | number | undefined>;
    const [e] = a.enquiryId ? await db.select().from(enquiries).where(eq(enquiries.id, a.enquiryId)) : [];
    if (a.type === "create_lead") {
      // Re-check against the latest CRM data: the lead may have appeared since the proposal was made.
      await reconcile(db, { ids: [e.id], now, actor });
      const [fresh] = await db.select().from(enquiries).where(eq(enquiries.id, e.id));
      if (fresh.dynamicsLeadId) return finish("superseded", "A matching Dynamics lead now exists; nothing was created.", { leadId: fresh.dynamicsLeadId });
      const ctx = await buildContext(db, crm, now);
      const input = { firstName: p.firstName as string | undefined, lastName: String(p.lastName), email: p.email as string | undefined, phone: p.phone as string | undefined, company: p.company as string | undefined, subject: String(p.subject), description: p.description as string | undefined, sourceRef: p.sourceRef as string | undefined };
      const { id } = await crmProviderFor(crm).createLead(ctx, input);
      const lead: CrmLead = { id, fullName: [input.firstName, input.lastName].filter(Boolean).join(" "), email: input.email, phone: input.phone, company: input.company, subject: input.subject, description: input.description, createdOn: now.toISOString(), state: "open", sourceRef: st.crm.sourceIdField ? input.sourceRef : undefined };
      await upsertCrm(db, { leads: [lead], contacts: [], accounts: [], tasks: [], owners: [] }, now);
      await db.insert(eventRefs).values({ eventId: `action:${a.id}`, enquiryId: e.id, key: "dynamicsLeadId", value: id }).onConflictDoNothing();
      const out = await finish("executed", `Created Dynamics lead ${id}.`, { leadId: id });
      await reconcile(db, { ids: [e.id], now, actor });
      return out;
    }
    if (a.type === "create_task") {
      const regardingId = String(p.regardingId), subject = String(p.subject);
      const existing = await db.select().from(crmRecords).where(and(eq(crmRecords.entity, "task"), eq(crmRecords.regardingId, regardingId)));
      if (existing.some((t) => { const d = t.data as unknown as CrmTask; return d.state === "open" && d.subject === subject; }))
        return finish("superseded", "An open task with the same subject already exists on that record; nothing was created.");
      const ctx = await buildContext(db, crm, now);
      const fixed = typeof p.dueAt === "string" ? new Date(p.dueAt) : undefined;
      const dueAt = fixed && !Number.isNaN(fixed.getTime()) ? fixed : new Date(now.getTime() + Number(p.dueInHours ?? 24) * 3600_000);
      const { id } = await crmProviderFor(crm).createTask(ctx, { subject, description: p.description as string | undefined, dueAt, priority: p.priority as number | undefined, category: p.category as string | undefined, regarding: { type: p.regardingType as "lead", id: regardingId }, ownerId: p.ownerId as string | undefined, ownerType: p.ownerType as "team" | undefined });
      const task: CrmTask = { id, subject, regardingId, regardingType: String(p.regardingType), ownerId: p.ownerId as string | undefined, scheduledEnd: dueAt.toISOString(), state: "open", createdOn: now.toISOString(), category: p.category as string | undefined };
      await upsertCrm(db, { leads: [], contacts: [], accounts: [], tasks: [task], owners: [] }, now);
      const out = await finish("executed", `Created Dynamics task ${id}.`, { taskId: id });
      if (e) await reconcile(db, { ids: [e.id], now, actor });
      return out;
    }
    if (a.type === "merge_enquiries") {
      const into = String((a.payload as { intoEnquiryId: string }).intoEnquiryId);
      await db.update(sourceEvents).set({ enquiryId: into, role: "duplicate_notification" }).where(eq(sourceEvents.enquiryId, e.id));
      await db.update(eventRefs).set({ enquiryId: into }).where(eq(eventRefs.enquiryId, e.id));
      await db.update(enquiries).set({ status: "duplicate_notification", explanation: "Confirmed by a reviewer as the same enquiry as another record; its source events were grouped there.", resolvedAt: now, resolvedBy: actor, resolution: "merged", dynamicsLeadId: null }).where(eq(enquiries.id, e.id));
      await assignRoles(db, into);
      const out = await finish("executed", "Grouped into one enquiry inside LeadFlow. No Dynamics record was changed.", { intoEnquiryId: into });
      await reconcile(db, { ids: [into], now, actor });
      return out;
    }
    if (a.type === "notify" || a.type === "escalate") {
      const to = ((a.payload as { to?: string[] }).to ?? []).filter(Boolean);
      if (!to.length) return finish("failed", "No recipients configured.");
      if (!st.reports.senderMailbox || crm?.mode === "mock") return finish("executed", "Notification recorded only: no sender mailbox is configured (or the deployment is in mock mode), so no email was sent.", { delivered: false });
      await sendMail({ sender: st.reports.senderMailbox, to, subject: String(p.subject), html: `<p>${String(p.subject)}</p><p><a href="${env.baseUrl}/enquiries/${a.enquiryId}">Open in LeadFlow</a></p>`, getToken: getAppToken });
      return finish("executed", `Notification sent to ${to.length} recipient(s).`, { delivered: true });
    }
    if (a.type === "workflow_approval") return finish("executed", "Approval recorded. The workflow run continues from this checkpoint.");
    if (a.type === "assign_owner") return finish("executed", "Recommendation acknowledged. LeadFlow does not change lead ownership; reassign in Dynamics.");
    return finish("failed", `Unsupported action type ${a.type}`);
  } catch (err) {
    const ce = err instanceof ConnectorError ? err : undefined;
    const retryable = !!ce && (ce.kind === "unavailable" || ce.kind === "throttled") && claimed.attempts < 4;
    // A request that never produced a response may or may not have been applied: only "unavailable before send" style errors are retried.
    if (retryable) { await db.update(actions).set({ status: "approved", error: `Attempt ${claimed.attempts} failed: ${ce!.message}` }).where(eq(actions.id, a.id)); return { status: "approved", message: ce!.message, retryable: true }; }
    return finish("failed", (err as Error).message.slice(0, 400));
  }
}

export type DecideResult = { row: Action; stale?: undefined } | { row?: undefined; stale: string } | null;

/**
 * Record a reviewer's decision. An approval is refused when the enquiry has changed since the proposal was made
 * or last reviewed: the fingerprint is refreshed, the item stays in the queue, and the reviewer must look again.
 */
export async function decideAction(db: Db, actionId: string, decision: "approved" | "rejected", actor: string, note?: string): Promise<DecideResult> {
  if (decision === "approved") {
    const [a] = await db.select().from(actions).where(eq(actions.id, actionId));
    const [e] = a?.enquiryId ? await db.select().from(enquiries).where(eq(enquiries.id, a.enquiryId)) : [];
    if (a?.status === "pending" && a.basis && e && basisOf(e) !== a.basis) {
      const msg = `ENQ-${e.ref} has changed since this was proposed (it is now “${e.status.replaceAll("_", " ")}”). Check the values again, then approve or reject.`;
      await db.update(actions).set({ basis: basisOf(e), error: msg }).where(eq(actions.id, a.id));
      await audit(db, actor, "action.stale_refused", { type: "action", id: a.id }, { type: a.type, enquiryId: a.enquiryId, status: e.status });
      return { stale: msg };
    }
  }
  const [row] = await db.update(actions).set({ status: decision, decidedBy: actor, decidedAt: new Date(), decisionNote: note?.slice(0, 500), error: null })
    .where(and(eq(actions.id, actionId), eq(actions.status, "pending"))).returning();
  if (!row) return null;
  await audit(db, actor, `action.${decision}`, { type: "action", id: actionId }, { type: row.type, enquiryId: row.enquiryId, note });
  return { row };
}
