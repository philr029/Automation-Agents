import type { Settings } from "@/domain/settings";
import { NON_SALES_CATEGORIES, type Category } from "@/domain/types";
import { addBusinessMinutes, businessMinutesBetween, type BusinessCalendar } from "./calendar";

export const SLA_STATES = {
  met: { label: "Met", tone: "ok", rank: 1 },
  on_track: { label: "On track", tone: "info", rank: 2 },
  met_late: { label: "Met late", tone: "warn", rank: 3 },
  unknown: { label: "Cannot be measured", tone: "muted", rank: 4 },
  at_risk: { label: "At risk", tone: "warn", rank: 5 },
  breached: { label: "Breached", tone: "bad", rank: 6 },
  not_applicable: { label: "Not applicable", tone: "muted", rank: 0 },
} as const;
export type SlaState = keyof typeof SLA_STATES;
export type SlaPolicy = Settings["sla"]["policies"][number];
export type SlaMilestone = { key: "lead" | "task"; label: string; targetMinutes: number; dueAt: string; achievedAt?: string; state: SlaState; /** minutes on the SLA clock, to achievement or to now */ elapsedMinutes: number; note: string };
export type SlaResult = { policyId: string; policyName: string; businessHours: boolean; state: SlaState; /** due time of the earliest outstanding milestone */ dueAt?: string; milestones: SlaMilestone[]; evaluatedAt: string; note?: string };

export const calendarOf = (st: Settings): BusinessCalendar => ({ timezone: st.scheduling.timezone, ...st.sla.calendar });

/** The most specific policy whose conditions all match; ties go to the earlier policy; "default" always matches. */
export function pickPolicy(policies: SlaPolicy[], e: { department?: string | null; originalSource?: string | null; category?: string | null }): SlaPolicy {
  let best: SlaPolicy | undefined, bestN = -1;
  for (const p of policies) {
    const conds: [string | undefined, string | null | undefined][] = [[p.department, e.department], [p.originalSource, e.originalSource], [p.category, e.category]];
    if (conds.some(([want, have]) => want && want !== have)) continue;
    const n = conds.filter(([want]) => want).length;
    if (n > bestN) { best = p; bestN = n; }
  }
  return best!; // parseSettings guarantees a "default" policy with no conditions
}

export type SlaInput = {
  now: Date; settings: Settings;
  enquiry: { submittedAt: Date; category: string; status: string; department?: string | null; originalSource?: string | null; resolvedAt?: Date | null; resolution?: string | null };
  /** The Dynamics lead matched to this enquiry, if any. */
  lead?: { createdOn: string };
  /** True when the enquiry belongs to an existing contact/account, so no new lead is expected. */
  existingCustomer: boolean;
  /** Follow-up tasks linked to the enquiry. */
  tasks: { createdOn: string; state: string }[];
  /** False when Dynamics could not be read: outstanding milestones are then "unknown", never "met". */
  crmAvailable: boolean;
};

/** Pure SLA evaluation: the same inputs always give the same answer. */
export function evaluateSla(i: SlaInput): SlaResult {
  const { now, settings: st, enquiry: e } = i;
  const policy = pickPolicy(st.sla.policies, e), cal = calendarOf(st);
  const base = { policyId: policy.id, policyName: policy.name, businessHours: policy.businessHours, evaluatedAt: now.toISOString() };
  const na = (note: string): SlaResult => ({ ...base, state: "not_applicable", milestones: [], note });
  if (!st.sla.enabled) return na("SLA monitoring is switched off.");
  if (NON_SALES_CATEGORIES.includes(e.category as Category) || e.status === "not_a_sales_lead") return na("Not a sales enquiry, so no lead or follow-up is expected.");
  if (e.category === "requires_manual_review" || e.status === "requires_manual_review" && !i.lead) return na("Waiting for a person to classify or match the enquiry; the SLA clock applies once that is done.");
  if (e.resolution === "merged" || e.status === "duplicate_notification") return na("Grouped into another enquiry.");

  const due = (min: number) => policy.businessHours ? addBusinessMinutes(e.submittedAt, min + policy.graceMinutes, cal) : new Date(e.submittedAt.getTime() + (min + policy.graceMinutes) * 60000);
  const clock = (to: Date) => policy.businessHours ? businessMinutesBetween(e.submittedAt, to, cal) : Math.max(0, Math.round((to.getTime() - e.submittedAt.getTime()) / 60000));
  const unit = policy.businessHours ? "working minutes" : "minutes";

  const milestone = (key: "lead" | "task", label: string, target: number, achieved?: Date): SlaMilestone => {
    const dueAt = due(target), allow = target + policy.graceMinutes;
    const m = { key, label, targetMinutes: target, dueAt: dueAt.toISOString() };
    if (achieved) {
      const el = clock(achieved), ok = achieved <= dueAt;
      return { ...m, achievedAt: achieved.toISOString(), elapsedMinutes: el, state: ok ? "met" : "met_late", note: ok ? `Done in ${el} ${unit} (allowed ${allow}).` : `Done after ${el} ${unit}; ${el - allow} over the ${allow} allowed.` };
    }
    const el = clock(now);
    if (e.resolvedAt) return { ...m, elapsedMinutes: el, state: "not_applicable", note: "Closed by a reviewer before this happened." };
    if (!i.crmAvailable) return { ...m, elapsedMinutes: el, state: "unknown", note: "Dynamics 365 could not be read, so this cannot be confirmed either way." };
    if (now > dueAt) return { ...m, elapsedMinutes: el, state: "breached", note: `Still outstanding after ${el} ${unit}; ${allow} allowed.` };
    if (el >= (allow * policy.atRiskPercent) / 100) return { ...m, elapsedMinutes: el, state: "at_risk", note: `${el} of ${allow} ${unit} used (${policy.atRiskPercent}% warning level reached).` };
    return { ...m, elapsedMinutes: el, state: "on_track", note: `${el} of ${allow} ${unit} used.` };
  };

  const milestones: SlaMilestone[] = [];
  if (!i.existingCustomer || i.lead) {
    // A lead created before the enquiry (re-used record) counts as achieved at submission.
    const at = i.lead ? new Date(Math.max(new Date(i.lead.createdOn).getTime(), e.submittedAt.getTime())) : undefined;
    milestones.push(milestone("lead", "Lead recorded in Dynamics", policy.leadMinutes, at));
  }
  const taskTimes = i.tasks.filter((t) => t.state !== "canceled").map((t) => new Date(t.createdOn).getTime()).filter((t) => !Number.isNaN(t)).sort((a, b) => a - b);
  milestones.push(milestone("task", "Follow-up task created", policy.taskMinutes, taskTimes.length ? new Date(Math.max(taskTimes[0], e.submittedAt.getTime())) : undefined));

  const worst = milestones.reduce((a, b) => (SLA_STATES[b.state].rank > SLA_STATES[a.state].rank ? b : a));
  const outstanding = milestones.filter((m) => !m.achievedAt && m.state !== "not_applicable").sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  return { ...base, state: worst.state, dueAt: outstanding?.dueAt, milestones };
}
