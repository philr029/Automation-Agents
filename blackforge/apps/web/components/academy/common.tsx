"use client";
import type { ReactNode } from "react";
import { useGet } from "@/lib/api";
import { num } from "@/lib/format";
import { Bar, Status } from "../ui";
import { Mark } from "../logo";

export type D = Record<string, any>;
export const usePaths = () => useGet<{ items: D[] }>("/learn/paths");
export const useSummary = () => useGet<D>("/learn/summary");
/** Everything that changes when a lesson, question or card is finished. */
export const PROGRESS = ["/learn/summary", "/learn/paths", "/learn/flashcards"];

/** Short lines may contain `code` or **bold**. Rendered as text nodes, never as HTML. */
export function Inline({ children }: { children: string }) {
  return <>{children.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p, i) => i % 2 === 0 ? p : p[0] === "`" ? <code key={i} className="rounded-sm bg-raised px-1 font-mono text-[0.9em]">{p.slice(1, -1)}</code> : <strong key={i}>{p.slice(2, -2)}</strong>)}</>;
}
/** The sentence in a disclaimer that says an exam has been retired, if there is one. */
export const retirement = (disclaimer?: string | null) => disclaimer?.match(/[^.]*\bretire[ds]?\b[^.]*\./i)?.[0].trim() ?? null;
export const Retired = () => <Status tone="warn">Exam retired</Status>;
export const pct = (p: D) => (p.lessons ? p.done / p.lessons : 0);
export function Progress({ p, className }: { p: D; className?: string }) {
  return <div className={className}><p className="mb-1.5 flex justify-between gap-2 text-cap text-ink-3"><span>{p.done === p.lessons ? "Complete" : p.done || p.last_at ? "In progress" : "Not started"}</span><span className="tabular-nums">{p.done} of {p.lessons}</span></p><Bar label={`${p.title}: lessons complete`} value={p.done} max={p.lessons} tone={p.done === p.lessons ? "good" : "cyan"} /></div>;
}
/** Shown after something real was awarded. One strike of the anvil, then still. */
export function Reward({ xp, achievements, title, children }: { xp: number; achievements?: D[]; title: ReactNode; children?: ReactNode }) {
  const s = useSummary();
  return (
    <div role="status" className="rounded-md bg-raised px-5 py-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Mark size={40} state="strike" className="text-ink" />
        <div className="min-w-0 flex-1 basis-48"><p className="text-title">{title}</p><p className="text-label text-ink-2">{xp ? <><span className="bf-strike inline-block font-semibold text-ink tabular-nums">+{num(xp)} XP</span>{s.data && ` · ${num(s.data.xp)} in total`}</> : "You had already earned the XP for this."}</p></div>
        {s.data && <div className="w-full sm:w-56"><p className="mb-1.5 flex justify-between text-cap text-ink-3"><span>Level {s.data.level}</span><span className="tabular-nums">{num(s.data.into)} of {num(s.data.needed)} XP</span></p><Bar label={`Progress to level ${s.data.level + 1}`} value={s.data.into} max={s.data.needed} /></div>}
      </div>
      {!!achievements?.length && <ul className="mt-4 space-y-1 border-t border-line pt-3">{achievements.map((a) => <li key={a.key} className="bf-in text-label"><span className="font-semibold">Badge earned: {a.name}.</span> <span className="text-ink-2">{a.description}</span></li>)}</ul>}
      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
