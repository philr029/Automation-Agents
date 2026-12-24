import { desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Badge, PageHeader, Stat, Table, ago, fmtLocal } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { addDays, zonedParts, zonedToUtc } from "@/lib/time";

export const metadata = { title: "Scheduled Jobs" };
const TONE: Record<string, string> = { done: "ok", queued: "info", running: "info", dead: "bad", failed: "bad" };
const JOB_LABELS: Record<string, string> = {
  sync_source: "Synchronise a source", reconcile_open: "Reconcile open enquiries", reconcile_range: "Historical reconciliation", daily_report: "Daily report",
  execute_action: "Carry out an approved action", workflow_run: "Advance a workflow run", retention: "Apply data retention", sla_check: "Evaluate SLA clocks",
};

export default async function Schedules() {
  await requireUser("view");
  const db = await getDb(), st = await getSettings(db), now = new Date(), tz = st.scheduling.timezone, j = schema.jobs;
  const local = zonedParts(now, tz);
  const srcs = await db.select().from(schema.sources).where(eq(schema.sources.enabled, true)).orderBy(schema.sources.name);
  const last = new Map((await db.select({ type: j.type, at: sql<Date | null>`max(${j.finishedAt})`, runs: sql<number>`count(*)::int`, dead: sql<number>`count(*) filter (where ${j.status} = 'dead')::int` }).from(j).groupBy(j.type)).map((r) => [r.type, r]));
  const history = await db.select().from(j).orderBy(desc(j.createdAt)).limit(60);
  const active = await db.select({ n: sql<number>`count(*)::int` }).from(j).where(eq(j.status, "running"));
  const hour = st.reports.sendHourLocal;
  const nextReport = zonedToUtc(local.hour >= hour ? addDays(local.dayKey, 1) : local.dayKey, hour, 0, tz), tomorrow = zonedToUtc(addDays(local.dayKey, 1), 0, 0, tz);
  const next15 = new Date((Math.floor(now.getTime() / 900_000) + 1) * 900_000);
  const lastOf = (t: string) => { const r = last.get(t); return r?.at ? ago(new Date(r.at)) : "never"; };
  const rows: { name: string; when: string; next: Date | null; last: string; note: string }[] = [
    ...srcs.filter((s) => s.kind !== "csv").map((s) => ({ name: `Synchronise ${s.name}`, when: `Every ${s.pollMinutes} min`, next: s.throttledUntil && s.throttledUntil > now ? s.throttledUntil : s.lastAttemptAt ? new Date(s.lastAttemptAt.getTime() + s.pollMinutes * 60_000) : now, last: s.lastAttemptAt ? ago(s.lastAttemptAt) : "never", note: s.throttledUntil && s.throttledUntil > now ? "Paused: the service asked LeadFlow to slow down" : s.status === "failed" ? "Failing — see Monitoring" : "" })),
    { name: "Evaluate SLA clocks", when: "Every 15 min, and after each synchronisation", next: next15, last: lastOf("sla_check"), note: "" },
    { name: "Daily report", when: `Daily from ${String(hour).padStart(2, "0")}:00 UK time, for the previous day`, next: nextReport, last: lastOf("daily_report"), note: "" },
    { name: "Reconcile open enquiries", when: "Daily, and after each synchronisation", next: tomorrow, last: lastOf("reconcile_open"), note: "" },
    { name: "Apply data retention", when: "Daily", next: tomorrow, last: lastOf("retention"), note: `Enquiries kept ${st.retention.enquiryDays} days` },
    { name: "Expire undecided approvals", when: "Every scheduler tick", next: null, last: "with the scheduler", note: `After ${st.approvals.expireAfterDays} days` },
  ];
  const dead = [...last.values()].reduce((a, r) => a + r.dead, 0);
  return (
    <>
      <PageHeader title="Scheduled Jobs" description="Everything LeadFlow does on a timetable. Jobs run on the server's background worker, not on anyone's computer, and continue when nobody is signed in." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Time zone" value="UK time" hint={`${tz} · now ${fmtLocal(now, tz)}`} />
        <Stat label="Running now" value={active[0].n} />
        <Stat label="Last job finished" value={history.find((h) => h.finishedAt) ? ago(history.find((h) => h.finishedAt)!.finishedAt) : "never"} hint="If this is old, the worker may not be running" />
        <Stat label="Jobs that gave up" value={dead} tone={dead ? "bad" : "ok"} hint="After all retries (kept 30 days)" />
      </div>
      <h2 className="mb-2 text-sm font-semibold">Timetable</h2>
      <Table head={["Job", "When", "Next due (UK)", "Last ran", "Notes"]}>
        {rows.map((r) => <tr key={r.name}><td className="td font-medium">{r.name}</td><td className="td">{r.when}</td><td className="td whitespace-nowrap">{r.next ? (r.next <= now ? "due now" : fmtLocal(r.next, tz)) : "—"}</td><td className="td">{r.last}</td><td className="td text-slate-600">{r.note}</td></tr>)}
      </Table>
      <p className="mt-2 text-xs text-slate-500">Each job carries a key for its time slot, so two schedulers or two workers cannot start the same slot twice, and a job is claimed by one worker at a time. Workflow timetables are listed on each workflow&apos;s page.</p>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Recent job history</h2>
      <Table head={["Job", "Status", "Created (UK)", "Finished (UK)", "Attempts", "Result"]} empty={!history.length}>
        {history.map((h) => (
          <tr key={h.id}><td className="td">{JOB_LABELS[h.type] ?? h.type}</td><td className="td"><Badge tone={TONE[h.status] ?? "muted"}>{h.status === "dead" ? "gave up" : h.status}</Badge></td>
            <td className="td whitespace-nowrap text-slate-600">{fmtLocal(h.createdAt, tz)}</td><td className="td whitespace-nowrap text-slate-600">{fmtLocal(h.finishedAt, tz)}</td>
            <td className="td tabular-nums">{h.attempts} / {h.maxAttempts}</td>
            <td className="td max-w-md break-words text-xs text-slate-600">{h.lastError ?? (h.result ? Object.entries(h.result).filter(([, v]) => typeof v !== "object").slice(0, 6).map(([k, v]) => `${k}: ${v}`).join(" · ") : "")}</td></tr>
        ))}
      </Table>
    </>
  );
}
