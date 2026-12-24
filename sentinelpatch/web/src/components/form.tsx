"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { FormState } from "@/lib/action";
import { cx } from "./ui";
export function ActionForm({ action, submit, children, className, danger, confirm, secondary, inline, hidden, done }: { action: (s: FormState, f: FormData) => Promise<FormState>; submit: string; children?: ReactNode; className?: string; danger?: boolean; confirm?: string; secondary?: boolean; inline?: boolean; hidden?: Record<string, string>; done?: (s: NonNullable<FormState>) => ReactNode }) {
  const [state, run, busy] = useActionState(action, null), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (state?.error) box.current?.focus(); }, [state]);
  return <form action={run} onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }} className={cx(inline ? "flex flex-wrap items-end gap-3" : "grid gap-4", className)}>
    {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}{children}
    <div className={inline ? "" : "flex flex-wrap items-center gap-3"}><button className={cx("btn", danger ? "btn-danger" : secondary ? "btn-secondary" : "btn-primary")} disabled={busy}>{busy ? "Working…" : submit}</button></div>
    <div ref={box} tabIndex={-1} className={cx("outline-none", inline && "basis-full", !state?.error && !state?.ok && "hidden")} role={state?.error ? "alert" : "status"}>{state?.error && <p className="rounded-lg bg-critical-soft px-3 py-2 text-sm font-medium text-critical">{state.error}</p>}{state?.ok && <p className="rounded-lg bg-good-soft px-3 py-2 text-sm font-medium text-good">{state.ok}</p>}</div>
    {state?.ok && done?.(state)}
  </form>;
}
export function Copy({ text, label = "Copy" }: { text: string; label?: string }) { const ref = useRef<HTMLButtonElement>(null); return <button ref={ref} type="button" className="btn btn-secondary" onClick={() => navigator.clipboard.writeText(text).then(() => { ref.current!.textContent = "Copied"; setTimeout(() => { if (ref.current) ref.current.textContent = label; }, 1600); })}>{label}</button>; }
