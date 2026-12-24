import Link from "next/link";
import { desc, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { createWorkflowAction, toggleWorkflowAction } from "@/app/suite-actions";
import { Badge, Card, Field, Notice, PageHeader, Stat, Table, ago, daysAgo } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { publicView } from "@/modules/integrations/admin";
import { TEMPLATES } from "@/modules/workflows/templates";
import { NODE_TYPES, RUN_STATUSES, isTrigger, type RunStatus } from "@/modules/workflows/types";

export const metadata = { title: "Workflows" };
export const dynamic = "force-dynamic";

export default async function Workflows({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), admin = can(user, "automation");
  const rows = await db.select().from(schema.workflows).orderBy(schema.workflows.name);
  const since = daysAgo(7);
  const counts = await db.select({ workflowId: schema.workflowRuns.workflowId, status: schema.workflowRuns.status, n: sql<number>`count(*)::int`, last: sql<Date>`max(${schema.workflowRuns.createdAt})` })
    .from(schema.workflowRuns).where(gte(schema.workflowRuns.createdAt, since)).groupBy(schema.workflowRuns.workflowId, schema.workflowRuns.status);
  const recent = await db.select().from(schema.workflowRuns).orderBy(desc(schema.workflowRuns.createdAt)).limit(12);
  const models = admin ? (await db.select().from(schema.integrations)).map(publicView).filter((i) => i.llm && i.enabled) : [];
  const total = (id: string, s?: string[]) => counts.filter((c) => c.workflowId === id && (!s || s.includes(c.status))).reduce((n, c) => n + c.n, 0);
  const name = (id: string) => rows.find((r) => r.id === id)?.name ?? "Deleted workflow";
  return (
    <>
      <PageHeader title="Workflows" description="Automations built from a trigger and steps. A workflow is edited as a draft, published to testing, then promoted to production. Only the production version can run live, and Dynamics changes still wait in the Review Queue." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Workflows" value={rows.length} />
        <Stat label="In production" value={rows.filter((r) => r.productionVersion && r.enabled).length} tone="ok" />
        <Stat label="Runs, last 7 days" value={counts.reduce((n, c) => n + c.n, 0)} href="/health" />
        <Stat label="Failed or dead-lettered, 7 days" value={counts.filter((c) => ["failed", "dead"].includes(c.status)).reduce((n, c) => n + c.n, 0)} tone={counts.some((c) => ["failed", "dead"].includes(c.status)) ? "bad" : undefined} href="/health#dead" />
      </div>
      <Card title="All workflows" className="mb-5">
        <Table head={["Workflow", "Trigger", "Testing", "Production", "Runs (7 days)", "Last run", ""]} empty={!rows.length}>
          {rows.map((w) => { const trig = w.draft.nodes.find((n) => isTrigger(n.type)); const bad = total(w.id, ["failed", "dead"]); const last = counts.filter((c) => c.workflowId === w.id).map((c) => new Date(c.last)).sort((a, b) => +b - +a)[0]; return (
            <tr key={w.id}>
              <td className="td"><Link className="link font-medium" href={`/workflows/${w.id}`}>{w.name}</Link><div className="max-w-md text-xs text-slate-500">{w.description}</div></td>
              <td className="td text-sm">{NODE_TYPES[trig?.type ?? ""]?.label ?? "—"}</td>
              <td className="td">{w.testingVersion ? <Badge tone="info">v{w.testingVersion}</Badge> : <span className="text-xs text-slate-500">Not published</span>}</td>
              <td className="td">{w.productionVersion ? <Badge tone={w.enabled ? "ok" : "muted"}>v{w.productionVersion}{w.enabled ? "" : " · paused"}</Badge> : <span className="text-xs text-slate-500">Not in production</span>}</td>
              <td className="td text-sm">{total(w.id)}{bad ? <span className="ml-2"><Badge tone="bad">{bad} failed</Badge></span> : null}</td>
              <td className="td text-sm text-slate-600">{last ? ago(last) : "Never"}</td>
              <td className="td text-right">{admin && <form action={toggleWorkflowAction}><input type="hidden" name="id" value={w.id} /><input type="hidden" name="returnTo" value="list" /><input type="hidden" name="enabled" value={String(!w.enabled)} /><button className="btn btn-sm">{w.enabled ? "Pause" : "Resume"}</button></form>}</td>
            </tr>); })}
        </Table>
      </Card>

      {admin && (
        <div className="mb-5 grid gap-4 lg:grid-cols-2">
          <Card title="New workflow from a template">
            <form action={createWorkflowAction} className="space-y-3">
              <Field label="Template"><select name="template" className="input" required defaultValue="">
                <option value="" disabled>Choose a template…</option>{TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select></Field>
              <Field label="Name (optional)"><input name="name" className="input" maxLength={80} /></Field>
              <ul className="space-y-1 text-xs text-slate-600">{TEMPLATES.map((t) => <li key={t.key}><span className="font-medium text-slate-800">{t.name}:</span> {t.description}</li>)}</ul>
              <button className="btn btn-primary">Create draft</button>
            </form>
          </Card>
          <Card title="New workflow from a description">
            <form action={createWorkflowAction} className="space-y-3">
              <Field label="Describe the automation" hint="The draft opens in the canvas for you to check. Nothing runs until you publish it."><textarea name="description" className="input min-h-28" required minLength={5} maxLength={2000} placeholder="Every weekday at 08:30 check source health and email ops@example.com if anything is failing." /></Field>
              <Field label="Generator" hint="An AI model only receives your description and the list of step types. Its answer is validated before it becomes a draft; if it is not valid, the built-in generator is used instead.">
                <select name="integration" className="input"><option value="">Built-in generator (no AI, nothing leaves the suite)</option>{models.map((m) => <option key={m.key} value={m.key}>AI model: {m.name}</option>)}</select></Field>
              <Field label="Name (optional)"><input name="name" className="input" maxLength={80} /></Field>
              <button className="btn btn-primary">Generate draft</button>
            </form>
          </Card>
        </div>
      )}

      <Card title="Recent runs" action={<Link className="link text-sm" href="/health">Automation health</Link>}>
        <Table head={["Started", "Workflow", "Environment", "Mode", "Trigger", "Status"]} empty={!recent.length}>
          {recent.map((r) => { const s = RUN_STATUSES[r.status as RunStatus]; return (
            <tr key={r.id}><td className="td text-sm"><Link className="link" href={`/workflows/runs/${r.id}`}>{ago(r.createdAt)}</Link></td><td className="td text-sm">{name(r.workflowId)}</td><td className="td text-sm">{r.environment}{r.version ? ` v${r.version}` : ""}</td><td className="td text-sm">{r.mode.replace("_", " ")}</td><td className="td text-sm">{r.triggerType}</td><td className="td"><Badge tone={s?.tone}>{s?.label ?? r.status}</Badge></td></tr>); })}
        </Table>
      </Card>
    </>
  );
}
