import Link from "next/link";
import { desc, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { cancelRunAction, retryRunAction } from "@/app/suite-actions";
import { Badge, BarList, Card, HEALTH_TONE, Notice, PageHeader, Stat, Table, ago, daysAgo, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { RUN_STATUSES, type RunStatus } from "@/modules/workflows/types";

export const metadata = { title: "Automation health" };
export const dynamic = "force-dynamic";
const n = (v: number) => v.toLocaleString("en-GB");

export default async function Health({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), admin = can(user, "automation");
  const days = sp.days === "30" ? 30 : sp.days === "1" ? 1 : 7, since = daysAgo(days);
  const R = schema.workflowRuns, U = schema.usageEvents;
  const [st, wfs, byStatus, byWorkflow, stuck, waiting, usage, byAgent, byDay, ints, sources, jobs, pending] = await Promise.all([
    getSettings(db), db.select({ id: schema.workflows.id, name: schema.workflows.name }).from(schema.workflows),
    db.select({ status: R.status, mode: R.mode, c: sql<number>`count(*)::int` }).from(R).where(gte(R.createdAt, since)).groupBy(R.status, R.mode),
    db.select({ workflowId: R.workflowId, total: sql<number>`count(*)::int`, bad: sql<number>`count(*) filter (where ${R.status} in ('failed','dead'))::int`, avgSec: sql<number | null>`avg(extract(epoch from (${R.finishedAt} - ${R.startedAt}))) filter (where ${R.finishedAt} is not null and ${R.startedAt} is not null)::float` }).from(R).where(gte(R.createdAt, since)).groupBy(R.workflowId),
    db.select().from(R).where(inArray(R.status, ["dead", "failed"])).orderBy(desc(R.createdAt)).limit(25),
    db.select().from(R).where(inArray(R.status, ["waiting_approval", "queued", "running"])).orderBy(R.createdAt).limit(25),
    db.select({ kind: U.kind, provider: U.provider, model: U.model, calls: sql<number>`count(*)::int`, failed: sql<number>`count(*) filter (where not ${U.ok})::int`, input: sql<number>`coalesce(sum(${U.inputTokens}),0)::int`, output: sql<number>`coalesce(sum(${U.outputTokens}),0)::int`, avgMs: sql<number>`coalesce(avg(${U.ms}),0)::int` }).from(U).where(gte(U.at, since)).groupBy(U.kind, U.provider, U.model),
    db.select({ agentKey: U.agentKey, tokens: sql<number>`coalesce(sum(${U.inputTokens} + ${U.outputTokens}),0)::int` }).from(U).where(sql`${U.at} >= ${since} and ${U.kind} = 'llm'`).groupBy(U.agentKey),
    db.select({ day: sql<string>`to_char(${U.at}, 'YYYY-MM-DD')`, tokens: sql<number>`coalesce(sum(${U.inputTokens} + ${U.outputTokens}),0)::int`, calls: sql<number>`count(*)::int` }).from(U).where(gte(U.at, since)).groupBy(sql`1`).orderBy(sql`1`),
    db.select().from(schema.integrations), db.select().from(schema.sources),
    db.select({ status: schema.jobs.status, c: sql<number>`count(*)::int` }).from(schema.jobs).groupBy(schema.jobs.status),
    db.select({ c: sql<number>`count(*)::int` }).from(schema.actions).where(inArray(schema.actions.status, ["pending"])),
  ]);
  const live = byStatus.filter((r) => r.mode === "live"), sum = (rows: { c: number }[]) => rows.reduce((a, r) => a + r.c, 0);
  const ok = sum(live.filter((r) => r.status === "succeeded")), bad = sum(live.filter((r) => ["failed", "dead"].includes(r.status))), finished = ok + bad;
  const llm = usage.filter((u) => u.kind === "llm"), tokens = llm.reduce((a, u) => a + u.input + u.output, 0);
  const badInts = ints.filter((i) => i.enabled && i.status === "failed"), badSources = sources.filter((s) => s.enabled && ["failed", "degraded"].includes(s.status));
  const job = (s: string) => jobs.find((j) => j.status === s)?.c ?? 0, name = (id: string) => wfs.find((w) => w.id === id)?.name ?? "Deleted workflow";
  return (
    <>
      <PageHeader title="Automation health" description="How the workflow engine, its queue, the connected systems and AI usage are doing. Figures cover the selected period; live runs are counted separately from dry runs and simulations.">
        {[1, 7, 30].map((d) => <Link key={d} href={`/health?days=${d}`} className={`btn btn-sm ${d === days ? "btn-primary" : ""}`} aria-current={d === days ? "page" : undefined}>{d === 1 ? "24 hours" : `${d} days`}</Link>)}
      </PageHeader>
      <Notice text={sp.notice} />
      {st.automation.killSwitch && <Notice tone="bad" text="The emergency stop is on: no live runs start and no Dynamics writes are made." />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Live runs succeeded" value={n(ok)} tone={ok ? "ok" : undefined} />
        <Stat label="Live runs failed" value={n(bad)} tone={bad ? "bad" : undefined} href="#dead" hint={finished ? `${Math.round((ok / finished) * 100)}% success` : "No finished live runs"} />
        <Stat label="Waiting for approval" value={n(pending[0]?.c ?? 0)} tone={pending[0]?.c ? "warn" : undefined} href="/review" />
        <Stat label="Dry runs and simulations" value={n(sum(byStatus.filter((r) => r.mode !== "live")))} />
        <Stat label="AI tokens used" value={n(tokens)} hint={`${n(llm.reduce((a, u) => a + u.calls, 0))} model calls`} href="#usage" />
        <Stat label="Connections failing" value={badInts.length + badSources.length} tone={badInts.length + badSources.length ? "bad" : "ok"} href="#connections" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Runs by outcome">
          <Table head={["Status", "Live", "Dry run", "Simulation"]} empty={!byStatus.length}>
            {(Object.keys(RUN_STATUSES) as RunStatus[]).filter((s) => byStatus.some((r) => r.status === s)).map((s) => (
              <tr key={s}><td className="td"><Badge tone={RUN_STATUSES[s].tone}>{RUN_STATUSES[s].label}</Badge></td>{["live", "dry_run", "simulation"].map((m) => <td key={m} className="td text-sm">{n(sum(byStatus.filter((r) => r.status === s && r.mode === m)))}</td>)}</tr>))}
          </Table>
        </Card>
        <Card title="By workflow">
          <Table head={["Workflow", "Runs", "Failed", "Average duration"]} empty={!byWorkflow.length}>
            {byWorkflow.sort((a, b) => b.total - a.total).map((w) => (
              <tr key={w.workflowId}><td className="td text-sm"><Link className="link" href={`/workflows/${w.workflowId}`}>{name(w.workflowId)}</Link></td><td className="td text-sm">{n(w.total)}</td><td className="td text-sm">{w.bad ? <Badge tone="bad">{w.bad}</Badge> : "0"}</td><td className="td text-sm">{w.avgSec == null ? "—" : w.avgSec < 1 ? "under 1 s" : `${w.avgSec.toFixed(1)} s`}</td></tr>))}
          </Table>
        </Card>

        <Card title="Failed and dead-lettered runs" className="lg:col-span-2">
          <div id="dead" />
          <p className="mb-2 text-xs text-slate-600">A run is dead-lettered when a step keeps failing after all its retries. It stays here, with its data, until someone retries or cancels it. These are the most recent 25, regardless of the period selected.</p>
          <Table head={["Run", "Workflow", "Mode", "Status", "Reason", ""]} empty={!stuck.length}>
            {stuck.map((r) => (
              <tr key={r.id}><td className="td text-sm"><Link className="link" href={`/workflows/runs/${r.id}`}>{fmt(r.createdAt)}</Link></td><td className="td text-sm">{name(r.workflowId)}</td><td className="td text-sm">{r.mode.replace("_", " ")}</td>
                <td className="td"><Badge tone="bad">{RUN_STATUSES[r.status as RunStatus]?.label ?? r.status}</Badge></td><td className="td max-w-md text-xs text-slate-700">{r.error?.slice(0, 240) ?? "—"}</td>
                <td className="td">{admin && <form action={retryRunAction} className="flex justify-end"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm">Retry</button></form>}</td></tr>))}
          </Table>
        </Card>

        <Card title="In progress">
          <Table head={["Run", "Workflow", "Status", ""]} empty={!waiting.length}>
            {waiting.map((r) => (
              <tr key={r.id}><td className="td text-sm"><Link className="link" href={`/workflows/runs/${r.id}`}>{ago(r.createdAt)}</Link></td><td className="td text-sm">{name(r.workflowId)}</td><td className="td"><Badge tone={RUN_STATUSES[r.status as RunStatus]?.tone}>{RUN_STATUSES[r.status as RunStatus]?.label ?? r.status}</Badge></td>
                <td className="td">{admin && <form action={cancelRunAction} className="flex justify-end"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm">Cancel</button></form>}</td></tr>))}
          </Table>
        </Card>
        <Card title="Background queue" action={<Link className="link text-sm" href="/monitoring">Monitoring</Link>}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Queued" value={n(job("queued"))} /><Stat label="Running" value={n(job("running"))} />
            <Stat label="Retrying after failure" value={n(job("failed"))} tone={job("failed") ? "warn" : undefined} /><Stat label="Dead jobs" value={n(job("dead"))} tone={job("dead") ? "bad" : undefined} />
          </div>
          <p className="mt-3 text-xs text-slate-600">Jobs run on the server (in-process scheduler, the worker script, or the scheduled tick endpoint), so automations continue when no one is signed in.</p>
        </Card>

        <Card title="AI and API consumption" className="lg:col-span-2">
          <div id="usage" />
          <Table head={["Type", "Provider", "Model", "Calls", "Failed", "Input tokens", "Output tokens", "Average time"]} empty={!usage.length}>
            {usage.sort((a, b) => b.input + b.output - (a.input + a.output) || b.calls - a.calls).map((u, i) => (
              <tr key={i}><td className="td text-sm">{u.kind === "llm" ? "AI model" : u.kind === "mcp" ? "MCP tool" : "API call"}</td><td className="td text-sm">{u.provider}</td><td className="td text-sm">{u.model ?? "—"}</td><td className="td text-sm">{n(u.calls)}</td><td className="td text-sm">{u.failed ? <Badge tone="bad">{u.failed}</Badge> : "0"}</td><td className="td text-sm">{u.kind === "llm" ? n(u.input) : "—"}</td><td className="td text-sm">{u.kind === "llm" ? n(u.output) : "—"}</td><td className="td text-sm">{u.avgMs} ms</td></tr>))}
          </Table>
          <p className="mt-2 text-xs text-slate-600">Token counts are those reported by each provider. Costs are not shown because prices depend on your organisation&apos;s agreement with the provider.</p>
        </Card>
        <Card title="AI tokens by agent"><BarList rows={byAgent.sort((a, b) => b.tokens - a.tokens).map((a) => ({ label: a.agentKey ?? "Not attributed", value: a.tokens, href: a.agentKey && a.agentKey !== "workflow-generator" ? `/agents/${a.agentKey}` : undefined }))} />{!byAgent.length && <p className="text-sm text-slate-600">No model calls in this period.</p>}</Card>
        <Card title="Calls and tokens by day">
          <Table head={["Day (UTC)", "Calls", "AI tokens"]} empty={!byDay.length}>{byDay.map((d) => <tr key={d.day}><td className="td text-sm">{d.day}</td><td className="td text-sm">{n(d.calls)}</td><td className="td text-sm">{n(d.tokens)}</td></tr>)}</Table>
        </Card>

        <Card title="Connections" className="lg:col-span-2">
          <div id="connections" />
          <Table head={["Connection", "Kind", "Status", "Last checked", "Detail"]} empty={!ints.length && !sources.length}>
            {sources.map((s) => <tr key={s.id}><td className="td text-sm"><Link className="link" href="/sources">{s.name}</Link></td><td className="td text-sm">Lead source</td><td className="td">{s.enabled ? <Badge tone={HEALTH_TONE[s.status]}>{s.status}</Badge> : <Badge>disabled</Badge>}</td><td className="td text-sm text-slate-600">{s.lastSuccessAt ? ago(s.lastSuccessAt) : "Never succeeded"}</td><td className="td max-w-md text-xs text-red-800">{s.lastError ?? ""}</td></tr>)}
            {ints.map((i) => <tr key={i.id}><td className="td text-sm"><Link className="link" href="/integrations">{i.name}</Link></td><td className="td text-sm">Integration</td><td className="td">{i.enabled ? <Badge tone={HEALTH_TONE[i.status]}>{i.status === "unknown" ? "not checked" : i.status}</Badge> : <Badge>disabled</Badge>}</td><td className="td text-sm text-slate-600">{i.lastCheckedAt ? ago(i.lastCheckedAt) : "Never"}</td><td className="td max-w-md text-xs text-red-800">{i.lastError ?? ""}</td></tr>)}
          </Table>
        </Card>
      </div>
    </>
  );
}
