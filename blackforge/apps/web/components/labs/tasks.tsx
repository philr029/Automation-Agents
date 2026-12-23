"use client";
import { Lightbulb } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api, type ApiError } from "@/lib/api";
import { cx, plural } from "@/lib/format";
import { Markdown } from "../markdown";
import { Button, Input, Status, Textarea } from "../ui";

export interface Task { id: string; prompt: string; type: "single" | "multi" | "text" | "report"; options?: { id: string; text: string }[]; points: number; has_hint: boolean }
export type Answer = string | string[];
export interface Mark { points: number; max: number; correct: boolean; explanation: string; answer?: string[]; rubric?: { label: string; met: boolean; points: number }[] }
export const answered = (a?: Answer) => (Array.isArray(a) ? a.length > 0 : !!a?.trim());
export function Code({ children }: { children: string }) { return <>{children.split(/(`[^`]+`)/).map((p, i): ReactNode => (i % 2 ? <code key={i} className="rounded-sm bg-raised px-1 font-mono text-[0.9em]">{p.slice(1, -1)}</code> : p))}</>; }

export function TaskItem({ slug, n, t, value, onChange, mark, hint, onHint, locked }: { slug: string; n: number; t: Task; value?: Answer; onChange: (a: Answer) => void; mark?: Mark; hint?: string; onHint: (h: string) => void; locked: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), id = `task-${t.id}`, chosen = Array.isArray(value) ? value : value ? [value] : [], text = typeof value === "string" ? value : "", count = text.trim() ? text.trim().split(/\s+/).length : 0;
  const ask = async () => { setBusy(true); setError(""); try { onHint((await api<{ hint: string }>(`/learn/labs/${encodeURIComponent(slug)}/hints/${encodeURIComponent(t.id)}`)).hint); } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); } };
  const tone = mark ? (mark.correct ? "good" : mark.points ? "warn" : "crit") : "none";
  return (
    <li id={id} className="scroll-mt-20 border-b border-line py-6 first:pt-3">
      <div className="mb-1 flex items-baseline justify-between gap-4 text-label text-ink-3"><h3 className="font-normal">Task {n}</h3>{mark ? <Status tone={tone}>{mark.points} of {plural(mark.max, "point")}</Status> : <span>{plural(t.points, "point")}</span>}</div>
      <div id={`${id}-q`} className="text-[15px] font-medium leading-[23px]"><Markdown source={t.prompt} /></div>
      {t.options ? <><p className="mb-2 mt-1.5 text-cap text-ink-3">{t.type === "multi" ? "Select all that apply. Every choice must be right to score." : "Select one"}</p>
        <ul role={t.type === "multi" ? "group" : "radiogroup"} aria-labelledby={`${id}-q`} className="border-t border-line">{t.options.map((o) => { const on = chosen.includes(o.id), ok = mark?.answer?.includes(o.id); return (
          <li key={o.id} role="presentation" className="border-b border-line last:border-0"><label className={cx("relative flex min-h-11 items-start gap-3 px-3 py-2.5", !locked && "cursor-pointer hover:bg-hover/50", on && !mark && "bg-hover/60")}>
            {mark && (ok || on) && <span aria-hidden className={cx("absolute inset-y-1 left-0 w-[3px] rounded-full", ok ? "bg-good" : "bg-crit")} />}
            <input type={t.type === "multi" ? "checkbox" : "radio"} name={id} checked={on} disabled={locked} onChange={() => onChange(t.type === "multi" ? (on ? chosen.filter((x) => x !== o.id) : [...chosen, o.id]) : [o.id])} className="mt-[3px] size-4 shrink-0 accent-[var(--bf-cyan)]" />
            <span className="min-w-0 flex-1 leading-[21px]"><Code>{o.text}</Code></span>{mark && (ok || on) && <span className={cx("shrink-0 text-cap font-medium leading-[21px]", ok ? "text-good" : "text-crit")}>{ok ? (on ? "Correct" : t.type === "multi" ? "Missed" : "Correct answer") : "Not correct"}</span>}
          </label></li>); })}</ul></>
        : t.type === "text" ? <div className="mt-3"><Input aria-labelledby={`${id}-q`} value={text} readOnly={locked} onChange={(e) => onChange(e.target.value)} maxLength={500} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={locked ? "No answer given" : "Type your answer"} className="max-w-md font-mono" /><p className="mt-1 text-cap text-ink-3">Capitals and extra spaces don’t matter.</p>
          {mark && !mark.correct && mark.answer?.[0] && <p className="mt-2 text-label">Accepted answer: <span className="data [overflow-wrap:anywhere]">{mark.answer[0]}</span></p>}</div>
        : <div className="mt-3"><Textarea aria-labelledby={`${id}-q`} aria-describedby={`${id}-r`} rows={14} value={text} readOnly={locked} maxLength={20000} onChange={(e) => onChange(e.target.value)} placeholder={locked ? "No answer given" : "Write your answer"} className="leading-[23px]" /><p id={`${id}-r`} className="mt-1 flex flex-wrap justify-between gap-x-4 text-cap text-ink-3"><span>Scored by looking for key facts, not by judging your writing. Compare it with the model answer afterwards.</span><span className="tabular-nums">{plural(count, "word")}</span></p></div>}
      {mark?.rubric && <ul className="mt-4 border-t border-line">{mark.rubric.map((r) => <li key={r.label} className="flex items-center justify-between gap-4 border-b border-line py-2 text-label"><span>{r.label}</span><Status tone={r.met ? "good" : "warn"}>{r.met ? "Found" : "Not found"}</Status></li>)}</ul>}
      {mark?.explanation && <div className="mt-4 rounded-md bg-raised px-4 py-3"><p className="mb-1 text-label font-medium">{t.type === "report" ? "Model answer" : "Why"}</p><div className="text-ink-2"><Markdown source={mark.explanation} /></div></div>}
      {!mark && t.has_hint && <div className="mt-3">{hint ? <div className="bf-in flex gap-2.5 text-label text-ink-2"><Lightbulb size={16} aria-hidden className="mt-px shrink-0 text-ink-3" /><p><span className="font-medium text-ink">Hint.</span> <Code>{hint}</Code></p></div> : !locked && <Button small kind="quiet" icon={Lightbulb} busy={busy} onClick={() => void ask()} className="-ml-2.5">Show hint<span className="font-normal text-ink-3">no points lost</span></Button>}{error && <p role="alert" className="text-cap text-crit">{error}</p>}</div>}
    </li>
  );
}
