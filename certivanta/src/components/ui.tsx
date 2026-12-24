import { AlertTriangle, ArrowRight, Check, Circle, CircleDashed, Info, X } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { brand } from "@/lib/brand";
import { parseInline, parseMd } from "@/lib/md";
import { cap, type Module, type Tone } from "@/lib/modules";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export function Mark({ size = 28, mono }: { size?: number; mono?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M49.34 45.54A22 22 0 1 1 49.34 18.46" strokeWidth="9" stroke={mono ? "currentColor" : "light-dark(#2563EB,#DCE8FF)"} /><path d="M55.77 22.36A22 22 0 0 1 55.77 41.64" strokeWidth="9" stroke={mono ? "currentColor" : "#10B981"} /></svg>;
}
export const Logo = ({ href = "/" }: { href?: string }) => <Link href={href} className="inline-flex min-h-11 items-center gap-2 font-display text-[1.2rem] font-semibold tracking-tight text-ink no-underline"><Mark />{brand.name}</Link>;

type BtnKind = "primary" | "secondary" | "quiet" | "danger";
export const LinkButton = ({ kind = "primary", className, ...p }: ComponentProps<typeof Link> & { kind?: BtnKind }) => <Link className={cx("btn", `btn-${kind}`, className)} {...p} />;
export const Button = ({ kind = "primary", className, ...p }: ComponentProps<"button"> & { kind?: BtnKind }) => <button className={cx("btn", `btn-${kind}`, className)} {...p} />;
export const More = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="link inline-flex min-h-6 items-center gap-1.5 font-display font-medium">{children}<ArrowRight size={16} aria-hidden /></Link>;

/** Status is always a shape and a word. Colour only reinforces it. */
const tones: Record<Tone, { c: string; I: typeof Check }> = { good: { c: "bg-success-soft text-ink-success", I: Check }, warn: { c: "bg-warn-soft text-ink-warn", I: AlertTriangle }, bad: { c: "bg-danger-soft text-ink-danger", I: X }, info: { c: "bg-accent-soft text-link", I: Circle }, neutral: { c: "bg-sunken text-muted", I: CircleDashed } };
export function Status({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) { const { c, I } = tones[tone]; return <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.82rem] font-medium", c)}><I size={13} strokeWidth={2.6} aria-hidden />{children}</span>; }
export function ModuleStatus({ m, name, value }: { m: Module; name: string; value: unknown }) { const o = m.fields.find((f) => f.name === name)?.options?.find((x) => x.value === value); return value ? <Status tone={o?.tone ?? "neutral"}>{o?.label ?? cap(String(value))}</Status> : null; }
export function Note({ tone = "info", title, children, role }: { tone?: Tone; title?: ReactNode; children?: ReactNode; role?: string }) {
  const { c, I } = tones[tone]; const Icon = tone === "info" || tone === "neutral" ? Info : I;
  return <div role={role} className={cx("flex gap-3 rounded-panel p-4", c)}><Icon size={20} className="mt-0.5 flex-none" aria-hidden /><div className="min-w-0 text-ink">{title && <p className="font-display font-semibold">{title}</p>}{children && <div className={cx("text-[0.95rem]", !!title && "mt-1")}>{children}</div>}</div></div>;
}
export function Head({ title, intro, actions, crumbs }: { title: ReactNode; intro?: ReactNode; actions?: ReactNode; crumbs?: Crumb[] }) {
  return <header className="mb-6">{crumbs && <Crumbs items={crumbs} />}<div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4"><div className="min-w-0 max-w-3xl"><h1>{title}</h1>{intro && <div className="mt-2 text-muted">{intro}</div>}</div>{actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}</div></header>;
}
export type Crumb = { href?: string; label: string };
export const Crumbs = ({ items }: { items: Crumb[] }) => <nav aria-label="Breadcrumb" className="mb-3"><ol className="flex flex-wrap items-center gap-x-2 text-[0.88rem] text-muted">{items.map((c, i) => <li key={i} className="flex items-center gap-2">{i > 0 && <span aria-hidden>/</span>}{c.href ? <Link href={c.href} className="inline-flex min-h-6 items-center text-link hover:underline">{c.label}</Link> : <span aria-current="page">{c.label}</span>}</li>)}</ol></nav>;
export const Panel = ({ title, aside, children, className, id, pad = true }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string; pad?: boolean }) => <section id={id} className={cx("panel min-w-0", className)}>{title && <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3"><h2>{title}</h2>{aside}</div>}<div className={pad ? "p-5" : ""}>{children}</div></section>;
export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => <div className="flex flex-col items-start gap-3 rounded-panel border border-dashed border-line-strong p-7"><Mark size={30} /><p className="font-display text-lg font-semibold">{title}</p>{children && <div className="max-w-xl text-muted">{children}</div>}{action}</div>;
export const Figure = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: Tone }) => <div className="min-w-0"><p className="text-[0.86rem] text-muted">{label}</p><p className={cx("mt-0.5 font-display text-[1.75rem] font-semibold leading-tight tracking-tight tabular-nums", tone === "bad" && "text-ink-danger")}>{value}</p>{note && <p className="small mt-0.5">{note}</p>}</div>;
export const DemoTag = ({ children = "Fictional demonstration data" }: { children?: ReactNode }) => <span className="inline-flex items-center rounded border border-dashed border-line-strong px-2 py-0.5 text-[0.78rem] text-muted">{children}</span>;

export function Text({ s }: { s: string }) {
  return <>{parseInline(s).map((x, i) => x.href ? (x.href.startsWith("http") ? <a key={i} className="link" href={x.href} rel="noopener noreferrer" target="_blank">{x.t}<span className="sr-only"> (opens in a new tab)</span></a> : <Link key={i} className="link" href={x.href}>{x.t}</Link>) : x.b ? <strong key={i}>{x.t}</strong> : x.i ? <em key={i}>{x.t}</em> : x.code ? <code key={i}>{x.t}</code> : x.t)}</>;
}
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export function Md({ src, className, level = 2 }: { src: string; className?: string; level?: 2 | 3 }) {
  return <div className={cx("prose", className)}>{parseMd(src).map((b, i) => {
    if (b.type === "h") { const H = `h${Math.min(5, b.level + level - 2)}` as "h2"; return <H key={i} id={slugify(b.text)}><Text s={b.text} /></H>; }
    if ("items" in b) { const L = b.type; return <L key={i}>{b.items.map((x, j) => <li key={j}><Text s={x} /></li>)}</L>; }
    if (b.type === "table") return <div key={i} className="scroll-x panel" tabIndex={0} role="region" aria-label={`Table: ${b.head.join(", ")}`}><table className="grid-table"><thead><tr>{b.head.map((h, j) => <th key={j} scope="col"><Text s={h} /></th>)}</tr></thead><tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}><Text s={c} /></td>)}</tr>)}</tbody></table></div>;
    if (b.type === "quote") return <blockquote key={i}><Text s={b.text} /></blockquote>;
    return <p key={i}><Text s={b.text} /></p>;
  })}</div>;
}
export const Sources = ({ items }: { items: { title: string; publisher: string; url: string; version: string; accessed: string }[] }) => <ul className="divide-y">{items.map((s) => <li key={s.url + s.title} className="py-3"><a className="link" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}<span className="sr-only"> (opens in a new tab)</span></a><p className="small">{s.publisher}. Version: {s.version}. Consulted {s.accessed}.</p></li>)}</ul>;
/** Structured data. "<" is escaped so content can never close the script element. */
export const JsonLd = ({ data, nonce }: { data: object; nonce?: string }) => <script type="application/ld+json" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
