import Link from "next/link";
import { getDb, schema } from "@/db/client";
import { checkIntegrationAction, deleteCaseAction, runAllCasesAction, runCaseAction, runSyntheticBatchAction, saveCaseAction } from "@/app/suite-actions";
import { Badge, Card, Field, HEALTH_TONE, Notice, PageHeader, Stat, Table, ago } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { classifyLead, scoreLead, validateLead } from "@/modules/leads/pipeline";
import type { CaseResult } from "@/modules/testing/runner";
import { syntheticLeads } from "@/modules/testing/synthetic";

export const metadata = { title: "Testing Centre" };
export const dynamic = "force-dynamic";
const KINDS = { workflow: "Workflow regression", agent: "Agent output evaluation", duplicate: "Duplicate detection" } as const;
const int = (v: string | undefined, d: number, min: number, max: number) => { const x = Number.parseInt(v ?? "", 10); return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d; };

export default async function Testing({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb();
  const reviewer = can(user, "review"), admin = can(user, "automation");
  const [cases, wfs, agents, ints, sources] = await Promise.all([
    db.select().from(schema.testCases).orderBy(schema.testCases.kind, schema.testCases.name), db.select().from(schema.workflows).orderBy(schema.workflows.name),
    db.select({ key: schema.agents.key, name: schema.agents.name }).from(schema.agents).orderBy(schema.agents.name), db.select().from(schema.integrations).orderBy(schema.integrations.name), db.select().from(schema.sources).orderBy(schema.sources.name),
  ]);
  const seed = int(sp.seed, 1, 0, 999999), count = int(sp.count, 12, 1, 50);
  const leads = syntheticLeads(seed, count, { injection: 1 });
  const passed = cases.filter((c) => c.lastStatus === "passed").length, failed = cases.filter((c) => c.lastStatus === "failed").length;
  const open = cases.find((c) => c.key === sp.case), result = open?.lastResult as CaseResult | null | undefined;
  return (
    <>
      <PageHeader title="Testing Centre" description="Check workflows, agents and duplicate detection before anything is promoted. Every test here runs in simulation with synthetic data: no external system is contacted, nothing is written to Dynamics, and no test lead is stored as an enquiry.">
        {reviewer && <form action={runAllCasesAction}><button className="btn btn-primary">Run all tests</button></form>}
      </PageHeader>
      <Notice text={sp.notice} tone={sp.notice && /failed/i.test(sp.notice) ? "bad" : "info"} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Test cases" value={cases.length} /><Stat label="Passed at last run" value={passed} tone={passed ? "ok" : undefined} />
        <Stat label="Failed at last run" value={failed} tone={failed ? "bad" : undefined} /><Stat label="Never run" value={cases.length - passed - failed} tone={cases.length - passed - failed ? "warn" : undefined} />
      </div>

      {open && (
        <Card title={`Last result: ${open.name}`} className="mb-4" action={<Link className="link text-sm" href="/testing">Close</Link>}>
          {result ? (<>
            <p className="mb-2 text-sm">{result.status === "passed" ? <Badge tone="ok">Passed</Badge> : <Badge tone="bad">Failed</Badge>} <span className="text-slate-700">{result.summary}</span> <span className="text-xs text-slate-500">({result.ms} ms)</span> {result.runId && <Link className="link text-sm" href={`/workflows/runs/${result.runId}`}>Open the simulated run</Link>}</p>
            <ul className="space-y-1 text-sm">{result.checks.map((c, i) => <li key={i} className={c.ok ? "text-emerald-800" : "text-red-800"}>{c.ok ? "✓" : "✗"} {c.label}{c.detail && <span className="text-slate-600"> — {c.detail}</span>}</li>)}</ul>
            {result.output && <details className="mt-2"><summary className="cursor-pointer text-xs text-slate-600">Output evaluated</summary><pre className="mt-1 max-h-72 overflow-auto rounded-md bg-slate-100 p-2 text-xs whitespace-pre-wrap">{result.output}</pre></details>}
          </>) : <p className="text-sm text-slate-600">This case has not been run yet.</p>}
          <details className="mt-2"><summary className="cursor-pointer text-xs text-slate-600">Definition (input, mock responses, expectations)</summary><pre className="mt-1 max-h-72 overflow-auto rounded-md bg-slate-100 p-2 text-xs whitespace-pre-wrap">{JSON.stringify({ input: open.input, mocks: open.mocks, expect: open.expect }, null, 2)}</pre></details>
        </Card>
      )}

      {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => { const list = cases.filter((c) => c.kind === k); return (
        <Card key={k} title={`${KINDS[k]} (${list.length})`} className="mb-4" action={reviewer && list.length ? <form action={runAllCasesAction}><input type="hidden" name="kind" value={k} /><button className="btn btn-sm">Run these</button></form> : undefined}>
          <Table head={["Case", "Target", "Last result", "Last run", ""]} empty={!list.length}>
            {list.map((c) => (
              <tr key={c.id}>
                <td className="td text-sm"><Link className="link" href={`/testing?case=${c.key}`}>{c.name}</Link>{!c.builtin && <span className="ml-2"><Badge>custom</Badge></span>}{Object.values(c.mocks).some((m) => m && typeof m === "object" && "fail" in m) && <span className="ml-2"><Badge tone="warn">failure simulation</Badge></span>}</td>
                <td className="td text-sm"><code className="text-xs">{c.target}</code></td>
                <td className="td">{c.lastStatus ? <Badge tone={c.lastStatus === "passed" ? "ok" : "bad"}>{c.lastStatus}</Badge> : <Badge>not run</Badge>}</td>
                <td className="td text-sm text-slate-600">{c.lastRunAt ? ago(c.lastRunAt) : "—"}</td>
                <td className="td"><div className="flex justify-end gap-1">{reviewer && <form action={runCaseAction}><input type="hidden" name="id" value={c.id} /><button className="btn btn-sm">Run</button></form>}{admin && !c.builtin && <form action={deleteCaseAction}><input type="hidden" name="id" value={c.id} /><button className="btn btn-sm">Delete</button></form>}</div></td>
              </tr>))}
          </Table>
        </Card>); })}

      <Card title="Synthetic lead generator" className="mb-4">
        <p className="mb-3 text-sm text-slate-700">Leads are generated from a seed, so the same seed always gives the same batch. They use reserved <code>.example</code> addresses and Ofcom&apos;s drama phone ranges, and include deliberate spam, incomplete, duplicate and prompt-injection cases.</p>
        <form className="mb-3 flex flex-wrap items-end gap-3" action="/testing">
          <label><span className="label">Seed</span><input name="seed" type="number" min={0} max={999999} defaultValue={seed} className="input w-28" /></label>
          <label><span className="label">How many</span><input name="count" type="number" min={1} max={50} defaultValue={count} className="input w-24" /></label>
          <button className="btn">Generate</button>
        </form>
        <Table head={["Kind", "Contact", "Email / phone", "Message", "Built-in checks"]}>
          {leads.map((l) => { const v = validateLead(l), cat = classifyLead(l), s = scoreLead({ ...l, submittedAt: new Date(l.submittedAt) }); return (
            <tr key={l.id}>
              <td className="td"><Badge tone={l.kind === "sales" ? "ok" : l.kind === "injection" || l.kind === "spam" ? "bad" : l.kind === "duplicate" ? "warn" : "muted"}>{l.kind}</Badge></td>
              <td className="td text-sm">{l.contactName ?? "—"}<div className="text-xs text-slate-500">{l.company ?? ""}</div></td>
              <td className="td text-xs">{l.email ?? "—"}<div>{l.phone ?? "—"}</div></td>
              <td className="td max-w-sm text-xs text-slate-700">{l.description.slice(0, 160)}{l.description.length > 160 ? "…" : ""}</td>
              <td className="td text-xs">{cat.category.replaceAll("_", " ")} · score {s.score}{v.valid ? "" : <div className="text-red-800">{v.issues.slice(0, 2).join("; ")}</div>}</td>
            </tr>); })}
        </Table>
        {reviewer && (
          <form action={runSyntheticBatchAction} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="seed" value={seed} /><input type="hidden" name="count" value={count} />
            <label className="min-w-56"><span className="label">Run this batch through a workflow&apos;s draft (simulation)</span><select name="workflow" className="input" defaultValue={sp.workflow ?? "lead-intake"}>{wfs.map((w) => <option key={w.id} value={w.key}>{w.name}</option>)}</select></label>
            <button className="btn btn-primary">Run batch</button>
          </form>)}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Integration connectivity checks">
          <p className="mb-2 text-xs text-slate-600">A check makes one read-only request to the real system with the stored credentials. It is the only action on this page that leaves the suite.</p>
          <Table head={["Connection", "Status", "Last check", ""]} empty={!ints.length && !sources.length}>
            {ints.map((i) => <tr key={i.id}><td className="td text-sm">{i.name}</td><td className="td">{i.enabled ? <Badge tone={HEALTH_TONE[i.status]}>{i.status === "unknown" ? "not checked" : i.status}</Badge> : <Badge>disabled</Badge>}</td><td className="td text-sm text-slate-600">{i.lastCheckedAt ? ago(i.lastCheckedAt) : "Never"}</td><td className="td">{admin && <form action={checkIntegrationAction} className="flex justify-end"><input type="hidden" name="id" value={i.id} /><input type="hidden" name="returnTo" value="testing" /><button className="btn btn-sm">Check</button></form>}</td></tr>)}
            {sources.map((s) => <tr key={s.id}><td className="td text-sm">{s.name} <span className="text-xs text-slate-500">(lead source{s.mode === "mock" ? ", mock" : ""})</span></td><td className="td">{s.enabled ? <Badge tone={HEALTH_TONE[s.status]}>{s.status}</Badge> : <Badge>disabled</Badge>}</td><td className="td text-sm text-slate-600">{s.lastSuccessAt ? ago(s.lastSuccessAt) : "Never"}</td><td className="td text-right"><Link className="link text-sm" href="/sources">Test in Lead sources</Link></td></tr>)}
          </Table>
        </Card>
        {admin && (
          <Card title="Add a test case">
            <form action={saveCaseAction} className="space-y-3">
              <Field label="Name"><input name="name" className="input" required minLength={3} maxLength={120} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kind"><select name="kind" className="input">{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <Field label="Target" hint="A workflow key or an agent key."><input name="target" className="input" required list="targets" maxLength={60} /><datalist id="targets">{wfs.map((w) => <option key={w.id} value={w.key} />)}{agents.map((a) => <option key={a.key} value={a.key} />)}</datalist></Field>
              </div>
              <Field label="Input (JSON)" hint='Workflow: {"enquiry": {...}} or any trigger payload. Agent: {"text": "..."}. Duplicate: {"a": {...}, "b": {...}}.'><textarea name="input" className="input min-h-20 font-mono text-xs" defaultValue={'{"enquiry": {"contactName": "Sam Carter", "email": "sam.carter@northwind.example", "description": "Please send a quote for 20 licences."}}'} /></Field>
              <Field label="Mock responses by step id (JSON, optional)" hint='Example: {"create_lead": {"fail": 2, "error": "503 from Dataverse"}} simulates two failures before success.'><textarea name="mocks" className="input min-h-16 font-mono text-xs" defaultValue="{}" /></Field>
              <Field label="Expectations (JSON)" hint="Workflow: status, visited, notVisited, attempts, values, min, max. Agent: engine, warnings, refusedTools, values (paths start output.). Duplicate: duplicate, min, max (path confidence)."><textarea name="expect" className="input min-h-20 font-mono text-xs" defaultValue={'{"status": "succeeded", "visited": ["qualify"]}'} /></Field>
              <button className="btn btn-primary">Save test case</button>
            </form>
          </Card>)}
      </div>
    </>
  );
}
