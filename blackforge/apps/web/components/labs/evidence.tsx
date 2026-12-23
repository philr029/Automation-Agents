"use client";
import { ArrowDown, ArrowUp, Search, WrapText } from "lucide-react";
import { useMemo, useState } from "react";
import { cx, plural } from "@/lib/format";
import { CopyButton, IconButton, Input } from "../ui";

export interface Artefact { id: string; title: string; kind: "table" | "text"; language?: string; content?: string; columns?: string[]; rows?: string[][] }
/** Highlights matches as text nodes. Evidence is never treated as HTML. */
function Hit({ text, find }: { text: string; find: string }) {
  if (!find) return <>{text}</>; const out = [], low = text.toLowerCase(), f = find.toLowerCase(); let i = 0;
  for (let j = low.indexOf(f); j >= 0; j = low.indexOf(f, i)) { out.push(text.slice(i, j), <mark key={j} className="rounded-[2px] bg-warn/30 text-ink">{text.slice(j, j + f.length)}</mark>); i = j + f.length; }
  return <>{out}{text.slice(i)}</>;
}
const value = (s: string) => { const n = s.replace(/[, %]/g, ""); return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : null; };

export function Evidence({ a }: { a: Artefact }) {
  const [find, setFind] = useState(""), [wrap, setWrap] = useState(true), [sort, setSort] = useState<{ c: number; up: boolean } | null>(null), [marked, setMarked] = useState<ReadonlySet<number>>(new Set());
  const lines = useMemo(() => (a.content ?? "").split("\n"), [a.content]), table = a.kind === "table", f = find.trim();
  const rows = useMemo(() => { const l = (a.rows ?? []).map((cells, i) => ({ cells, i })).filter((r) => !f || r.cells.some((c) => c.toLowerCase().includes(f.toLowerCase()))); if (sort) l.sort((x, y) => { const p = x.cells[sort.c] ?? "", q = y.cells[sort.c] ?? "", n = value(p), m = value(q); return (n !== null && m !== null ? n - m : p.localeCompare(q, "en", { numeric: true })) * (sort.up ? 1 : -1); }); return l; }, [a.rows, f, sort]);
  const hits = table ? rows.length : lines.filter((l) => f && l.toLowerCase().includes(f.toLowerCase())).length;
  const mark = (i: number) => setMarked((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line py-2">
        <label className="relative min-w-40 flex-1"><span className="sr-only">Find in {a.title}</span><Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" /><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder={table ? "Filter rows" : "Find in this file"} className="h-8 pl-8" /></label>
        <span role="status" className="text-cap text-ink-3">{f ? (table ? `${hits} of ${plural(a.rows!.length, "row")}` : `${plural(hits, "line")} match`) : table ? plural(a.rows!.length, "row") : plural(lines.length, "line")}</span>
        {!table && <><IconButton small icon={WrapText} label={wrap ? "Don’t wrap long lines" : "Wrap long lines"} aria-pressed={wrap} onClick={() => setWrap(!wrap)} className={wrap ? "text-ink" : ""} /><CopyButton text={a.content ?? ""} /></>}
        {marked.size > 0 && <button type="button" onClick={() => setMarked(new Set())} className="min-h-6 text-cap text-ink-3 underline underline-offset-2 hover:text-ink">Clear {plural(marked.size, "mark")}</button>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto max-xl:max-h-[60dvh]" tabIndex={0} role="region" aria-label={a.title}>
        {table ? <table className="data w-full border-separate border-spacing-0 text-left"><thead><tr>{a.columns!.map((c, i) => <th key={i} scope="col" aria-sort={sort?.c === i ? (sort.up ? "ascending" : "descending") : undefined} className="sticky top-0 z-[1] border-b border-line-strong bg-canvas p-0 font-medium"><button type="button" onClick={() => setSort(sort?.c !== i ? { c: i, up: true } : sort.up ? { c: i, up: false } : null)} className="flex min-h-8 items-center gap-1 whitespace-nowrap px-2.5 text-ink-3 hover:text-ink focus-visible:-outline-offset-2">{c}{sort?.c === i && (sort.up ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)}</button></th>)}</tr></thead>
          <tbody>{rows.map(({ cells, i }) => <tr key={i} onClick={() => { if (!getSelection()?.toString()) mark(i); }} className={cx("cursor-pointer align-top", marked.has(i) ? "bg-warn/15" : "hover:bg-hover/50")}>{cells.map((c, k) => <td key={k} className="max-w-[46ch] border-b border-line px-2.5 py-1.5 [overflow-wrap:break-word]">{k === 0 ? <button type="button" aria-pressed={marked.has(i)} aria-label={`Mark row ${c}`} onClick={(e) => { e.stopPropagation(); mark(i); }} className="min-w-6 text-left"><Hit text={c} find={f} /></button> : <Hit text={c} find={f} />}</td>)}</tr>)}</tbody></table>
          : <ol className={cx("data py-2", !wrap && "w-max min-w-full")}>{lines.map((l, i) => { const hit = f && l.toLowerCase().includes(f.toLowerCase()); return <li key={i} className={cx("grid grid-cols-[44px_minmax(0,1fr)]", marked.has(i) ? "bg-warn/15" : hit && "bg-hover")}><button type="button" aria-pressed={marked.has(i)} aria-label={`Mark line ${i + 1}`} onClick={() => mark(i)} className="select-none pr-3 text-right text-ink-3 hover:text-ink">{i + 1}</button><span className={wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre pr-4"}><Hit text={l || " "} find={f} /></span></li>; })}</ol>}
        {f && !hits && <p className="p-4 text-label text-ink-3">Nothing here contains “{f}”.</p>}
      </div>
    </div>
  );
}
