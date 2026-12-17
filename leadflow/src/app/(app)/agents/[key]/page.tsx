import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { saveAgentAction } from "@/app/suite-actions";
import { AgentTryout } from "@/components/agents/tryout";
import { Badge, Card, Field, Notice, PageHeader, Table, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { BUILTIN_AGENTS } from "@/modules/agents/builtin";
import { AGENT_TOOLS } from "@/modules/agents/tools";
import { LLM_KINDS } from "@/modules/integrations/kinds";

export const metadata = { title: "AI agent" };
export const dynamic = "force-dynamic";
const SAMPLE = "Hello, I'm Priya Shah from Northwind Logistics. We need a quote for 40 licences before the end of the month. You can reach me on priya.shah@northwind.example or 01632 960123.";

export default async function Agent({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), { key } = await params, sp = await searchParams, db = await getDb();
  const [agent] = await db.select().from(schema.agents).where(eq(schema.agents.key, key.slice(0, 60)));
  const spec = BUILTIN_AGENTS.find((a) => a.role === agent?.role);
  if (!agent || !spec) notFound();
  const admin = can(user, "automation");
  const models = (await db.select().from(schema.integrations).orderBy(schema.integrations.name)).filter((i) => LLM_KINDS.includes(i.kind));
  const usage = await db.select().from(schema.usageEvents).where(eq(schema.usageEvents.agentKey, agent.key)).orderBy(desc(schema.usageEvents.at)).limit(10);
  return (
    <>
      <PageHeader title={agent.name} description={agent.description ?? undefined}><Link className="btn btn-sm" href="/agents">All agents</Link></PageHeader>
      <Notice text={sp.notice} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Configuration">
          <form action={saveAgentAction} className="space-y-3">
            <input type="hidden" name="id" value={agent.id} />
            <fieldset disabled={!admin} className="space-y-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={agent.enabled} /> Enabled</label>
              <Field label="Model provider" hint="Without a provider the agent uses its built-in rules. Providers are added in the Integration Centre.">
                <select name="integrationId" className="input" defaultValue={agent.integrationId ?? ""}><option value="">None: built-in rules only</option>{models.map((m) => <option key={m.id} value={m.id}>{m.name}{m.enabled ? "" : " (disabled)"}</option>)}</select></Field>
              <Field label="Model override (optional)" hint="Leave blank to use the model set on the provider."><input name="model" className="input" maxLength={100} defaultValue={agent.model ?? ""} /></Field>
              <Field label="Additional instructions" hint="Added after the role's fixed instructions and security rules, which cannot be edited here."><textarea name="instructions" className="input min-h-28" maxLength={4000} defaultValue={agent.instructions} /></Field>
              <div><span className="label">Permitted tools</span>
                <div className="space-y-1.5">{spec.tools.map((t) => (
                  <label key={t} className="flex items-start gap-2 text-sm"><input type="checkbox" name="tools" value={t} className="mt-1" defaultChecked={agent.allowedTools.includes(t)} />
                    <span><code className="text-xs">{t}</code> {AGENT_TOOLS[t]?.kind === "propose" ? <Badge tone="warn">proposes to the Review Queue</Badge> : <Badge>read-only</Badge>}<span className="block text-xs text-slate-600">{AGENT_TOOLS[t]?.description}</span></span></label>))}
                  {!spec.tools.length && <p className="text-xs text-slate-600">This role uses no tools.</p>}</div>
                <p className="mt-1 text-xs text-slate-600">Only tools defined for this role can be granted. A workflow step can narrow the list further but never widen it.</p></div>
              <Field label="Maximum model turns"><input name="maxSteps" type="number" min={1} max={12} className="input w-24" defaultValue={agent.maxSteps} /></Field>
              {admin && <button className="btn btn-primary">Save agent</button>}
            </fieldset>
            {!admin && <p className="text-xs text-slate-600">Only administrators can change agents.</p>}
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="Try it">{can(user, "review") ? <AgentTryout agentKey={agent.key} sample={SAMPLE} /> : <p className="text-sm text-slate-600">Reviewers and administrators can try agents.</p>}</Card>
          <Card title="Fixed behaviour">
            <p className="text-sm whitespace-pre-wrap text-slate-700">{spec.instructions}</p>
            <p className="mt-2 text-xs text-slate-600"><span className="font-medium">Answer format:</span> {spec.outputHint}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
              <li>Emails, form text and ticket text are passed as fenced, untrusted data and are never treated as instructions.</li>
              <li>The answer must match the role&apos;s schema; anything else is discarded and the built-in rules answer instead.</li>
              <li>Credentials are never included in a prompt.</li>
            </ul>
          </Card>
          <Card title="Recent model calls">
            <Table head={["When", "Provider", "Model", "Tokens in / out", "Result"]} empty={!usage.length}>
              {usage.map((u) => <tr key={u.id}><td className="td text-sm">{fmt(u.at)}</td><td className="td text-sm">{u.provider}</td><td className="td text-sm">{u.model ?? "—"}</td><td className="td text-sm">{u.inputTokens} / {u.outputTokens}</td><td className="td">{u.ok ? <Badge tone="ok">ok</Badge> : <Badge tone="bad">failed</Badge>}</td></tr>)}
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}
