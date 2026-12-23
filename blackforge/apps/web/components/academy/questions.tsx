"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSend } from "@/lib/api";
import { cx } from "@/lib/format";
import { Markdown } from "../markdown";
import { Button, Notice } from "../ui";
import { Inline, type D } from "./common";

interface Result { chosen: string[]; correct: boolean; answer: string[]; explanation: string; xp: number }
/** One question at a time. The answer is only known once the API has marked it. */
export function Questions({ questions, children }: { questions: D[]; children: (all: boolean) => ReactNode }) {
  const [at, setAt] = useState(0), [picks, setPicks] = useState<Record<string, string[]>>({}), [results, setResults] = useState<Record<string, Result>>({}), panel = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  const m = useSend<Omit<Result, "chosen">, { id: string; chosen: string[] }>("POST", (b) => `/learn/questions/${b.id}/answer`, { refresh: ["/learn/summary"], body: (b) => ({ chosen: b.chosen }), onSuccess: (r, b) => setResults((x) => ({ ...x, [b.id]: { ...r, chosen: b.chosen } })) });
  const q = questions[at], r = q && results[q.id], chosen = (q && picks[q.id]) || [], multi = q?.kind === "multi", all = questions.every((x) => results[x.id]), right = questions.filter((x) => results[x.id]?.correct).length;
  useEffect(() => { if (r) panel.current?.focus({ preventScroll: true }); }, [r]);
  useEffect(() => { if (moved.current) head.current?.focus(); }, [at]);
  if (!q) return <>{children(true)}</>;
  const go = (i: number) => { m.reset(); moved.current = true; setAt(i); }, ahead = questions.findIndex((x, i) => i > at && !results[x.id]), next = ahead < 0 ? questions.findIndex((x) => !results[x.id]) : ahead;
  return (
    <section id="questions" className="mt-10 scroll-mt-20 border-t border-line pt-5" aria-labelledby="questions-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 id="questions-title" className="text-title">Check your understanding</h2>{all && <p className="text-label text-ink-2">{right} of {questions.length} right this time</p>}</div>
        <ol className="flex gap-1.5">{questions.map((x, i) => { const s = results[x.id]; return <li key={x.id}><button type="button" onClick={() => go(i)} aria-current={i === at ? "step" : undefined} aria-label={`Question ${i + 1}${s ? (s.correct ? ", right" : ", not right") : ""}`} className={cx("relative grid size-8 place-items-center overflow-hidden rounded-md border text-label tabular-nums pointer-coarse:size-11", i === at ? "border-cyan text-ink" : "border-line-strong text-ink-3 hover:text-ink")}>{i + 1}{s && <span aria-hidden className={cx("absolute inset-x-0 bottom-0 h-[3px]", s.correct ? "bg-good" : "bg-warn")} />}</button></li>; })}</ol></div>
      <form onSubmit={(e) => { e.preventDefault(); if (chosen.length && !r) m.mutate({ id: q.id, chosen }); }}>
        <h3 ref={head} tabIndex={-1} className="text-label font-normal text-ink-3 outline-none">Question {at + 1} of {questions.length}{q.kind === "scenario" ? " · Scenario" : ""}</h3>
        <fieldset disabled={m.isPending} className="mt-1 min-w-0"><legend className="contents"><div className="text-[16px] font-medium leading-[25px]"><Markdown source={q.prompt} /></div></legend>
          <p className="mb-3 mt-2 text-cap text-ink-3">{multi ? "Select all that apply" : "Select one"}</p>
          <ul className="border-t border-line">{q.options.map((o: D) => { const on = chosen.includes(o.id), ok = r?.answer.includes(o.id); return (
            <li key={o.id} className="border-b border-line"><label className={cx("relative flex min-h-11 items-start gap-3 py-2.5 pl-3 pr-3", r ? "" : "cursor-pointer hover:bg-hover/50", on && !r && "bg-hover/60")}>
              {r && (ok || on) && <span aria-hidden className={cx("absolute inset-y-1 left-0 w-[3px] rounded-full", ok ? "bg-good" : "bg-crit")} />}
              <input type={multi ? "checkbox" : "radio"} name={q.id} value={o.id} checked={on} disabled={!!r} onChange={() => setPicks({ ...picks, [q.id]: multi ? (on ? chosen.filter((x) => x !== o.id) : [...chosen, o.id]) : [o.id] })} className="mt-[3px] size-4 shrink-0 accent-[var(--bf-cyan)]" />
              <span className="min-w-0 flex-1 leading-[22px]"><Inline>{o.text}</Inline></span>
              {r && (ok || on) && <span className={cx("shrink-0 text-cap font-medium leading-[22px]", ok ? "text-good" : "text-crit")}>{ok ? (on ? "Correct, and you chose it" : "Correct answer") : "Your answer"}</span>}
            </label></li>); })}</ul></fieldset>
        {m.error && <Notice tone="crit">{m.error.message}</Notice>}
        {!r && <Button type="submit" kind="primary" busy={m.isPending} disabled={!chosen.length} className="mt-4">Check answer</Button>}
      </form>
      {r && <div ref={panel} tabIndex={-1} role="status" className="bf-in mt-4 rounded-md bg-raised px-4 py-4 outline-none"><div className="flex items-start gap-3"><span aria-hidden className={cx("mt-0.5 h-5 w-[3px] shrink-0 rounded-full", r.correct ? "bg-good" : "bg-warn")} /><div className="min-w-0"><p className="font-semibold">{r.correct ? "That’s right" : "Not quite"}{r.xp > 0 && <span className="bf-strike ml-3 inline-block text-label tabular-nums text-ink-2">+{r.xp} XP</span>}</p><div className="mt-1 text-ink-2"><Markdown source={r.explanation} /></div>
        <div className="mt-3 flex flex-wrap gap-2">{next >= 0 && <Button kind="primary" onClick={() => go(next)}>Next question</Button>}{!r.correct && <Button onClick={() => { setResults(({ [q.id]: _, ...rest }) => rest); setPicks({ ...picks, [q.id]: [] }); moved.current = true; head.current?.focus(); }}>Try it again</Button>}</div></div></div></div>}
      {children(all)}
    </section>
  );
}
