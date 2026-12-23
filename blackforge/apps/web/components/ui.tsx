"use client";
import { AlertTriangle, Check, ChevronDown, Copy, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Dialog as D, DropdownMenu as M, Switch as S, Tabs as T, Tooltip as P } from "radix-ui";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { ApiError } from "@/lib/api";
import { cx, words } from "@/lib/format";
import { Mark } from "./logo";

type Kind = "primary" | "secondary" | "quiet" | "danger";
const kinds: Record<Kind, string> = {
  primary: "bg-cyan text-on-accent font-semibold hover:brightness-110",
  secondary: "border border-line-strong text-ink hover:bg-hover",
  quiet: "text-ink-2 hover:bg-hover hover:text-ink",
  danger: "border border-crit/60 text-crit hover:bg-crit/10",
};
const base = "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-label font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11";
export function Button({ kind = "secondary", icon: I, busy, small, children, className, ...p }: ComponentProps<"button"> & { kind?: Kind; icon?: LucideIcon; busy?: boolean; small?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={cx(base, small ? "h-8 px-2.5" : "h-9 px-3.5", kinds[kind], className)}>{busy ? <Mark size={16} state="working" /> : I && <I size={16} aria-hidden />}{children}</button>;
}
export function LinkButton({ kind = "secondary", icon: I, small, className, children, ...p }: ComponentProps<typeof Link> & { kind?: Kind; icon?: LucideIcon; small?: boolean }) {
  return <Link {...p} className={cx(base, small ? "h-8 px-2.5" : "h-9 px-3.5", kinds[kind], className as string)}>{I && <I size={16} aria-hidden />}{children}</Link>;
}
export function IconButton({ icon: I, label, small, className, ...p }: ComponentProps<"button"> & { icon: LucideIcon; label: string; small?: boolean }) {
  return <Tip label={label}><button type="button" aria-label={label} {...p} className={cx("inline-grid shrink-0 place-items-center rounded-md text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-40 pointer-coarse:size-11", small ? "size-7" : "size-9", className)}><I size={small ? 15 : 18} aria-hidden /></button></Tip>;
}
export function Tip({ label, children }: { label: string; children: ReactNode }) {
  return <P.Root><P.Trigger asChild>{children}</P.Trigger><P.Portal><P.Content sideOffset={6} collisionPadding={8} className="bf-fade z-[80] max-w-64 rounded-sm border border-line-strong bg-raised px-2 py-1 text-cap text-ink">{label}</P.Content></P.Portal></P.Root>;
}

/* --- Status: a coloured bar plus a word, never colour alone --- */
export type Tone = "good" | "warn" | "crit" | "cyan" | "violet" | "none";
const bar: Record<Tone, string> = { good: "bg-good", warn: "bg-warn", crit: "bg-crit", cyan: "bg-cyan", violet: "bg-violet", none: "bg-ink-3" };
const TONES: Record<string, Tone> = {
  critical: "crit", high: "warn", medium: "violet", low: "cyan", info: "none",
  open: "crit", new: "crit", failed: "crit", failing: "crit", in_progress: "warn", investigating: "warn", queued: "none", running: "cyan", doing: "cyan", review: "violet", contained: "violet", reporting: "violet", planning: "none",
  active: "good", complete: "good", done: "good", remediated: "good", resolved: "good", closed: "none", passed: "good", healthy: "good", configured: "good", accepted: "violet", triaged: "cyan", escalated: "warn", dismissed: "none", reviewed: "good", in_review: "cyan", registered: "none", disposed: "none",
  on_hold: "warn", studying: "cyan", booked: "violet", not_resolved: "crit", partially_resolved: "warn", to_review: "warn", reviewing: "cyan", actioned: "good", treated: "good",
};
export const toneOf = (v?: string | null): Tone => TONES[v ?? ""] ?? "none";
export function Status({ value, tone, live, children }: { value?: string | null; tone?: Tone; live?: boolean; children?: ReactNode }) {
  return <span className="inline-flex items-center gap-2 whitespace-nowrap text-label text-ink-2"><span aria-hidden className={cx("h-3.5 w-[3px] rounded-full", bar[tone ?? toneOf(value)], (live || value === "running") && "bf-heat")} />{children ?? words(value)}</span>;
}
export function Demo() { return <span className="rounded-sm border border-line-strong px-1.5 text-[11px] leading-[17px] text-ink-3">Demo</span>; }
export function Tag({ children, onRemove }: { children: ReactNode; onRemove?: () => void }) {
  return <span className="inline-flex items-center gap-1 rounded-sm bg-raised px-1.5 py-0.5 text-cap text-ink-2">{children}{onRemove && <button type="button" aria-label={`Remove ${children}`} onClick={onRemove} className="text-ink-3 hover:text-ink"><X size={12} /></button>}</span>;
}

/* --- Layout --- */
export function Page({ title, sub, actions, back, children, wide }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { href: string; label: string }; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cx("bf-in mx-auto w-full px-4 pb-20 pt-5 sm:px-6 lg:px-8", wide ? "max-w-none" : "max-w-[1440px]")}>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-full">
          {back && <Link href={back.href} className="mb-1 inline-flex min-h-6 items-center text-label text-ink-3 hover:text-ink">← {back.label}</Link>}
          <h1 className="text-[24px] leading-[30px] tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-display">{title}</h1>
          {sub && <div className="mt-1 max-w-[72ch] text-ink-2">{sub}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2" data-chrome>{actions}</div>}
      </header>
      {children}
    </div>
  );
}
/** A region bounded by hairlines, not a floating card. */
export function Region({ title, note, actions, children, className, flush }: { title?: ReactNode; note?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx("min-w-0 border-t border-line", className)}>
      {(title || actions) && <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><div className="min-w-0"><h2 className="text-head">{title}</h2>{note && <p className="text-cap text-ink-3">{note}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-1.5" data-chrome>{actions}</div>}</div>}
      <div className={flush ? "" : "pb-5"}>{children}</div>
    </section>
  );
}
export function Strip({ items }: { items: { label: string; value: ReactNode; note?: ReactNode; href?: string; tone?: Tone }[] }) {
  return (
    <dl className="grid grid-cols-2 border-y border-line sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
      {items.map((i) => {
        const inner = <><dt className="text-label text-ink-3">{i.label}{i.href && <Link href={i.href} aria-label={`${i.label}: open`} className="absolute inset-0 hover:bg-hover/40" />}</dt><dd className="figure mt-1.5 flex items-center gap-2.5">{i.tone && <span aria-hidden className={cx("h-6 w-[3px] rounded-full", bar[i.tone])} />}{i.value}</dd>{i.note && <dd className="mt-1 text-cap text-ink-3">{i.note}</dd>}</>;
        return <div key={i.label} className="relative min-w-0 border-line py-4 pl-4 pr-3 [&:not(:nth-child(2n+1))]:border-l sm:[&:not(:first-child)]:border-l">{inner}</div>;
      })}
    </dl>
  );
}
export function Facts({ rows, className }: { rows: [string, ReactNode][]; className?: string }) {
  return <dl className={cx("grid gap-x-8", className ?? "sm:grid-cols-2")}>{rows.map(([k, v]) => <div key={k} className="flex min-w-0 justify-between gap-4 border-b border-line py-2"><dt className="shrink-0 text-label text-ink-3">{k}</dt><dd className="min-w-0 text-right text-label [overflow-wrap:anywhere]">{v ?? "–"}</dd></div>)}</dl>;
}
export function Notice({ tone = "cyan", title, children, action }: { tone?: Tone; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return <div role={tone === "crit" ? "alert" : undefined} className="my-3 flex flex-wrap items-center justify-between gap-3 rounded-md bg-raised px-4 py-3"><div className="flex min-w-0 flex-1 basis-60 gap-3"><span aria-hidden className={cx("w-[3px] shrink-0 self-stretch rounded-full", bar[tone])} /><div className="min-w-0 text-label text-ink-2">{title && <p className="font-medium text-ink">{title}</p>}{children}</div></div>{action}</div>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-start gap-3 py-10"><Mark size={28} className="text-line-strong" /><div><p className="text-head font-semibold">{title}</p>{children && <div className="mt-0.5 max-w-[56ch] text-ink-2">{children}</div>}</div>{action}</div>;
}
export function Skeleton({ rows = 5 }: { rows?: number }) { return <div role="status" aria-label="Loading" className="space-y-3 py-3">{Array.from({ length: rows }, (_, i) => <div key={i} className="bf-skeleton h-5" style={{ width: `${92 - ((i * 17) % 45)}%` }} />)}</div>; }
export function Problem({ error, retry }: { error: ApiError | Error; retry?: () => void }) { return <Notice tone="crit" title={(error as ApiError).status === 404 ? "This record can’t be found" : "This didn’t load"} action={retry && <Button small onClick={retry}>Try again</Button>}>{error.message}</Notice>; }
/** Loading, failure and success for one query. */
export function Load<X>({ q, children, rows }: { q: { data?: X; error: Error | null; refetch: () => unknown }; children: (d: X) => ReactNode; rows?: number }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  return q.error ? <Problem error={q.error} retry={() => void q.refetch()} /> : <Skeleton rows={rows} />;
}

/* --- Table: scrolls inside itself; on phones the first column carries the row --- */
export interface Col<R> { key: string; label: string; render?: (r: R) => ReactNode; className?: string; hide?: "sm" | "md" | "lg"; num?: boolean }
const hidden = { sm: "max-sm:hidden", md: "max-md:hidden", lg: "max-lg:hidden" };
export function Table<R extends Record<string, any>>({ rows, cols, href, onRow, empty, label, rowKey = "id" }: { rows: R[]; cols: Col<R>[]; href?: (r: R) => string; onRow?: (r: R) => void; empty?: ReactNode; label: string; rowKey?: string }) {
  if (!rows.length) return <>{empty ?? <p className="py-6 text-ink-3">Nothing here yet.</p>}</>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-collapse text-left">
        <thead><tr>{cols.map((c) => <th key={c.key} scope="col" className={cx("whitespace-nowrap border-b border-line py-2 pr-4 text-cap font-medium text-ink-3", c.num && "text-right", c.hide && hidden[c.hide])}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r[rowKey] ?? i} className={cx("border-b border-line", (href || onRow) && "relative hover:bg-hover/50")}>
            {cols.map((c, n) => <td key={c.key} className={cx("py-2.5 pr-4 align-middle", n === 0 && "min-w-40 font-medium [overflow-wrap:anywhere]", c.num && "text-right tabular-nums", c.hide && hidden[c.hide], c.className)}>
              {n === 0 && href ? <Link href={href(r)} className="after:absolute after:inset-0">{c.render ? c.render(r) : r[c.key]}</Link> : n === 0 && onRow ? <button type="button" onClick={() => onRow(r)} className="text-left after:absolute after:inset-0">{c.render ? c.render(r) : r[c.key]}</button> : c.render ? c.render(r) : (r[c.key] ?? "–")}
            </td>)}
          </tr>))}</tbody>
      </table>
    </div>
  );
}

/* --- Forms --- */
export const control = "w-full rounded-md border border-line-strong bg-canvas px-3 text-ink placeholder:text-ink-3 hover:border-ink-3 focus-visible:border-cyan focus-visible:outline-1 focus-visible:outline-offset-0 disabled:opacity-60 aria-invalid:border-crit";
export function Field({ label, help, error, required, children, className }: { label: string; help?: ReactNode; error?: string; required?: boolean; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean; required?: boolean }) => ReactNode; className?: string }) {
  const id = useId();
  return <div className={cx("min-w-0", className)}><label htmlFor={id} className="mb-1.5 block text-label font-medium">{label}{!required && <span className="font-normal text-ink-3"> (optional)</span>}</label>{children({ id, "aria-describedby": help || error ? `${id}h` : undefined, "aria-invalid": error ? true : undefined, required })}{(error || help) && <p id={`${id}h`} className={cx("mt-1 text-cap", error ? "text-crit" : "text-ink-3")}>{error ?? help}</p>}</div>;
}
export function Input({ className, ...p }: ComponentProps<"input">) { return <input {...p} className={cx(control, "h-9 pointer-coarse:h-11", className)} />; }
export function Textarea({ className, ...p }: ComponentProps<"textarea">) { return <textarea rows={4} {...p} className={cx(control, "py-2 leading-[21px]", className)} />; }
export function Select({ className, options, blank, ...p }: ComponentProps<"select"> & { options: (string | { value: string; label: string })[]; blank?: string }) {
  return <span className={cx("relative block", className)}><select {...p} className={cx(control, "h-9 appearance-none pr-8 pointer-coarse:h-11")}>{blank !== undefined && <option value="">{blank}</option>}{options.map((o) => (typeof o === "string" ? <option key={o} value={o}>{words(o)}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}</select><ChevronDown size={15} aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3" /></span>;
}
export function Toggle({ checked, onChange, label, help, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; help?: string; disabled?: boolean }) {
  const id = useId();
  return <div className="flex min-h-9 items-center justify-between gap-4"><label htmlFor={id} className="text-label font-medium">{label}{help && <span className="block text-cap font-normal text-ink-3">{help}</span>}</label><S.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="relative h-6 w-10 shrink-0 rounded-full border border-line-strong bg-canvas transition-colors data-[state=checked]:border-cyan data-[state=checked]:bg-cyan disabled:opacity-50"><S.Thumb className="block size-4 translate-x-1 rounded-full bg-ink-2 transition-transform data-[state=checked]:translate-x-[19px] data-[state=checked]:bg-on-accent" /></S.Root></div>;
}

/* --- Overlays --- */
export function Dialog({ open, onClose, title, description, children, footer, wide }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  // Dialogs open from state, not a Radix trigger, so remember what had focus and give it back.
  const from = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const el = document.activeElement as HTMLElement | null, menu = el?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
    from.current = menu ? document.getElementById(menu) : el; // a menu item is gone by the time the dialog closes
  }, [open]);
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}><D.Portal>
      <D.Overlay className="bf-fade fixed inset-0 z-50 bg-[var(--bf-scrim)]" />
      <D.Content onCloseAutoFocus={(e) => { e.preventDefault(); const el = from.current; if (el?.isConnected && el !== document.body) el.focus(); else document.getElementById("main")?.focus(); }} {...(description ? {} : { "aria-describedby": undefined })} className={cx("bf-in fixed z-50 flex max-h-[92dvh] flex-col border-line-strong bg-surface max-sm:inset-x-0 max-sm:bottom-0 max-sm:rounded-t-lg max-sm:border-t sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:w-[calc(100%-32px)] sm:rounded-lg sm:border", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4"><div><D.Title className="text-title">{title}</D.Title>{description && <D.Description className="mt-1 text-label text-ink-2">{description}</D.Description>}</div><D.Close asChild><button type="button" aria-label="Close" className="-m-1.5 grid size-9 place-items-center rounded-md text-ink-2 hover:bg-hover pointer-coarse:size-11"><X size={18} /></button></D.Close></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3 max-sm:pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</div>}
      </D.Content></D.Portal></D.Root>
  );
}
export function Confirm({ open, onClose, title, children, action, onConfirm, busy, error, match }: { open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => void; busy?: boolean; error?: Error | null; match?: string }) {
  const [typed, setTyped] = useState("");
  return <Dialog open={open} onClose={onClose} title={title} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="danger" busy={busy} disabled={!!match && typed.trim().toLowerCase() !== match.toLowerCase()} onClick={onConfirm}>{action}</Button></>}><div className="space-y-4 text-ink-2">{children}{match && <Field label={`Type ${match} to confirm`} required>{(p) => <Input {...p} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />}</Field>}{error && <Notice tone="crit">{error.message}</Notice>}</div></Dialog>;
}
export function Menu({ trigger, items }: { trigger: ReactNode; items: ({ label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean } | null | false)[] }) {
  return <M.Root><M.Trigger asChild>{trigger}</M.Trigger><M.Portal><M.Content align="end" sideOffset={6} collisionPadding={8} className="bf-fade z-[60] min-w-48 rounded-md border border-line-strong bg-raised p-1">{items.map((i) => i && <M.Item key={i.label} disabled={i.disabled} onSelect={i.onSelect} className={cx("flex min-h-8 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-label outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-hover pointer-coarse:min-h-11", i.danger && "text-crit")}>{i.icon && <i.icon size={15} aria-hidden />}{i.label}</M.Item>)}</M.Content></M.Portal></M.Root>;
}
export function Tabs({ value, onChange, tabs, children }: { value: string; onChange: (v: string) => void; tabs: { id: string; label: string; count?: number }[]; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  // On a narrow screen the chosen tab can sit past the edge.
  useEffect(() => { const el = bar.current, on = el?.querySelector<HTMLElement>('[data-state="active"]'); if (el && on && (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth)) el.scrollTo({ left: on.offsetLeft - 24 }); }, [value]);
  return <T.Root value={value} onValueChange={onChange}><T.List ref={bar} className="relative mb-4 flex gap-5 overflow-x-auto border-b border-line [scrollbar-width:none]">{tabs.map((t) => <T.Trigger key={t.id} value={t.id} className="relative -mb-px min-h-10 shrink-0 whitespace-nowrap border-b-2 border-transparent text-label font-medium text-ink-3 hover:text-ink focus-visible:-outline-offset-2 data-[state=active]:border-cyan data-[state=active]:text-ink pointer-coarse:min-h-11">{t.label}{!!t.count && <span className="ml-1.5 text-ink-3 tabular-nums">{t.count}</span>}</T.Trigger>)}</T.List>{children}</T.Root>;
}
export function Tab({ id, children }: { id: string; children: ReactNode }) { return <T.Content value={id} className="outline-none focus-visible:outline-2">{children}</T.Content>; }

/* --- Toasts --- */
interface Note { id: number; text: string; tone: Tone }
const Ctx = createContext<(text: string, tone?: Tone) => void>(() => {});
export const useToast = () => useContext(Ctx);
export function Providers({ children }: { children: ReactNode }) {
  const [list, set] = useState<Note[]>([]);
  const push = useCallback((text: string, tone: Tone = "good") => { const id = Date.now() + Math.random(); set((l) => [...l.slice(-3), { id, text, tone }]); setTimeout(() => set((l) => l.filter((n) => n.id !== id)), 5200); }, []);
  return <Ctx.Provider value={push}><P.Provider delayDuration={350}>{children}</P.Provider><div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-20 z-[90] flex flex-col items-end gap-2 sm:bottom-5 sm:left-auto sm:right-5">{list.map((n) => <div key={n.id} className="bf-in pointer-events-auto flex max-w-sm items-center gap-3 rounded-md border border-line-strong bg-raised px-4 py-2.5 text-label"><span aria-hidden className={cx("h-4 w-[3px] rounded-full", bar[n.tone])} />{n.tone === "crit" && <AlertTriangle size={15} aria-label="Problem" />}{n.text}</div>)}</div></Ctx.Provider>;
}
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, set] = useState(false); useEffect(() => { if (done) { const t = setTimeout(() => set(false), 1600); return () => clearTimeout(t); } }, [done]);
  return <Button small kind="quiet" icon={done ? Check : Copy} onClick={() => void navigator.clipboard.writeText(text).then(() => set(true))}>{done ? "Copied" : label}</Button>;
}
export function Bar({ value, max = 100, label, tone = "cyan" }: { value: number; max?: number; label: string; tone?: Tone }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max} className="h-1.5 overflow-hidden rounded-full bg-hover"><div className={cx("h-full rounded-full transition-[width] duration-500", bar[tone])} style={{ width: `${pct}%` }} /></div>;
}
