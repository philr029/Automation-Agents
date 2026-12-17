import { desc, eq, sql } from "drizzle-orm";
import { syncNow } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { Badge, HEALTH_TONE, Notice, PageHeader, Stat, Table, ago, fmt } from "@/components/ui";
import { connectorFor } from "@/connectors/registry";
import { SOURCE_KINDS, type SourceKind } from "@/domain/types";
import { staleSources } from "@/engine/sync";
import { can, requireUser } from "@/lib/session";

export const metadata = { title: "Monitoring" };
const checkpointText = (c: Record<string, unknown> | null) => !c ? "—" : Object.entries(c).map(([k, v]) => `${k}: ${/link|token/i.test(k) ? "stored" : String(v).slice(0, 40)}`).join(" · ");

export default async function Monitoring({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), now = new Date();
  const stale = await staleSources(db, now), all = await db.select().from(schema.sources).orderBy(schema.sources.name);
  const staleIds = new Map(stale.map((s) => [s.source.id, s]));
  const runs = await db.select({ r: schema.syncRuns, name: schema.sources.name }).from(schema.syncRuns).leftJoin(schema.sources, eq(schema.syncRuns.sourceId, schema.sources.id)).orderBy(desc(schema.syncRuns.startedAt)).limit(60);
  const jobs = await db.select().from(schema.jobs).orderBy(desc(schema.jobs.createdAt)).limit(40);
  const jobCounts = Object.fromEntries((await db.select({ s: schema.jobs.status, n: sql<number>`count(*)::int` }).from(schema.jobs).groupBy(schema.jobs.status)).map((r) => [r.s, r.n]));
  const notSyncing = stale.filter((s) => s.notSyncing);
  const incidents = await db.select().from(schema.incidents).orderBy(desc(schema.incidents.startedAt)).limit(15);
  const lastJob = jobs.find((j) => j.finishedAt)?.finishedAt;
  return (
    <>
      <PageHeader title="Monitoring" description="Health of every connection and of the background worker. A quiet source is not treated as broken: only failed or overdue checks raise an alert." />
      <Notice text={sp.notice} />
      {notSyncing.map((s) => <Notice key={s.source.id} tone="bad" text={`${s.source.name} is not synchronising${s.source.lastSuccessAt ? ` — last success ${ago(s.source.lastSuccessAt)}` : " — it has never succeeded"}. ${s.source.lastError ?? ""} Enquiries from it may be missing from every list and report.`} />)}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Connections healthy" value={`${all.filter((s) => s.enabled && s.status === "healthy").length} / ${all.filter((s) => s.enabled).length}`} />
        <Stat label="Not synchronising" value={notSyncing.length} tone={notSyncing.length ? "bad" : "ok"} />
        <Stat label="Jobs queued" value={(jobCounts.queued ?? 0) + (jobCounts.running ?? 0)} />
        <Stat label="Jobs failed permanently" value={jobCounts.dead ?? 0} tone={jobCounts.dead ? "bad" : undefined} />
        <Stat label="Worker last finished a job" value={ago(lastJob)} hint="Runs server-side, independent of staff devices" />
      </div>
      <Table head={["Connection", "Status", "Authentication", "Last success", "Last attempt", "Last enquiry", "Retrieved / processed", "Latency", "Throttling", "Schedule", "Checkpoint", ""]} empty={!all.length}>
        {all.map((s) => {
          const pulls = !!connectorFor(s)?.sync || s.kind === "dataverse";
          return (
            <tr key={s.id}>
              <td className="td"><div className="font-medium">{s.name}</div><div className="text-xs text-slate-500">{SOURCE_KINDS[s.kind as SourceKind]}{s.mode === "mock" ? " · mock" : ""}</div>{s.lastError && s.status !== "healthy" && <div className="mt-1 max-w-xs text-xs text-red-800">{s.lastError}</div>}</td>
              <td className="td"><Badge tone={HEALTH_TONE[s.enabled ? s.status : "disabled"]}>{s.enabled ? s.status : "disabled"}</Badge>{s.consecutiveFailures > 0 && <div className="text-xs text-slate-500">{s.consecutiveFailures} consecutive failure{s.consecutiveFailures > 1 ? "s" : ""}</div>}
                {s.circuitOpenUntil && s.circuitOpenUntil > now && <div className="mt-1 text-xs text-amber-800">Scheduled checks paused until {fmt(s.circuitOpenUntil)}. “Check now” still works.</div>}</td>
              <td className="td"><Badge tone={s.authStatus === "ok" ? "ok" : s.authStatus === "failed" ? "bad" : "muted"}>{s.authStatus}</Badge></td>
              <td className="td whitespace-nowrap">{ago(s.lastSuccessAt)}<div className="text-xs text-slate-500">{fmt(s.lastSuccessAt)}</div></td>
              <td className="td whitespace-nowrap">{ago(s.lastAttemptAt)}</td>
              <td className="td whitespace-nowrap">{ago(s.lastRecordAt)}</td>
              <td className="td">{s.recordsRetrieved} / {s.recordsProcessed}</td>
              <td className="td">{s.lastLatencyMs != null ? `${s.lastLatencyMs} ms` : "—"}</td>
              <td className="td">{s.throttledUntil && s.throttledUntil > now ? <Badge tone="warn">until {fmt(s.throttledUntil)}</Badge> : s.throttleCount ? `${s.throttleCount} total` : "None"}</td>
              <td className="td whitespace-nowrap">{pulls ? `every ${s.pollMinutes} min` : s.kind === "csv" ? "manual" : "webhook"}{staleIds.get(s.id)?.notSyncing && s.status !== "failed" && <div className="text-xs text-red-800">overdue</div>}</td>
              <td className="td max-w-[14rem] break-words text-xs text-slate-600">{checkpointText(s.checkpoint)}</td>
              <td className="td">{can(user, "review") && pulls && s.enabled && <form action={syncNow}><input type="hidden" name="sourceId" value={s.id} /><input type="hidden" name="returnTo" value="/monitoring" /><button className="btn btn-sm">Check now</button></form>}</td>
            </tr>
          );
        })}
      </Table>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Incidents</h2>
      <p className="mb-2 text-sm text-slate-600">One entry per outage, from the first failed check to the first success afterwards. After repeated failures scheduled checks back off, so a struggling service is not hammered; nothing is re-authorised or reconfigured automatically.</p>
      <div className="space-y-2">{incidents.map((i) => (
        <details key={i.id} className="card p-3" open={!i.endedAt}>
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm"><Badge tone={i.endedAt ? "ok" : "bad"}>{i.endedAt ? "Recovered" : "Ongoing"}</Badge><span className="font-medium">{i.sourceName}</span>
            <span className="text-slate-500">from {fmt(i.startedAt)}{i.endedAt ? ` to ${fmt(i.endedAt)}` : ""} · {i.failures} failed check{i.failures === 1 ? "" : "s"}</span></summary>
          <ol className="mt-2 space-y-1 text-xs">{i.timeline.map((t, n) => <li key={n} className="border-l-2 border-line pl-2"><span className="text-slate-500">{fmt(t.at)}</span> · <span className="font-medium">{t.event}</span>{t.detail ? ` — ${t.detail}` : ""}</li>)}</ol>
        </details>))}
        {!incidents.length && <p className="card p-4 text-sm text-slate-500">No incidents recorded.</p>}</div>

      <h2 className="mt-6 mb-2 text-sm font-semibold">Recent synchronisation runs</h2>
      <Table head={["Started (UK time)", "Connection", "Result", "Trigger", "Retrieved", "New", "Already held", "Duration", "Error"]} empty={!runs.length}>
        {runs.map(({ r, name }) => (
          <tr key={r.id}><td className="td whitespace-nowrap">{fmt(r.startedAt)}</td><td className="td">{name ?? r.sourceId}</td><td className="td"><Badge tone={r.status === "success" ? "ok" : r.status === "throttled" ? "warn" : "bad"}>{r.status}</Badge></td>
            <td className="td">{r.trigger}</td><td className="td">{r.retrieved}</td><td className="td">{r.created}</td><td className="td">{r.duplicates}</td><td className="td">{r.finishedAt ? `${r.finishedAt.getTime() - r.startedAt.getTime()} ms` : "—"}</td><td className="td max-w-sm break-words text-xs text-red-800">{r.error}</td></tr>
        ))}
      </Table>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Background jobs</h2>
      <Table head={["Created (UK time)", "Job", "Status", "Attempts", "Next run", "Error"]} empty={!jobs.length}>
        {jobs.map((j) => (
          <tr key={j.id}><td className="td whitespace-nowrap">{fmt(j.createdAt)}</td><td className="td">{j.type.replaceAll("_", " ")}</td><td className="td"><Badge tone={j.status === "done" ? "ok" : j.status === "dead" ? "bad" : j.status === "failed" ? "warn" : "info"}>{j.status === "dead" ? "failed permanently" : j.status === "failed" ? "will retry" : j.status}</Badge></td>
            <td className="td">{j.attempts} / {j.maxAttempts}</td><td className="td whitespace-nowrap">{j.status === "queued" || j.status === "failed" ? fmt(j.runAt) : "—"}</td><td className="td max-w-sm break-words text-xs text-red-800">{j.lastError}</td></tr>
        ))}
      </Table>
    </>
  );
}
