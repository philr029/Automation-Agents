import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { ACTION_TYPES, EXCEPTION_STATUSES, type ActionType, type EnquiryStatus } from "@/domain/types";
import { SLA_TRIGGERS, ruleMatches } from "./engine";

const { automationRules, enquiries, actions } = schema;
type Rule = typeof automationRules.$inferSelect;
export type RuleConflict = { kind: "overlap" | "unreachable"; ruleIds: string[]; message: string };

const triggersOverlap = (a: string, b: string) => {
  if (a === b) return true;
  const sla = (t: string) => t in SLA_TRIGGERS, exc = (t: string) => (EXCEPTION_STATUSES as string[]).includes(t);
  if (sla(a) || sla(b)) return sla(a) !== sla(b); // an SLA state can coincide with any status, but two different SLA states cannot coincide
  return (a === "any" && exc(b)) || (b === "any" && exc(a));
};
const condOverlap = (a?: string, b?: string) => !a || !b || a === b;

/**
 * Problems in the enabled rule set that a person should look at before trusting it:
 *  - overlap: two rules would propose the same kind of action for the same enquiry (duplicate tasks or emails);
 *  - unreachable: a rule can never fire as written.
 * Pure: it reads only the rule definitions.
 */
export function ruleConflicts(rules: Rule[]): RuleConflict[] {
  const on = rules.filter((r) => r.enabled), out: RuleConflict[] = [];
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
    const a = on[i], b = on[j];
    if (a.action !== b.action || !triggersOverlap(a.trigger, b.trigger)) continue;
    if (!condOverlap(a.conditions.department, b.conditions.department) || !condOverlap(a.conditions.originalSource, b.conditions.originalSource) || !condOverlap(a.conditions.category, b.conditions.category)) continue;
    const what = ACTION_TYPES[a.action as ActionType]?.toLowerCase() ?? a.action;
    out.push({ kind: "overlap", ruleIds: [a.id, b.id], message: `“${a.name}” and “${b.name}” can both propose “${what}” for the same enquiry${a.dryRun !== b.dryRun ? " (one of them is a dry run)" : ""}. Narrow one with a department, source or category, or disable it.` });
  }
  for (const r of on) {
    const nonException = r.trigger !== "any" && !(r.trigger in SLA_TRIGGERS) && !(EXCEPTION_STATUSES as string[]).includes(r.trigger as EnquiryStatus);
    if (r.action === "create_lead" && r.trigger !== "missing_dynamics_record" && r.trigger !== "any" && !(r.trigger in SLA_TRIGGERS))
      out.push({ kind: "unreachable", ruleIds: [r.id], message: `“${r.name}” proposes a new lead for enquiries that are “${r.trigger.replaceAll("_", " ")}”. A lead is only missing when the status is “missing dynamics record”, so this is likely to propose duplicates or nothing.` });
    else if (nonException && r.action !== "notify" && r.action !== "escalate")
      out.push({ kind: "unreachable", ruleIds: [r.id], message: `“${r.name}” is triggered by “${r.trigger.replaceAll("_", " ")}”, which is not an exception status. Check that this is intended.` });
  }
  return out;
}

export type ReplayResult = { examined: number; windowDays: number; matched: number; alreadyProposed: number; sample: { id: string; ref: number; status: string; submittedAt: Date; alreadyProposed: boolean }[]; truncated: boolean };

/**
 * What a rule would do across recent open enquiries, without proposing anything.
 * It evaluates each enquiry as it is now (status, SLA state, age): it cannot reconstruct what the enquiry looked like in the past.
 */
export async function replayRule(db: Db, ruleId: string, opts: { days?: number; now?: Date; scope?: string[] | null } = {}): Promise<ReplayResult | null> {
  const [rule] = await db.select().from(automationRules).where(eq(automationRules.id, ruleId));
  if (!rule) return null;
  const now = opts.now ?? new Date(), days = Math.min(365, Math.max(1, opts.days ?? 30)), LIMIT = 5000;
  const rows = await db.select().from(enquiries).where(and(gte(enquiries.submittedAt, new Date(now.getTime() - days * 86400_000)), isNull(enquiries.resolvedAt), opts.scope ? inArray(enquiries.department, opts.scope.length ? opts.scope : [""]) : undefined)).orderBy(desc(enquiries.submittedAt)).limit(LIMIT + 1);
  const pool = rows.slice(0, LIMIT), hits = pool.filter((e) => ruleMatches(rule, e, now));
  const done = new Set(hits.length ? (await db.select({ e: actions.enquiryId }).from(actions).where(and(eq(actions.ruleId, rule.id), inArray(actions.enquiryId, hits.map((h) => h.id))))).map((x) => x.e) : []);
  return { examined: pool.length, windowDays: days, matched: hits.length, alreadyProposed: hits.filter((h) => done.has(h.id)).length, truncated: rows.length > LIMIT,
    sample: hits.slice(0, 25).map((h) => ({ id: h.id, ref: h.ref, status: h.status, submittedAt: h.submittedAt, alreadyProposed: done.has(h.id) })) };
}
