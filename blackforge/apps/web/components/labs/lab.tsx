"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, useGet, useRefresh, useSend, type ApiError } from "@/lib/api";
import { ago, cx, num, plural, time, words } from "@/lib/format";
import { useMe } from "@/lib/me";
import { Mark as Anvil } from "../logo";
import { Markdown } from "../markdown";
import { Bar, Button, Confirm, Dialog, LinkButton, Load, Notice, Page, Region, Status } from "../ui";
import { Evidence, type Artefact } from "./evidence";
import { Code, TaskItem, answered, type Answer, type Mark, type Task } from "./tasks";

type D = Record<string, any>;
interface Outcome { id?: string; score: number; max_score: number; passed: boolean; results: Record<string, Mark>; responses: Record<string, Answer>; feedback?: string; xp?: number; achievements?: D[]; created_at: string; past?: boolean }
const PASS = 0.7;

export function LabView({ slug }: { slug: string }) {
  const q = useGet<D>(`/learn/labs/${encodeURIComponent(slug)}`, { staleTime: 300_000 }), l = q.data;
  return (
    <Page wide title={l?.title ?? "Lab"} back={{ href: "/labs", label: "Labs" }} sub={l && <><span>{l.summary}</span><span className="mt-1 block text-label text-ink-3">{l.topic} · {words(l.level)} · about {l.minutes} minutes · {num(l.xp)} XP for the first pass · simulated, runs no commands</span></>}>
      <Load q={q} rows={12}>{(l) => <Workspace l={l} slug={slug} />}</Load>
    </Page>
  );
}
function Workspace({ l, slug }: { l: D; slug: string }) {
  const me = useMe(), store = `bf-lab:${me.id}:${slug}`, tasks: Task[] = l.content.tasks, artefacts: Artefact[] = l.content.evidence;
  const [answers, setAnswers] = useState<Record<string, Answer>>({}), [hints, setHints] = useState<Record<string, string>>({}), [ready, setReady] = useState(false), [open, setOpen] = useState<string>("brief"), [done, setDone] = useState<Outcome | null>(null), [ask, setAsk] = useState(false), [clear, setClear] = useState(false), [loading, setLoading] = useState(""), [failed, setFailed] = useState(""), top = useRef<HTMLDivElement>(null), refresh = useRefresh();
  // A draft stays in this browser tab until it is submitted or cleared.
  useEffect(() => { try { const d = JSON.parse(sessionStorage.getItem(store) ?? "null"); if (d) { setAnswers(d.answers ?? {}); setHints(d.hints ?? {}); } } catch { /* unreadable draft */ } setReady(true); }, [store]);
  useEffect(() => { if (ready) try { if (Object.keys(answers).length || Object.keys(hints).length) sessionStorage.setItem(store, JSON.stringify({ answers, hints })); else sessionStorage.removeItem(store); } catch { /* storage is full or blocked */ } }, [answers, hints, ready, store]);
  const submit = useSend<Omit<Outcome, "responses">, void>("POST", `/learn/labs/${encodeURIComponent(slug)}/submit`, { body: () => ({ responses: answers }), onSuccess: (r) => { setDone({ ...r, responses: answers }); setAsk(false); sessionStorage.removeItem(store); void refresh("/learn/labs", "/learn/summary"); } });
  useEffect(() => { if (done) { top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: "start" }); } }, [done]);
  const view = async (id: string) => { setLoading(id); setFailed(""); try { setDone({ ...(await api<Outcome>(`/learn/lab-attempts/${id}`)), past: true }); } catch (e) { setFailed((e as ApiError).message); } finally { setLoading(""); } };
  const n = tasks.filter((t) => answered(answers[t.id])).length, shown = done ? done.responses : answers, points = tasks.reduce((s, t) => s + t.points, 0), art = artefacts.find((a) => a.id === open);
  const retry = (keep: boolean) => { if (!keep) { setAnswers({}); setHints({}); } setDone(null); submit.reset(); requestAnimationFrame(() => { top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: "start" }); }); };
  return (
    <div className="grid gap-x-8 gap-y-6 border-t border-line xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <section aria-label="Brief and evidence" className="flex min-w-0 flex-col xl:sticky xl:top-14 xl:h-[calc(100dvh-64px)] xl:border-r xl:border-line xl:pr-6">
        <div role="tablist" aria-label="Brief and evidence" onKeyDown={(e) => { const ids = ["brief", ...artefacts.map((a) => a.id)], d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); const to = ids[(ids.indexOf(open) + d + ids.length) % ids.length]; setOpen(to); document.getElementById(`tab-${to}`)?.focus(); } }} className="flex shrink-0 flex-wrap gap-x-5 border-b border-line">{[{ id: "brief", title: "Brief" }, ...artefacts].map((a) => <button key={a.id} id={`tab-${a.id}`} type="button" role="tab" aria-selected={open === a.id} aria-controls="evidence-panel" tabIndex={open === a.id ? 0 : -1} onClick={() => setOpen(a.id)} className={cx("-mb-px min-h-10 border-b-2 py-1.5 text-left text-label font-medium leading-[17px] focus-visible:-outline-offset-2 pointer-coarse:min-h-11", open === a.id ? "border-cyan text-ink" : "border-transparent text-ink-3 hover:text-ink")}>{a.title}</button>)}</div>
        <div id="evidence-panel" role="tabpanel" aria-labelledby={`tab-${open}`} className="flex min-h-0 flex-1 flex-col">
          {open === "brief" ? <div className="min-h-0 flex-1 space-y-5 overflow-y-auto py-5" tabIndex={0}>
            <div className="text-[15px] leading-[25px]"><Markdown source={l.content.scenario} /></div>
            <div><h2 className="text-head">What you will practise</h2><ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-2 marker:text-ink-3">{l.content.objectives.map((o: string) => <li key={o}><Code>{o}</Code></li>)}</ul></div>
            <div><h2 className="text-head">Evidence</h2><ul className="mt-1">{artefacts.map((a) => <li key={a.id}><button type="button" onClick={() => setOpen(a.id)} className="flex w-full items-center justify-between gap-4 border-b border-line py-2 text-left text-label hover:bg-hover/50"><span>{a.title}</span><span className="shrink-0 text-cap text-ink-3">{a.kind === "table" ? plural(a.rows!.length, "row") : plural(a.content!.split("\n").length, "line")}</span></button></li>)}</ul></div>
            <p className="text-cap text-ink-3">You need {Math.round(PASS * 100)}% to pass. All evidence is synthetic. The addresses belong to documentation ranges and nothing here connects to them.</p>
          </div> : art && artefacts.map((a) => <div key={a.id} hidden={a.id !== open} className={a.id === open ? "flex min-h-0 flex-1 flex-col" : undefined}><Evidence a={a} /></div>)}
        </div>
      </section>
      <section aria-label="Tasks" className="min-w-0 pb-4 xl:pt-3">
        <div ref={top} tabIndex={-1} className="scroll-mt-20 outline-none">
          {done && <Score o={done} tasks={tasks} onRetry={() => retry(true)} onClear={() => retry(false)} />}
          {!done && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"><h2 className="text-title">{plural(tasks.length, "task")}</h2><nav aria-label="Tasks" className="flex flex-wrap gap-1.5">{tasks.map((t, i) => { const a = answered(answers[t.id]); return <a key={t.id} href={`#task-${t.id}`} aria-label={`Task ${i + 1}, ${a ? "answered" : "not answered"}`} className={cx("relative grid size-8 place-items-center overflow-hidden rounded-md border border-line-strong text-label tabular-nums pointer-coarse:size-11", a ? "text-ink" : "text-ink-3 hover:text-ink")}>{i + 1}{a && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-cyan" />}</a>; })}</nav></div>}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (n < tasks.length) setAsk(true); else submit.mutate(); }}>
          <ol>{tasks.map((t, i) => <TaskItem key={t.id} slug={slug} n={i + 1} t={t} value={shown[t.id]} onChange={(a) => setAnswers((x) => ({ ...x, [t.id]: a }))} mark={done?.results[t.id]} hint={done?.past ? undefined : hints[t.id]} onHint={(h) => setHints((x) => ({ ...x, [t.id]: h }))} locked={!!done || submit.isPending} />)}</ol>
          {!done && <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-line-strong bg-canvas py-3 max-lg:bottom-16"><div className="text-label"><p role="status">{n} of {tasks.length} answered</p><p className="text-cap text-ink-3">{Object.keys(hints).length ? `${plural(Object.keys(hints).length, "hint")} used, no points lost` : `${points} points available`}</p></div><div className="flex gap-2">{(n > 0 || Object.keys(hints).length > 0) && <Button kind="quiet" onClick={() => setClear(true)}>Clear</Button>}<Button type="submit" kind="primary" busy={submit.isPending} disabled={!n}>Submit answers</Button></div></div>}
          {submit.error && !ask && <Notice tone="crit" title="Your answers were not submitted">{submit.error.message} They are still here.</Notice>}
        </form>
        {l.attempts.length > 0 && <Region title="Your attempts" className="mt-6" flush><ul>{l.attempts.map((a: D) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line py-2.5"><div className="flex items-center gap-4"><Status tone={a.passed ? "good" : "warn"}>{a.passed ? "Passed" : "Not passed"}</Status><span className="text-label tabular-nums">{a.score} of {a.max_score}</span></div><div className="flex items-center gap-3"><time dateTime={a.created_at} title={time(a.created_at)} className="text-cap text-ink-3">{ago(a.created_at)}</time>{done?.id === a.id ? <span className="px-2.5 text-label text-ink-3">Open above</span> : <Button small busy={loading === a.id} onClick={() => void view(a.id)}>Review</Button>}</div></li>)}</ul>{failed && <Notice tone="crit">{failed}</Notice>}</Region>}
        {l.content.further?.length > 0 && <Region title="Read more" className="mt-6" flush><ul>{l.content.further.map((f: D) => <li key={f.path + f.label} className="border-t border-line py-2 text-label"><Link href={`/academy/${f.path}`} className="hover:underline">{f.label}</Link></li>)}</ul></Region>}
      </section>
      <Dialog open={ask} onClose={() => setAsk(false)} title={`Submit with ${plural(tasks.length - n, "task")} unanswered?`} footer={<><Button onClick={() => setAsk(false)}>Keep working</Button><Button kind="primary" busy={submit.isPending} onClick={() => submit.mutate()}>Submit answers</Button></>}><p className="text-ink-2">Unanswered tasks score nothing. Submitting shows the answers to every task, so finish the ones you want to try first.</p>{submit.error && <Notice tone="crit">{submit.error.message}</Notice>}</Dialog>
      <Confirm open={clear} onClose={() => setClear(false)} title="Clear your answers?" action="Clear answers" onConfirm={() => { setAnswers({}); setHints({}); setClear(false); }}><p>This removes {plural(n, "draft answer")} from this browser tab. Past attempts stay.</p></Confirm>
    </div>
  );
}
function Score({ o, tasks, onRetry, onClear }: { o: Outcome; tasks: Task[]; onRetry: () => void; onClear: () => void }) {
  const right = tasks.filter((t) => o.results[t.id]?.correct).length;
  return (
    <div role="status" className="mb-2 rounded-md bg-raised px-5 py-5">
      <div className="flex items-start gap-4">{!o.past && o.passed && <Anvil size={40} state="strike" className="shrink-0" />}<div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6"><h2 className="text-title">{o.past ? `Attempt from ${time(o.created_at)}` : o.passed ? "Lab passed" : "Not passed yet"}</h2><p><span className="figure">{Math.round((o.score / o.max_score) * 100)}%</span><span className="ml-2 text-label text-ink-3">{o.score} of {plural(o.max_score, "point")}</span></p></div>
        <div className="relative my-3"><Bar label="Score" value={o.score} max={o.max_score} tone={o.passed ? "good" : "warn"} /><span aria-hidden className="absolute -top-1 h-3.5 w-px bg-ink-2" style={{ left: `${PASS * 100}%` }} /></div>
        <p className="text-label text-ink-2">{right} of {plural(tasks.length, "task")} fully right. The line marks the {Math.round(PASS * 100)}% you need to pass.</p>
        {o.feedback && <p className="mt-2">{o.feedback}</p>}
        {!!o.xp && <p className="mt-2"><span className="bf-strike inline-block font-semibold tabular-nums">+{num(o.xp)} XP</span></p>}
        {!o.past && o.passed && !o.xp && <p className="mt-2 text-label text-ink-3">You earned this lab’s XP the first time you passed it.</p>}
        {!!o.achievements?.length && <ul className="mt-3 space-y-1 border-t border-line pt-3">{o.achievements.map((a) => <li key={a.key} className="bf-in text-label"><span className="font-semibold">Badge earned: {a.name}.</span> <span className="text-ink-2">{a.description}</span></li>)}</ul>}
        <div className="mt-4 flex flex-wrap gap-2">{o.past ? <Button kind="primary" onClick={onRetry}>Back to your answers</Button> : <><Button kind={o.passed ? "secondary" : "primary"} onClick={onClear}>Try again from blank</Button><Button onClick={onRetry}>Keep my answers and edit</Button></>}{o.passed && !o.past && <LinkButton kind="primary" href="/labs">Choose another lab</LinkButton>}</div>
      </div></div>
    </div>
  );
}
