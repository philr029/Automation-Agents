import Link from "next/link";
import { Empty, Head, Note, Panel, Status } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { mappings, questionIndex } from "@/lib/content";
import { fmtDate } from "@/lib/format";
import { staff } from "@/lib/roles";
export const metadata = { title: "Shared requirements" };
export default async function Page() {
  const s = await requireOrg(staff), idx = questionIndex(), d = await dbFor(s, async (q) => ({ codes: (await q("select code from org_frameworks")).map((x) => x.code), ok: await q("select * from mapping_reviews"), evidence: await q("select id, title, question_ids from evidence where archived_at is null and status = 'current'") }));
  const rows = mappings().map((m) => ({ ...m, qs: m.questionIds.map((i) => idx.get(i)!).filter((x) => x && d.codes.includes(x.framework)), ok: d.ok.find((x) => x.theme === m.theme) })).filter((m) => new Set(m.qs.map((x) => x.framework)).size > 1);
  return <><Head title="Shared requirements" intro="Where one piece of work can support more than one of your frameworks." crumbs={[{ href: "/app/controls", label: "Controls" }, { label: "Shared requirements" }]} /><div className="mb-6"><Note title="Drafts until a consultant checks them">A shared theme means the same evidence may help. It does not mean that meeting one requirement meets the other.</Note></div>
    {rows.length ? <div className="grid gap-5">{rows.map((m) => { const ev = d.evidence.filter((e) => e.question_ids.some((x: string) => m.questionIds.includes(x))); return <Panel key={m.theme} title={m.theme} aside={m.ok ? <Status tone="good">Checked by {m.ok.verified_name}, {fmtDate(m.ok.verified_at)}</Status> : <Status>Draft, not yet checked</Status>}><p>{m.description}</p><ul className="mt-3 divide-y border-y">{m.qs.map((x) => <li key={x.id} className="py-2"><Link className="link" href={`/app/frameworks/${x.framework}#${x.id}`}>{x.text}</Link><span className="small block">{x.frameworkName}</span></li>)}</ul><p className="small mt-3">{m.confidence === "strong" ? "Close match." : "Partial match."} {m.rationale}</p><p className="mt-2 text-[0.93rem]">{ev.length ? <>Evidence you already hold: {ev.map((e, i) => <span key={e.id}>{i > 0 && ", "}<Link className="link" href={`/app/evidence/${e.id}`}>{e.title}</Link></span>)}</> : "No evidence held for this theme yet."}</p></Panel>; })}</div> : <Empty title="Nothing shared yet">Add at least two frameworks to see where they overlap.</Empty>}</>;
}
