import Link from "next/link";
import { ActionForm } from "@/components/client";
import { Empty, Head, LinkButton, Panel, Status } from "@/components/ui";
import { latestAssessments } from "@/lib/assessments";
import { dbFor, requireOrg } from "@/lib/auth";
import { frameworks } from "@/lib/content";
import { fmtDate, today } from "@/lib/format";
import { managers, staff } from "@/lib/roles";
import { addFramework } from "../work-actions";
export const metadata = { title: "Frameworks" };
const groups = { "cyber-essentials": "Cyber Essentials", iso: "ISO standards", ai: "Artificial intelligence", training: "People" } as const;
export default async function Page() {
  const s = await requireOrg(staff), d = await dbFor(s, async (q) => ({ mine: await q("select f.*, p.name as owner from org_frameworks f left join people p on p.id = f.owner_id order by f.created_at"), all: await latestAssessments(q, s.org.id) })), can = managers.includes(s.org.role), mine = d.mine.map((m) => ({ ...m, code: m.code as string, target_date: m.target_date as string | null, renewal_date: m.renewal_date as string | null, owner: m.owner as string | null, fw: frameworks().find((f) => f.code === m.code)!, l: d.all.find((l) => l.framework.code === m.code) }));
  return <><Head title="Frameworks" intro="The standards and schemes you are preparing for. Evidence you collect for one can support others." actions={<LinkButton kind="secondary" href="/app/mapping">Shared requirements</LinkButton>} />
    {mine.length ? <ul className="panel divide-y">{mine.map((m) => <li key={m.code} className="grid items-center gap-x-6 gap-y-2 p-5 md:grid-cols-[1fr_auto_10rem]"><div><Link className="link font-display text-lg font-medium" href={`/app/frameworks/${m.code}`}>{m.fw.shortName}</Link><p className="small">{m.owner ?? "No owner"}{m.target_date && `. Target ${fmtDate(m.target_date)}`}{m.renewal_date && `. Renewal ${fmtDate(m.renewal_date)}`}</p></div><div>{m.l ? <span className="flex items-center gap-3"><span className="font-display text-xl font-semibold tabular-nums">{m.l.result.score}%</span><Status tone={m.l.result.blockers.length ? "bad" : m.l.result.ready ? "good" : "neutral"}>{m.l.result.headline}</Status></span> : <Status>Not assessed</Status>}</div><div className="md:text-right">{m.renewal_date && m.renewal_date < today() ? <Status tone="bad">Renewal passed</Status> : m.l ? <Link className="link" href={`/app/assessments/${m.l.assessment.id}`}>Open assessment</Link> : null}</div></li>)}</ul> : <Empty title="No frameworks yet">Choose one below. Most organisations start with Cyber Essentials.</Empty>}
    {can && <div className="mt-10 grid gap-6">{Object.entries(groups).map(([k, title]) => { const list = frameworks().filter((f) => f.kind === k && !mine.some((m) => m.code === f.code)); return list.length ? <Panel key={k} title={`Add: ${title}`}><ul className="divide-y">{list.map((f) => <li key={f.code} className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><div className="min-w-0 max-w-2xl flex-1 basis-72"><p className="font-display font-medium">{f.name}</p><p className="small">{f.questions.length} questions. {f.summary}</p></div><ActionForm inline kind="secondary" action={addFramework.bind(null, f.code)} submit={<>Add<span className="sr-only"> {f.shortName}</span></>} /></li>)}</ul></Panel> : null; })}</div>}</>;
}
