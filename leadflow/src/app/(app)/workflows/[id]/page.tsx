import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { promoteAction, restoreDraftAction, rollbackAction, runWorkflowAction, setWebhookSecretAction, toggleWorkflowAction } from "@/app/suite-actions";
import { Badge, Card, Field, Notice, PageHeader, Table, ago, fmt } from "@/components/ui";
import { WorkflowEditor } from "@/components/workflows/editor";
import { env } from "@/lib/env";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { AGENT_TOOLS } from "@/modules/agents/tools";
import { publicView } from "@/modules/integrations/admin";
import { known, versionsOf } from "@/modules/workflows/store";
import { RUN_STATUSES, isTrigger, type RunStatus } from "@/modules/workflows/types";
import { validateWorkflow } from "@/modules/workflows/validate";

export const metadata = { title: "Workflow" };
export const dynamic = "force-dynamic";

export default async function Workflow({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), { id } = await params, sp = await searchParams, db = await getDb();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [wf] = await db.select().from(schema.workflows).where(eq(schema.workflows.id, id));
  if (!wf) notFound();
  const admin = can(user, "automation"), reviewer = can(user, "review");
  const [versions, runs, agents, ints, st] = await Promise.all([
    versionsOf(db, id), db.select().from(schema.workflowRuns).where(eq(schema.workflowRuns.workflowId, id)).orderBy(desc(schema.workflowRuns.createdAt)).limit(15),
    db.select().from(schema.agents).orderBy(schema.agents.name), db.select().from(schema.integrations).orderBy(schema.integrations.name), getSettings(db),
  ]);
  const check = validateWorkflow(wf.draft, await known(db));
  const errors = check.issues.filter((i) => i.level === "error");
  const options = {
    agents: agents.filter((a) => a.enabled).map((a) => ({ key: a.key, name: a.name, tools: a.allowedTools })),
    integrations: ints.map(publicView).filter((i) => i.enabled).map((i) => ({ key: i.key, name: i.name, kind: i.kindLabel, llm: i.llm })),
    tools: Object.entries(AGENT_TOOLS).map(([name, t]) => ({ name, description: t.description, kind: t.kind })),
  };
  const trigger = wf.draft.nodes.find((n) => isTrigger(n.type));
  const latest = versions[0]?.version;
  const draftIsPublished = versions[0] && JSON.stringify(versions[0].definition) === JSON.stringify(wf.draft);
  const hidden = <input type="hidden" name="id" value={wf.id} />;
  return (
    <>
      <PageHeader title={wf.name} description={wf.description ?? undefined}>
        <Link className="btn btn-sm" href="/workflows">All workflows</Link>
        {admin && <form action={toggleWorkflowAction}>{hidden}<input type="hidden" name="enabled" value={String(!wf.enabled)} /><button className="btn btn-sm">{wf.enabled ? "Pause triggers" : "Resume triggers"}</button></form>}
      </PageHeader>
      <Notice text={sp.notice} />
      {!wf.enabled && <Notice tone="warn" text="This workflow is paused. Its triggers will not start live runs until it is resumed." />}
      {st.automation.killSwitch && <Notice tone="bad" text="The emergency stop is on. No live workflow runs will start." />}

      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <div className="card p-3"><div className="label">Draft</div><div className="text-sm text-slate-800">Edited {ago(wf.draftUpdatedAt)}{wf.draftUpdatedBy ? ` by ${wf.draftUpdatedBy}` : ""}</div>
          <div className="mt-1 text-xs text-slate-600">{errors.length ? <Badge tone="bad">{errors.length} error{errors.length > 1 ? "s" : ""}: cannot be published</Badge> : draftIsPublished ? <Badge tone="muted">Same as v{latest}</Badge> : <Badge tone="info">Unpublished changes</Badge>}</div>
          {admin && <form action={promoteAction} className="mt-3 space-y-2">{hidden}<input type="hidden" name="to" value="testing" /><input name="note" className="input" maxLength={200} placeholder="What changed (optional)" /><button className="btn btn-sm btn-primary" disabled={!!errors.length}>Publish draft to testing</button></form>}
        </div>
        <div className="card p-3"><div className="label">Testing</div><div className="text-sm text-slate-800">{wf.testingVersion ? `Version ${wf.testingVersion}` : "Nothing published yet"}</div>
          <p className="mt-1 text-xs text-slate-600">Testing runs are always dry runs: they read real data but only describe what they would change.</p>
          {admin && wf.testingVersion && wf.testingVersion !== wf.productionVersion && <form action={promoteAction} className="mt-3">{hidden}<input type="hidden" name="to" value="production" /><button className="btn btn-sm btn-primary">Promote v{wf.testingVersion} to production</button></form>}
        </div>
        <div className="card p-3"><div className="label">Production</div><div className="text-sm text-slate-800">{wf.productionVersion ? `Version ${wf.productionVersion}, since ${fmt(wf.productionSince)}` : "Not in production"}</div>
          <p className="mt-1 text-xs text-slate-600">Only this version runs live. Dynamics changes it proposes still need approval in the <Link className="link" href="/review">Review Queue</Link>.</p>
        </div>
      </div>

      <WorkflowEditor key={wf.draftUpdatedAt.toISOString()} workflowId={wf.id} initial={wf.draft} name={wf.name} description={wf.description ?? ""} canEdit={admin} options={options} />

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title="Run now">
          {reviewer ? (
            <form action={runWorkflowAction} className="space-y-3">{hidden}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Environment"><select name="environment" className="input" defaultValue="draft"><option value="draft">Draft (saved canvas)</option>{wf.testingVersion && <option value="testing">Testing v{wf.testingVersion}</option>}{wf.productionVersion && <option value="production">Production v{wf.productionVersion}</option>}</select></Field>
                <Field label="Mode"><select name="mode" className="input" defaultValue="simulation"><option value="simulation">Simulation: no external calls at all</option><option value="dry_run">Dry run: reads real data, changes nothing</option>{admin && wf.productionVersion && <option value="live">Live (production only)</option>}</select></Field>
              </div>
              <Field label="Enquiry reference (optional)" hint="Leave blank in simulation to use a synthetic lead."><input name="enquiry" className="input" placeholder="ENQ-12" maxLength={40} /></Field>
              <Field label="Test payload (optional JSON object)" hint="Available to steps as trigger.<field>."><textarea name="payload" className="input min-h-16 font-mono text-xs" placeholder='{"body": {"email": "sam@northwind.example"}}' /></Field>
              <button className="btn btn-primary">Start run</button>
              <p className="text-xs text-slate-600">Draft and testing can never run live. A live run needs an administrator and the production version.</p>
            </form>
          ) : <p className="text-sm text-slate-600">Reviewers and administrators can start runs.</p>}
        </Card>

        <Card title="Versions">
          <Table head={["Version", "Published", "Note", ""]} empty={!versions.length}>
            {versions.map((v) => (
              <tr key={v.id}>
                <td className="td text-sm">v{v.version} {v.version === wf.productionVersion && <Badge tone="ok">production</Badge>} {v.version === wf.testingVersion && <Badge tone="info">testing</Badge>}</td>
                <td className="td text-sm text-slate-600">{fmt(v.createdAt)}<div className="text-xs">{v.createdBy}</div></td>
                <td className="td text-sm">{v.note || "—"}</td>
                <td className="td">{admin && <div className="flex flex-wrap justify-end gap-1">
                  {wf.productionVersion && v.version !== wf.productionVersion && <form action={rollbackAction}>{hidden}<input type="hidden" name="version" value={v.version} /><button className="btn btn-sm" title="Make this the production version">{v.version < wf.productionVersion ? "Roll back to" : "Use in production"}</button></form>}
                  <form action={restoreDraftAction}>{hidden}<input type="hidden" name="version" value={v.version} /><button className="btn btn-sm" title="Copy this version into the draft, replacing the current draft">Copy to draft</button></form>
                </div>}</td>
              </tr>))}
          </Table>
          <p className="mt-2 text-xs text-slate-600">Published versions never change. Rolling back moves production to an earlier version; runs already in flight finish on the version they started with.</p>
        </Card>

        {trigger?.type === "trigger.webhook" && (
          <Card title="Webhook trigger">
            <p className="text-sm text-slate-700">Send a signed <code>POST</code> to:</p>
            <p className="my-2 rounded-md bg-slate-100 px-2 py-1.5 font-mono text-xs break-all">{env.baseUrl.replace(/\/$/, "")}/api/workflows/hooks/{wf.key}</p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
              <li><code>X-LeadFlow-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex HMAC-SHA256 of &quot;t.rawBody&quot; using the signing secret&gt;</code> — the timestamp must be within five minutes.</li>
              <li><code>X-LeadFlow-Delivery: &lt;unique id&gt;</code> — a repeated id is acknowledged but not run again.</li>
              <li>Unsigned or wrongly signed requests are rejected. The workflow must be in production and not paused.</li>
            </ul>
            <p className="mt-2 text-sm">{wf.webhookSecretEnc ? <Badge tone="ok">Signing secret is set</Badge> : <Badge tone="warn">No signing secret: every request is rejected</Badge>}</p>
            {admin && <form action={setWebhookSecretAction} className="mt-3 flex flex-wrap items-end gap-2">{hidden}<label className="min-w-56 flex-1"><span className="label">{wf.webhookSecretEnc ? "Replace signing secret" : "Signing secret"} (24+ characters)</span><input name="secret" type="password" autoComplete="off" minLength={24} required className="input" /></label><button className="btn">Store secret</button></form>}
          </Card>
        )}

        <Card title="Recent runs" className={trigger?.type === "trigger.webhook" ? "" : "lg:col-span-2"}>
          <Table head={["Started", "Environment", "Mode", "Trigger", "Status", "Started by"]} empty={!runs.length}>
            {runs.map((r) => { const s = RUN_STATUSES[r.status as RunStatus]; return (
              <tr key={r.id}><td className="td text-sm"><Link className="link" href={`/workflows/runs/${r.id}`}>{fmt(r.createdAt)}</Link></td><td className="td text-sm">{r.environment}{r.version ? ` v${r.version}` : ""}</td><td className="td text-sm">{r.mode.replace("_", " ")}</td><td className="td text-sm">{r.triggerType}</td><td className="td"><Badge tone={s?.tone}>{s?.label ?? r.status}</Badge></td><td className="td text-sm text-slate-600">{r.startedBy}</td></tr>); })}
          </Table>
        </Card>
      </div>
    </>
  );
}
