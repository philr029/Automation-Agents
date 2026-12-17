import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { askAssistant, assistantPropose } from "@/app/platform-actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Notice, PageHeader, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { ASSISTANT_HELP } from "@/modules/assistant";

export const metadata = { title: "Lead Assistant" };
const EXAMPLES = ["Which leads are missing from Dynamics this week?", "What has breached its service level?", "Are any connections failing?", "What is waiting for approval?"];

export default async function Assistant({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), st = await getSettings(db);
  const history = await db.select().from(schema.assistantMessages).where(eq(schema.assistantMessages.userId, user.id)).orderBy(desc(schema.assistantMessages.createdAt)).limit(20);
  const modelOn = st.ai.enabled && !!st.assistant.integrationKey && !st.automation.killSwitch, review = can(user, "review");
  return (
    <>
      <PageHeader title="Lead Assistant" description="Ask about enquiries, service levels, connections and approvals. Answers come only from what this system holds, with links to the records behind them. The assistant can read; it cannot change anything." />
      <Notice text={sp.notice} />
      <Card className="mb-4">
        <form action={askAssistant} className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1"><span className="label">Your question</span><input className="input w-full" name="question" required minLength={2} maxLength={500} placeholder="e.g. What is happening with ENQ-42?" autoComplete="off" /></label>
          <button className="btn btn-primary">Ask</button>
        </form>
        <div className="mt-2 flex flex-wrap gap-1.5">{EXAMPLES.map((q) => <form key={q} action={askAssistant}><input type="hidden" name="question" value={q} /><button className="btn btn-sm">{q}</button></form>)}</div>
        <p className="mt-3 text-xs text-slate-500">{modelOn
          ? `A language model (${st.assistant.integrationKey}) chooses which look-ups to run and words the answer. It is sent counts, statuses and ENQ references only — never names, email addresses, telephone numbers or enquiry text. Its answers are labelled “AI-generated” and are discarded if they mention a record that was not looked up.`
          : "Answers are produced by built-in logic, not a language model. An administrator can name an approved model provider in Administration (assistant.integrationKey) to have a model word the answers."} Questions and answers are kept for 90 days and are visible only to you.</p>
      </Card>
      <ul className="space-y-3">
        {history.map((m, i) => { const refs = [...new Set(m.records.map((r) => r.label.match(/^ENQ-(\d+)/)?.[1]).filter(Boolean))].slice(0, 3); return (
          <li key={m.id} id={i === 0 ? "latest" : undefined} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><p className="text-sm font-medium">{m.question}</p>
              <div className="flex items-center gap-2 text-xs text-slate-500">{m.engine === "model" ? <Badge tone="warn">AI-generated — check before relying on it</Badge> : <Badge>Built-in answer</Badge>}<span>{fmt(m.createdAt)}</span></div></div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{m.answer}</p>
            {m.warnings.map((w) => <p key={w} className="mt-2 text-xs text-amber-800">{w}</p>)}
            {!!m.facts.length && <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{m.facts.map((f, n) => <div key={n} className="flex justify-between gap-3 border-b border-line py-0.5"><dt className="text-slate-600">{f.label}</dt><dd className="text-right font-medium">{f.href ? <Link className="link" href={f.href}>{f.value}</Link> : f.value}</dd></div>)}</dl>}
            {!!m.records.length && <p className="mt-3 text-xs text-slate-600">Records behind this answer: {m.records.map((r, n) => <span key={r.href}>{n > 0 && " · "}<Link className="link" href={r.href}>{r.label}</Link></span>)}</p>}
            {review && !!refs.length && <div className="mt-3 flex flex-wrap gap-2">{refs.map((r) => <form key={r} action={assistantPropose}><input type="hidden" name="ref" value={r} /><button className="btn btn-sm">Propose a follow-up task for ENQ-{r}</button></form>)}
              <span className="self-center text-xs text-slate-500">Goes to the Approval Centre; nothing is created in Dynamics until a reviewer approves it.</span></div>}
          </li>); })}
      </ul>
      {!history.length && <p className="card p-6 text-sm text-slate-600">{ASSISTANT_HELP}</p>}
    </>
  );
}
