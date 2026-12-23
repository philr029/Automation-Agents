"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import { DeleteDialog, RecordDialog, type F } from "@/components/record-form";
import { Button, Demo, Dialog, Empty, Facts, Load, Region, Select, Status, Table, type Tone } from "@/components/ui";
import { useGet } from "@/lib/api";
import { cx, day, overdue, plural, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Capped, Filters, SearchBox, useUrl, type List } from "./shared";

interface Risk { id: string; title: string; description: string | null; category: string | null; likelihood: number; impact: number; treatment: string; treatment_plan: string | null; owner: string | null; status: string; review_on: string | null; is_demo: boolean }
const LIKELY = ["Rare", "Unlikely", "Possible", "Likely", "Almost certain"], IMPACT = ["Negligible", "Minor", "Moderate", "Major", "Severe"];
const band = (n: number): { label: string; tone: Tone; css: string } => n >= 15 ? { label: "Critical", tone: "crit", css: "var(--bf-crit)" } : n >= 10 ? { label: "High", tone: "warn", css: "var(--bf-warn)" } : n >= 5 ? { label: "Medium", tone: "violet", css: "var(--bf-violet)" } : { label: "Low", tone: "cyan", css: "var(--bf-cyan)" };
const Score = ({ r }: { r: Risk }) => <Status tone={band(r.likelihood * r.impact).tone}><span className="tabular-nums">{r.likelihood * r.impact}</span> {band(r.likelihood * r.impact).label}</Status>;
const scale = (names: string[]) => names.map((label, i) => ({ value: String(i + 1), label: `${i + 1} ${label}` }));
const FIELDS: F[] = [
  { name: "title", label: "Risk", required: true, placeholder: "What could happen, and to what" }, { name: "description", label: "Description", type: "textarea", rows: 3 },
  { name: "likelihood", label: "Likelihood", type: "select", options: scale(LIKELY), default: "3", half: true }, { name: "impact", label: "Impact", type: "select", options: scale(IMPACT), default: "3", half: true },
  { name: "treatment", label: "Treatment", type: "select", options: ["mitigate", "accept", "transfer", "avoid"], half: true }, { name: "status", label: "Status", type: "select", options: ["open", "treated", "closed"], half: true },
  { name: "treatment_plan", label: "Treatment plan", type: "textarea", rows: 3 }, { name: "category", label: "Category", half: true }, { name: "owner", label: "Owner", half: true }, { name: "review_on", label: "Review on", type: "date", half: true },
];
const numbers = (b: Record<string, any>) => ({ ...b, ...(b.likelihood ? { likelihood: Number(b.likelihood) } : {}), ...(b.impact ? { impact: Number(b.impact) } : {}) });

export function Risks() {
  const url = useUrl(), can = useCan(), del = useCan("records.delete"), status = url.get("status", "open"), q = url.get("q"), cell = url.get("cell");
  const query = useGet<List<Risk>>(`/risks?limit=500${status === "all" ? "" : `&status=${encodeURIComponent(status)}`}${q ? `&q=${encodeURIComponent(q)}` : ""}`, { placeholderData: (p) => p });
  const [view, setView] = useState<string | null>(null), [edit, setEdit] = useState<Risk | null>(null), [gone, setGone] = useState<Risk | null>(null);
  const [l, i] = cell.split("x").map(Number), clear = () => url.set({ status: null, q: null, cell: null });
  return (
    <>
      <Filters><SearchBox label="Search risks" value={q} onChange={(v) => url.set({ q: v })} /><Select aria-label="Status" className="w-40 max-sm:flex-1" value={status} onChange={(e) => url.set({ status: e.target.value === "open" ? null : e.target.value })} options={["open", "treated", "closed", { value: "all", label: "All statuses" }]} />{cell && <Button kind="quiet" onClick={() => url.set({ cell: null })}>Clear matrix selection</Button>}</Filters>
      <Load q={query} rows={8}>{(d) => { const rows = cell ? d.items.filter((r) => r.likelihood === l && r.impact === i) : d.items, open = d.items.find((r) => r.id === view); return <>
        <div className="grid gap-x-10 xl:grid-cols-[minmax(0,1fr)_440px]">
          <Region title="Register" note={cell ? `${LIKELY[l - 1]} and ${IMPACT[i - 1]?.toLowerCase()}: ${plural(rows.length, "risk")}` : plural(rows.length, "risk")} className="max-xl:order-2">
            <Table label="Risks" rows={rows} onRow={(r) => setView(r.id)} empty={cell || q || status !== "open" ? <Empty title="No risks match" action={<Button onClick={clear}>Clear filters</Button>} /> : <Empty title="No open risks recorded" action={can && <Button icon={Plus} onClick={() => url.set({ new: "1" })}>Add a risk</Button>}>Record what could go wrong, who owns it and when it will be looked at again.</Empty>} cols={[
              { key: "title", label: "Risk", render: (r) => <>{r.title}{r.is_demo && <span className="ml-2"><Demo /></span>}</> }, { key: "score", label: "Score", render: (r) => <Score r={r} /> },
              { key: "treatment", label: "Treatment", hide: "md", className: "text-label text-ink-2", render: (r) => words(r.treatment) }, { key: "owner", label: "Owner", hide: "md", className: "text-label text-ink-2" },
              ...(status === "open" ? [] : [{ key: "status", label: "Status", hide: "md" as const, render: (r: Risk) => <Status value={r.status} /> }]),
              { key: "review_on", label: "Review", hide: "sm", className: "whitespace-nowrap text-label text-ink-2", render: (r) => r.status === "open" && overdue(r.review_on) ? <Status tone="warn">Overdue, {day(r.review_on)}</Status> : day(r.review_on) },
            ]} /><Capped shown={d.items.length} total={d.total} what="risks" />
          </Region>
          <Region title="Likelihood and impact" note="Score is likelihood × impact. Choose a square to filter the register." className="max-xl:order-1"><Matrix rows={d.items} cell={cell} onPick={(c) => url.set({ cell: c === cell ? null : c })} /></Region>
        </div>
        {open && !edit && !gone && <Dialog open onClose={() => setView(null)} title={open.title} wide footer={<>{can && del && <Button kind="danger" onClick={() => setGone(open)}>Delete</Button>}{can && <Button onClick={() => setEdit(open)}>Edit</Button>}</>}>
          <Facts rows={[["Score", <Score key="s" r={open} />], ["Status", <Status key="t" value={open.status} />], ["Likelihood", `${open.likelihood} ${LIKELY[open.likelihood - 1]}`], ["Impact", `${open.impact} ${IMPACT[open.impact - 1]}`], ["Treatment", words(open.treatment)], ["Owner", open.owner], ["Category", open.category], ["Review on", day(open.review_on)]]} />
          {[["Description", open.description], ["Treatment plan", open.treatment_plan]].map(([k, v]) => <div key={k} className="mt-5"><h3 className="mb-1 text-head">{k}</h3><p className={cx("whitespace-pre-wrap [overflow-wrap:anywhere]", v ? "text-ink-2" : "text-label text-ink-3")}>{v || "Not written."}</p></div>)}
        </Dialog>}
      </>; }}</Load>
      <RecordDialog open={!!edit || (can && url.get("new") === "1")} onClose={() => { if (edit) setEdit(null); else url.set({ new: null }); }} title={edit ? "Edit risk" : "New risk"} path="/risks" record={edit} fields={FIELDS} before={numbers} refresh={["/risks"]} submit={edit ? undefined : "Add risk"} wide />
      <DeleteDialog open={!!gone} onClose={() => { setGone(null); setView(null); }} path={`/risks/${gone?.id}`} what="risk" refresh={["/risks"]}><p>“{gone?.title}” is deleted. To keep a record of it, close it instead. This can’t be undone.</p></DeleteDialog>
    </>
  );
}
function Matrix({ rows, cell, onPick }: { rows: Risk[]; cell: string; onPick: (c: string) => void }) {
  const count = (l: number, i: number) => rows.filter((r) => r.likelihood === l && r.impact === i).length;
  return (
    <div>
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-center">
        <caption className="sr-only">Number of risks at each likelihood and impact</caption>
        <thead><tr><td className="w-[76px] pb-1 text-left align-bottom text-cap text-ink-3">Likelihood</td>{IMPACT.map((n, i) => <th key={n} scope="col" className="pb-1 align-bottom text-[11px] font-normal leading-[14px] text-ink-3"><span className="block font-medium text-ink-2">{i + 1}</span><span className="max-sm:sr-only">{n}</span></th>)}</tr></thead>
        <tbody>{[5, 4, 3, 2, 1].map((l) => <tr key={l}><th scope="row" className="pr-2 text-left text-[11px] font-normal leading-[14px] text-ink-3"><span className="font-medium text-ink-2">{l}</span> {LIKELY[l - 1]}</th>{[1, 2, 3, 4, 5].map((i) => { const n = count(l, i), b = band(l * i), key = `${l}x${i}`, on = cell === key; return <td key={i} className="p-0"><button type="button" aria-pressed={on} disabled={!n && !on} onClick={() => onPick(key)} className={cx("relative flex h-13 w-full items-center justify-center rounded-sm border-b-2 transition-colors", on && "outline-2 -outline-offset-2 outline-cyan", !!n && "hover:brightness-110")} style={{ borderColor: b.css, background: `color-mix(in srgb, ${b.css} ${n ? 24 : 7}%, var(--bf-canvas))` }}><span className="absolute left-1.5 top-0.5 text-[11px] leading-[16px] text-ink-2"><span className="sr-only">Score </span>{l * i}</span><span className="sr-only">, {b.label.toLowerCase()}, {LIKELY[l - 1].toLowerCase()} and {IMPACT[i - 1].toLowerCase()}: </span>{n ? <span className="text-title font-semibold text-ink">{n}<span className="sr-only"> {n === 1 ? "risk" : "risks"}</span></span> : <span className="sr-only">no risks</span>}</button></td>; })}</tr>)}</tbody>
      </table>
      <p className="mt-2 text-right text-cap text-ink-3">Impact</p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{([[1, "1 to 4"], [5, "5 to 9"], [10, "10 to 14"], [15, "15 to 25"]] as const).map(([n, t]) => <li key={n}><Status tone={band(n).tone}>{band(n).label}, {t}</Status></li>)}</ul>
    </div>
  );
}
