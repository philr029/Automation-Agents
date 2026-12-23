"use client";
import type { Block, Cell, Tone as TT } from "@blackforge/toolkit/types";
import { Download } from "lucide-react";
import { useState } from "react";
import { saveAs } from "@/lib/api";
import { cx, num } from "@/lib/format";
import { Bars, TimeChart } from "../charts";
import { Markdown } from "../markdown";
import { Bar, Button, CopyButton, Notice, Region, Status, type Tone } from "../ui";

const tone: Record<TT, Tone> = { info: "cyan", success: "good", warning: "warn", critical: "crit" };
const say: Record<TT, string> = { info: "Note", success: "Good", warning: "Review", critical: "Problem" };
const show = (c: Cell) => (c === null ? "–" : c === true ? "Yes" : c === false ? "No" : typeof c === "number" ? num(c) : c);
/** Spreadsheets run cells that start with these characters, so they are written as text. */
export const csv = (rows: Cell[][]) => rows.map((r) => r.map((c) => { let s = c === null ? "" : String(c); if (typeof c === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
export function asText(b: Block): string {
  switch (b.kind) {
    case "text": return b.value; case "markdown": return b.source;
    case "kv": return b.rows.map((r) => `${r.key}: ${show(r.value)}${r.note ? ` (${r.note})` : ""}`).join("\n");
    case "table": return [b.columns, ...b.rows].map((r) => r.map((c) => show(c)).join("\t")).join("\n");
    case "notice": return `${b.title}${b.body ? `\n${b.body}` : ""}`;
    case "checks": return b.items.map((i) => `[${say[i.tone]}] ${i.title}\n${i.detail}${i.fix ? `\nFix: ${i.fix}` : ""}`).join("\n\n");
    case "swatch": return b.hex; case "diff": return b.rows.map((r) => `${r.op === "add" ? "+" : r.op === "remove" ? "-" : " "} ${r.text}`).join("\n");
    case "bars": return b.data.map((d) => `${d.name}\t${d.value}`).join("\n"); case "series": return b.data.map((d) => `${d.x}\t${d.y}`).join("\n");
    case "timeline": return b.events.map((e) => [e.time, e.source, e.title, e.detail].filter(Boolean).join("\t")).join("\n");
    case "graph": return b.edges.map((e) => `${e.from} -> ${e.to}${e.label ? ` (${e.label})` : ""}`).join("\n");
    case "meter": return `${b.label}: ${b.value} of ${b.max}. ${b.caption}`;
  }
}
const Save = ({ onClick, label = "Save" }: { onClick: () => void; label?: string }) => <Button small kind="quiet" icon={Download} onClick={onClick}>{label}</Button>;
export function Blocks({ blocks, slug }: { blocks: Block[]; slug: string }) { return <div>{blocks.map((b, i) => <One key={i} b={b} slug={slug} />)}</div>; }
function One({ b, slug }: { b: Block; slug: string }) {
  const [all, setAll] = useState(false);
  if (b.kind === "notice") return <Notice tone={tone[b.tone]} title={b.title}>{b.body}</Notice>;
  const copy = <CopyButton text={asText(b)} label={`Copy`} />;
  if (b.kind === "text") return <Region title={b.label} actions={<>{copy}<Save onClick={() => saveAs(b.value, b.filename ?? `${slug}.txt`)} /></>}><pre tabIndex={0} aria-label={b.label} className={cx("max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md border border-line bg-surface p-3 [overflow-wrap:anywhere]", b.mono === false ? "font-sans text-body" : "data")}>{b.value || "(empty)"}</pre></Region>;
  if (b.kind === "kv") return <Region title={b.label} actions={copy}><dl>{b.rows.map((r, i) => <div key={i} className="grid gap-x-6 border-b border-line py-2 sm:grid-cols-[minmax(140px,220px)_1fr]"><dt className="text-label text-ink-3">{r.key}</dt><dd className="data [overflow-wrap:anywhere]">{show(r.value)}{r.note && <span className="block font-sans text-cap text-ink-3">{r.note}</span>}</dd></div>)}</dl></Region>;
  if (b.kind === "table") { const rows = all ? b.rows : b.rows.slice(0, 200); return <Region title={b.label} note={`${num(b.rows.length)} rows`} actions={<>{copy}<Save label="Save CSV" onClick={() => saveAs(csv([b.columns, ...b.rows]), b.filename ?? `${slug}.csv`, "text/csv;charset=utf-8")} /></>}><div className="max-h-[70vh] overflow-auto" tabIndex={0} role="region" aria-label={b.label}><table className="w-full text-left"><thead className="sticky top-0 bg-canvas"><tr>{b.columns.map((c, i) => <th key={i} scope="col" className={cx("whitespace-nowrap border-b border-line py-2 pr-4 text-cap font-medium text-ink-3", b.numeric?.includes(i) && "text-right")}>{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-b border-line align-top">{r.map((c, j) => <td key={j} className={cx("data min-w-24 max-w-[60ch] py-2 pr-4 [overflow-wrap:anywhere]", b.numeric?.includes(j) && "text-right")}>{show(c)}</td>)}</tr>)}</tbody></table></div>{b.rows.length > rows.length && <Button small className="mt-3" onClick={() => setAll(true)}>Show all {num(b.rows.length)} rows</Button>}</Region>; }
  if (b.kind === "checks") return <Region title={b.label} actions={copy}><ul>{b.items.map((c, i) => <li key={i} className="grid gap-x-6 gap-y-1 border-b border-line py-3 sm:grid-cols-[96px_1fr]"><Status tone={tone[c.tone]}>{say[c.tone]}</Status><div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-medium">{c.title}</p><p className="text-label text-ink-2">{c.detail}</p>{c.fix && <p className="mt-1 text-label"><span className="text-ink-3">Fix: </span>{c.fix}</p>}</div></li>)}</ul></Region>;
  if (b.kind === "swatch") return <Region title={b.label} actions={copy}><div className="flex items-center gap-4"><span className="size-16 rounded-md border border-line-strong" style={{ background: /^#[0-9a-f]{3,8}$/i.test(b.hex) ? b.hex : undefined }} /><code className="data">{b.hex}</code></div></Region>;
  if (b.kind === "diff") return <Region title={b.label} actions={copy}><div className="max-h-[70vh] overflow-auto rounded-md border border-line bg-surface" tabIndex={0} role="region" aria-label={b.label}><table className="data w-full"><tbody>{b.rows.map((r, i) => <tr key={i} className={r.op === "add" ? "bg-good/12" : r.op === "remove" ? "bg-crit/12" : ""}><td className="w-10 select-none px-2 text-right text-ink-3">{r.left ?? ""}</td><td className="w-10 select-none px-2 text-right text-ink-3">{r.right ?? ""}</td><td className="w-5 select-none text-center"><span aria-hidden>{r.op === "add" ? "+" : r.op === "remove" ? "−" : ""}</span><span className="sr-only">{r.op === "add" ? "added" : r.op === "remove" ? "removed" : ""}</span></td><td className="whitespace-pre-wrap pr-3 [overflow-wrap:anywhere]">{r.text}</td></tr>)}</tbody></table></div></Region>;
  if (b.kind === "bars") return <Region title={b.label} actions={copy}><Bars data={b.data.slice(0, 30).map((d) => ({ ...d, label: d.name }))} unit={b.unit ? ` ${b.unit}` : ""} /></Region>;
  if (b.kind === "series") return <Region title={b.label} actions={copy}><TimeChart kind="line" title={b.label} data={b.data} x="x" series={[{ key: "y", label: b.unit ?? b.label, color: "var(--bf-chart-1)" }]} unit={b.unit ? ` ${b.unit}` : ""} /></Region>;
  if (b.kind === "timeline") return <Region title={b.label} note={`${num(b.events.length)} events`} actions={copy}><ol className="max-h-[70vh] overflow-auto">{b.events.slice(0, all ? undefined : 300).map((e, i) => <li key={i} className="grid gap-x-6 border-b border-line py-2.5 sm:grid-cols-[190px_1fr]"><time className="data text-ink-3">{e.time}</time><div className="min-w-0 [overflow-wrap:anywhere]"><p className="text-label font-medium">{e.title}{e.source && <span className="ml-2 font-normal text-ink-3">{e.source}</span>}</p>{e.detail && <p className="data text-ink-2">{e.detail}</p>}</div></li>)}</ol>{!all && b.events.length > 300 && <Button small className="mt-3" onClick={() => setAll(true)}>Show all events</Button>}</Region>;
  if (b.kind === "graph") { const name = new Map(b.nodes.map((n) => [n.id, n.label])); return <Region title={b.label} note={`${num(b.nodes.length)} entities, ${num(b.edges.length)} connections`} actions={copy}><ul className="max-h-[60vh] overflow-auto">{b.edges.map((e, i) => <li key={i} className="data flex flex-wrap gap-x-3 border-b border-line py-2 [overflow-wrap:anywhere]"><span>{name.get(e.from) ?? e.from}</span><span className="text-ink-3">{e.label ? `${e.label} →` : "→"}</span><span>{name.get(e.to) ?? e.to}</span></li>)}</ul></Region>; }
  if (b.kind === "meter") return <Region title={b.label} actions={copy}><div className="max-w-md"><Bar label={b.label} value={b.value} max={b.max} tone={tone[b.tone]} /><p className="mt-2 text-label text-ink-2">{b.caption}</p></div></Region>;
  return <Region title={b.label} actions={copy}><Markdown source={b.source} /></Region>;
}
