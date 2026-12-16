import Link from "next/link";
import type { ReactNode } from "react";
import { ENQUIRY_STATUSES, ORIGINAL_SOURCES, type EnquiryStatus, type OriginalSource } from "@/domain/types";

const TONES: Record<string, string> = {
  ok: "bg-emerald-50 text-emerald-800 ring-emerald-600/20", bad: "bg-red-50 text-red-800 ring-red-600/20", warn: "bg-amber-50 text-amber-900 ring-amber-600/30",
  info: "bg-sky-50 text-sky-800 ring-sky-600/20", muted: "bg-slate-100 text-slate-700 ring-slate-500/20",
};
export const Badge = ({ tone = "muted", children }: { tone?: string; children: ReactNode }) =>
  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONES[tone] ?? TONES.muted}`}>{children}</span>;

export const StatusBadge = ({ status }: { status: string }) => {
  const s = ENQUIRY_STATUSES[status as EnquiryStatus];
  return <Badge tone={s?.tone}>{s?.label ?? status}</Badge>;
};
export const HEALTH_TONE: Record<string, string> = { healthy: "ok", degraded: "warn", failed: "bad", unknown: "muted", disabled: "muted" };
export const sourceLabel = (s: string) => ORIGINAL_SOURCES[s as OriginalSource] ?? s;

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-semibold text-slate-900">{title}</h1>{description && <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p>}</div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export const Notice = ({ text, tone = "info" }: { text?: string; tone?: "info" | "bad" | "warn" }) => text ? (
  <div role="status" className={`mb-4 rounded-md border px-3 py-2 text-sm ${tone === "bad" ? "border-red-200 bg-red-50 text-red-900" : tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900"}`}>{text}</div>
) : null;

export function Stat({ label, value, href, tone, hint }: { label: string; value: ReactNode; href?: string; tone?: "bad" | "warn" | "ok"; hint?: string }) {
  const body = (
    <div className={`card h-full p-3 ${href ? "transition hover:border-brand-600" : ""}`}>
      <div className="text-xs font-medium text-slate-600">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : tone === "ok" ? "text-emerald-700" : "text-slate-900"}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

export const Card = ({ title, children, action, className = "" }: { title?: string; children: ReactNode; action?: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>
    {title && <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5"><h2 className="text-sm font-semibold text-slate-800">{title}</h2>{action}</div>}
    <div className="p-4">{children}</div>
  </section>
);

export const Table = ({ head, children, empty }: { head: string[]; children: ReactNode; empty?: boolean }) => (
  <div className="card overflow-x-auto">
    <table className="w-full border-collapse">
      <thead><tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
    {empty && <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing to show for the current filters.</p>}
  </div>
);

export const fmt = (d?: Date | string | null) => {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(x.getTime()) ? "—" : `${x.toISOString().slice(0, 10)} ${x.toISOString().slice(11, 16)}`;
};
export const ago = (d?: Date | null, now = Date.now()) => {
  if (!d) return "never";
  const m = Math.round((now - d.getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
export const duration = (min: number | null) => min == null ? "—" : min < 60 ? `${Math.round(min)} min` : min < 2880 ? `${(min / 60).toFixed(1)} h` : `${(min / 1440).toFixed(1)} days`;

export function Pager({ page, total, size, params }: { page: number; total: number; size: number; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const href = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) })}`;
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
      <span>{total} result{total === 1 ? "" : "s"}</span>
      {pages > 1 && <span className="flex items-center gap-2">{page > 1 && <Link className="btn btn-sm" href={href(page - 1)}>Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link className="btn btn-sm" href={href(page + 1)}>Next</Link>}</span>}
    </div>
  );
}

/** Horizontal bar list: one measure, one hue, values labelled directly. */
export function BarList({ rows }: { rows: { label: string; value: number | null; href?: string; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-sm">
          {r.href ? <Link href={r.href} className="link truncate">{r.label}</Link> : <span className="truncate text-slate-700">{r.label}</span>}
          <span className="h-2.5 rounded-sm bg-slate-100">{r.value != null && <span className="block h-2.5 rounded-sm bg-brand-600" style={{ width: `${(r.value / max) * 100}%` }} />}</span>
          <span className={`tabular-nums ${r.value == null ? "text-red-700" : "text-slate-900"}`}>{r.value ?? r.note ?? "unknown"}</span>
        </li>
      ))}
      {!rows.length && <li className="text-sm text-slate-500">No data in this period.</li>}
    </ul>
  );
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>
);

/** UTC calendar day n days before now, as YYYY-MM-DD (for date inputs). */
export const isoDay = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);

/** A date `days` ago. Kept here so server components stay free of direct clock calls. */
export const daysAgo = (days: number) => new Date(Date.now() - days * 86400_000);
