import { and, gte, inArray, lt, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { dashboard } from "@/lib/queries";
import type { Scope } from "@/lib/scope";
import { getSettings } from "@/lib/store";
import { addDays, dayBounds, localDay } from "@/lib/time";

/** "observed": counted from records this system holds. "estimate": a calculation from an assumption an administrator set. */
export type ExecMetric = { key: string; label: string; basis: "observed" | "estimate"; unit: "count" | "percent" | "minutes" | "hours"; current: number | null; previous: number | null; note?: string; /** true when a rise is good news */ higherIsBetter?: boolean };
export type ExecReport = { from: string; to: string; prevFrom: string; prevTo: string; days: number; metrics: ExecMetric[]; incomplete: string[]; assumptions: string[]; bySource: { source: string; current: number; previous: number }[] };

/**
 * Compare a period with the one of equal length before it. Days are UK calendar days. Every figure comes from the same
 * query the Command Centre uses, so the two cannot disagree. Nothing here states money: time saved is the only estimate,
 * and it is labelled as one with the assumptions behind it.
 */
export async function executiveReport(db: Db, opts: { days?: number; now?: Date; scope?: Scope } = {}): Promise<ExecReport> {
  const st = await getSettings(db), tz = st.scheduling.timezone, now = opts.now ?? new Date(), days = Math.min(365, Math.max(1, opts.days ?? 30));
  const today = localDay(now, tz), fromDay = addDays(today, -(days - 1)), prevFromDay = addDays(fromDay, -days);
  const to = dayBounds(today, tz).to, from = dayBounds(fromDay, tz).from, prevFrom = dayBounds(prevFromDay, tz).from;
  const scope = opts.scope ?? null;
  const [cur, prev] = [await dashboard(db, { from, to, scope }), await dashboard(db, { from: prevFrom, to: from, scope })];
  const n = (d: typeof cur, k: string) => d.byStatus[k] ?? 0;
  const pct = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 10);
  const row = (key: string, label: string, basis: ExecMetric["basis"], unit: ExecMetric["unit"], f: (d: typeof cur) => number | null, extra: Partial<ExecMetric> = {}): ExecMetric => ({ key, label, basis, unit, current: f(cur), previous: f(prev), ...extra });
  const metrics: ExecMetric[] = [
    row("enquiries", "Enquiries received", "observed", "count", (d) => d.unique),
    row("events", "Source events processed", "observed", "count", (d) => d.events),
    row("duplicates", "Duplicate notifications grouped", "observed", "count", (d) => d.duplicates),
    row("reconciled", "Confirmed in Dynamics", "observed", "count", (d) => n(d, "successfully_reconciled") + n(d, "existing_customer_enquiry"), { higherIsBetter: true }),
    row("missing", "Missing from Dynamics (now)", "observed", "count", (d) => n(d, "missing_dynamics_record"), { higherIsBetter: false, note: "As each enquiry stands today, not as it stood during the period." }),
    row("recovered", "Missed leads recovered", "observed", "count", (d) => d.recovered, { higherIsBetter: true, note: "Enquiries once missing from Dynamics that are now confirmed there." }),
    row("exceptions", "Open exceptions", "observed", "count", (d) => d.exceptions, { higherIsBetter: false }),
    row("unverified", "Could not be verified", "observed", "count", (d) => n(d, "source_unavailable"), { higherIsBetter: false, note: "Dynamics was unavailable. These are unknown, not missing and not confirmed." }),
    row("sla", "Service level met on time", "observed", "percent", (d) => pct(d.sla.compliance), { higherIsBetter: true, note: "Of enquiries whose service level has been decided (met, met late or breached)." }),
    row("breached", "Service level breached", "observed", "count", (d) => d.sla.counts.breached ?? 0, { higherIsBetter: false }),
    row("leadtime", "Average time to a Dynamics lead", "observed", "minutes", (d) => (d.sla.avgLeadMinutes == null ? null : Math.round(d.sla.avgLeadMinutes)), { higherIsBetter: false, note: "On the service-level clock (working time where the policy uses it)." }),
    row("reviews", "Decisions made by people", "observed", "count", (d) => d.reviews),
    row("saved", "Staff time saved (net)", "estimate", "hours", (d) => Math.round((d.saving.netMinutes / 60) * 10) / 10, { higherIsBetter: true }),
  ];
  // Anything that makes the figures less than the whole truth is said out loud.
  const incomplete: string[] = [];
  if (cur.failing.length) incomplete.push(`${cur.failing.map((s) => s.name).join(", ")} ${cur.failing.length > 1 ? "are" : "is"} failing now: enquiries from ${cur.failing.length > 1 ? "them" : "it"} are missing from these figures. That is not the same as zero.`);
  const runs = await db.select({ status: schema.syncRuns.status, n: sql<number>`count(*)::int` }).from(schema.syncRuns).where(and(gte(schema.syncRuns.startedAt, from), lt(schema.syncRuns.startedAt, to), inArray(schema.syncRuns.status, ["failed", "throttled"]))).groupBy(schema.syncRuns.status);
  const failedRuns = runs.reduce((a, r) => a + r.n, 0);
  if (failedRuns) incomplete.push(`${failedRuns} synchronisation attempt${failedRuns > 1 ? "s" : ""} failed or were rate limited during the period. Records are normally picked up at the next success, but timings in that window are less reliable.`);
  const mock = cur.sources.filter((s) => s.mode === "mock" && s.enabled).length;
  if (mock) incomplete.push(`${mock} connection${mock > 1 ? "s use" : " uses"} mock data. Figures that include ${mock > 1 ? "them" : "it"} are demonstrations, not business results.`);
  if (scope) incomplete.push(`Limited to ${scope.join(", ") || "no department"}: your access does not cover other departments.`);
  if (cur.unique && n(cur, "source_unavailable")) incomplete.push(`${n(cur, "source_unavailable")} enquir${n(cur, "source_unavailable") > 1 ? "ies" : "y"} could not be checked against Dynamics and ${n(cur, "source_unavailable") > 1 ? "are" : "is"} in neither the “confirmed” nor the “missing” figure.`);
  const src = new Map<string, { current: number; previous: number }>();
  for (const [s, c] of cur.bySource) src.set(s, { current: c, previous: 0 });
  for (const [s, c] of prev.bySource) src.set(s, { current: src.get(s)?.current ?? 0, previous: c });
  return {
    from: fromDay, to: today, prevFrom: prevFromDay, prevTo: addDays(fromDay, -1), days, metrics, incomplete,
    assumptions: [`Time saved = enquiries × ${st.metrics.minutesSavedPerEnquiry} minutes (the time assumed for checking one enquiry against Dynamics by hand) − decisions × ${st.metrics.minutesPerReview} minute(s). Both numbers are set by an administrator and have not been measured.`,
      "No revenue, conversion or cost figure is shown: this system does not hold won/lost outcomes or pay rates, so any such figure would be invented."],
    bySource: [...src.entries()].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.current - a.current),
  };
}

export function execCsvRows(r: ExecReport): Record<string, unknown>[] {
  return r.metrics.map((m) => ({ metric: m.label, basis: m.basis, unit: m.unit, [`${r.from} to ${r.to}`]: m.current ?? "", [`${r.prevFrom} to ${r.prevTo}`]: m.previous ?? "", change: m.current != null && m.previous != null ? Math.round((m.current - m.previous) * 10) / 10 : "", note: m.note ?? "" }));
}
