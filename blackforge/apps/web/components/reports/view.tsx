"use client";
import { cx, num } from "@/lib/format";
import { Status } from "../ui";
import { label, type Block, type Report } from "./data";

const slug = (i: number) => `report-section-${i + 1}`, code = (v: unknown) => typeof v === "string" && /^[0-9a-f]{40,}$|^CVSS:/i.test(v);
const TONE: Record<string, string> = { critical: "var(--bf-chart-5)", high: "var(--bf-chart-4)", medium: "var(--bf-chart-2)", low: "var(--bf-chart-1)", info: "var(--bf-text-3)" };
/** Record text is shown as plain text, exactly as the generated files print it. */
const Plain = ({ children }: { children: string }) => <p className="max-w-[78ch] whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</p>;
const Rows = ({ rows }: { rows: [string, unknown][] }) => <dl className="border-t border-line">{rows.map(([k, v]) => <div key={k} className="grid gap-x-6 border-b border-line py-2 sm:grid-cols-[190px_minmax(0,1fr)] print:grid-cols-[150px_minmax(0,1fr)]"><dt className="text-label text-ink-3">{k}</dt><dd className={cx("min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]", code(v) && "data")}>{label(v)}</dd></div>)}</dl>;

function Part({ b }: { b: Block }) {
  if (b.type === "text") return <Plain>{b.body}</Plain>;
  if (b.type === "facts") return <Rows rows={b.rows} />;
  if (b.type === "bars") { const top = Math.max(1, ...b.data.map(([, v]) => v)); return <figure className="break-inside-avoid"><figcaption className="mb-2 text-head font-semibold">{b.title}</figcaption><ul className="max-w-xl space-y-1.5">{b.data.map(([k, v]) => <li key={k} className="grid grid-cols-[minmax(0,130px)_minmax(0,1fr)_auto] items-center gap-3 text-label"><span className="truncate text-ink-2">{k}</span><span className="h-2.5"><span className="block h-full rounded-[3px] [print-color-adjust:exact]" style={{ width: `${(v / top) * 100}%`, background: TONE[k.toLowerCase()] ?? "var(--bf-chart-1)" }} /></span><span className="tabular-nums">{num(v)}{b.unit}</span></li>)}</ul></figure>; }
  if (b.type === "item") return <article className="border-t border-line pt-4"><h3 className="text-[16px] leading-[22px] [overflow-wrap:anywhere]">{b.title}</h3>{b.severity && <p className="mt-1"><Status value={b.severity}>{b.severity === "info" ? "Informational" : `${b.severity[0].toUpperCase()}${b.severity.slice(1)} severity`}</Status></p>}{b.facts.length > 0 && <div className="mt-3"><Rows rows={b.facts} /></div>}{b.sections.map(([t, body], i) => <div key={i} className="mt-3"><h4 className="mb-0.5 text-label font-semibold text-ink-3">{t}</h4><Plain>{body}</Plain></div>)}</article>;
  return <div><h3 className="mb-1 text-head font-semibold">{b.title}</h3>{b.rows.length ? <div className="overflow-x-auto print:overflow-visible" tabIndex={0} role="region" aria-label={b.title}><table className="w-full min-w-[560px] border-collapse text-left text-label print:min-w-0">{b.widths && <colgroup>{b.widths.map((w, i) => <col key={i} style={{ width: `${w * 100}%` }} />)}</colgroup>}<thead><tr>{b.columns.map((c, i) => <th key={i} scope="col" className="border-b border-line-strong py-2 pr-4 text-cap font-medium text-ink-3">{c}</th>)}</tr></thead><tbody>{b.rows.map((r, i) => <tr key={i} className="break-inside-avoid border-b border-line align-top">{r.map((v, n) => <td key={n} className={cx("whitespace-pre-wrap py-2 pr-4 [overflow-wrap:anywhere]", code(v) && "data")}>{typeof v === "number" && b.columns[n] === "CVSS" ? v.toFixed(1) : label(v)}</td>)}</tr>)}</tbody></table></div> : <p className="text-ink-3">Nothing recorded.</p>}</div>;
}
export function ReportView({ r, title, contents }: { r: Report; title?: string; contents?: boolean }) {
  return (
    <article className="min-w-0">
      <header className="border-b border-line-strong pb-6"><p className="text-label text-ink-3">{r.kind}</p><h2 className="mt-1 text-[24px] leading-[30px] [overflow-wrap:anywhere] sm:text-display">{title || r.title}</h2>{r.subtitle && <p className="mt-1 text-[16px] leading-6 text-ink-2 [overflow-wrap:anywhere]">{r.subtitle}</p>}
        <p className="mt-4 text-label text-ink-2">Prepared for {r.organisation} by {r.author}. {label(r.generated_at)}</p>{r.contains_demo && <p className="mt-3 font-semibold text-crit">Contains demonstration data. It does not describe real systems, people or events.</p>}</header>
      {contents && r.sections.length > 2 && <nav aria-label="Contents" className="border-b border-line py-4 print:hidden"><ul className="flex flex-wrap gap-x-5 gap-y-1">{r.sections.map((s, i) => <li key={i}><a href={`#${slug(i)}`} className="inline-flex min-h-6 items-center text-label text-cyan underline underline-offset-2">{s.title}</a></li>)}</ul></nav>}
      <section className="py-6"><h2 className="mb-2 text-title">Executive summary</h2><Plain>{r.summary}</Plain>{r.notice && <p className="mt-3 max-w-[78ch] text-label text-ink-3">{r.notice}</p>}</section>
      {r.sections.map((s, i) => <section key={i} id={slug(i)} className="scroll-mt-20 border-t border-line py-6"><h2 className="mb-3 break-after-avoid text-title">{s.title}</h2><div className="space-y-6">{s.blocks.length ? s.blocks.map((b, n) => <Part key={n} b={b} />) : <p className="text-ink-3">Nothing recorded.</p>}</div></section>)}
    </article>
  );
}
