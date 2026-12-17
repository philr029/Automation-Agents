import Link from "next/link";
import { gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Badge, Notice, PageHeader, daysAgo } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { AGENT_TOOLS } from "@/modules/agents/tools";

export const metadata = { title: "AI agents" };
export const dynamic = "force-dynamic";

export default async function Agents({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser("view");
  const sp = await searchParams, db = await getDb(), st = await getSettings(db);
  const agents = await db.select().from(schema.agents).orderBy(schema.agents.name);
  const ints = await db.select().from(schema.integrations);
  const usage = await db.select({ agentKey: schema.usageEvents.agentKey, calls: sql<number>`count(*)::int`, tokens: sql<number>`coalesce(sum(${schema.usageEvents.inputTokens} + ${schema.usageEvents.outputTokens}), 0)::int` })
    .from(schema.usageEvents).where(gte(schema.usageEvents.at, daysAgo(30))).groupBy(schema.usageEvents.agentKey);
  const aiOff = !st.ai.enabled || st.automation.killSwitch;
  return (
    <>
      <PageHeader title="AI agents" description="Specialist agents that workflows can call. Each one has a fixed role, an explicit list of permitted tools, and built-in rules that answer when no model is connected. Agents can read and propose; they can never write to Dynamics, send email or approve anything themselves." />
      <Notice text={sp.notice} />
      {aiOff && <Notice tone="warn" text={st.automation.killSwitch ? "The emergency stop is on: agents answer with their built-in rules only." : "AI assistance is switched off in Admin settings: agents answer with their built-in rules only. No text is sent to any model."} />}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((a) => { const model = ints.find((i) => i.id === a.integrationId); const u = usage.find((x) => x.agentKey === a.key); return (
          <Link key={a.id} href={`/agents/${a.key}`} className="card block p-4 hover:border-slate-400">
            <div className="flex items-start justify-between gap-2"><h2 className="text-sm font-semibold text-slate-900">{a.name}</h2>{a.enabled ? <Badge tone="ok">Enabled</Badge> : <Badge>Disabled</Badge>}</div>
            <p className="mt-1 text-sm text-slate-600">{a.description}</p>
            <dl className="mt-3 space-y-1 text-xs text-slate-600">
              <div><dt className="inline font-medium text-slate-800">Engine: </dt><dd className="inline">{model && model.enabled && !aiOff ? `${model.name}${a.model ? ` (${a.model})` : ""}` : model ? `Built-in rules (${model.enabled ? "AI is off" : "model integration disabled"})` : "Built-in rules (no model connected)"}</dd></div>
              <div><dt className="inline font-medium text-slate-800">Tools: </dt><dd className="inline">{a.allowedTools.length ? a.allowedTools.map((t) => `${t}${AGENT_TOOLS[t]?.kind === "propose" ? " (proposes)" : ""}`).join(", ") : "none"}</dd></div>
              <div><dt className="inline font-medium text-slate-800">Last 30 days: </dt><dd className="inline">{u ? `${u.calls} model call${u.calls === 1 ? "" : "s"}, ${u.tokens.toLocaleString("en-GB")} tokens` : "no model calls"}</dd></div>
            </dl>
          </Link>); })}
      </div>
      {!agents.length && <p className="card p-6 text-center text-sm text-slate-500">No agents are set up yet. They are created automatically when the application starts.</p>}
    </>
  );
}
