"use client";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, useGet, useRefresh, useSend, type ApiError } from "@/lib/api";
import { cx, plural } from "@/lib/format";
import { Markdown } from "../markdown";
import { RecordDialog, today } from "../record-form";
import { Button, LinkButton, Load, Notice, Page, Region, Status, Textarea } from "../ui";
import { Inline, PROGRESS, Reward, retirement, type D } from "./common";
import { Questions } from "./questions";

/** Splits a lesson at its second-level headings, so the outline can link to each part. */
function sections(md: string) {
  const out: { id: string; title: string; body: string }[] = [];
  for (const t of marked.lexer(md)) { if (t.type === "heading" && t.depth <= 2) out.push({ id: `part-${out.length + 1}`, title: t.text.replace(/[`*]/g, ""), body: "" }); if (!out.length) out.push({ id: "part-1", title: "", body: "" }); out[out.length - 1].body += t.raw; }
  return out;
}
export function LessonView({ path, slug }: { path: string; slug: string }) {
  const base = `/learn/paths/${encodeURIComponent(path)}/lessons/${encodeURIComponent(slug)}`, q = useGet<D>(base, { staleTime: 300_000 }), refresh = useRefresh(), opened = useRef(Date.now());
  // Opening a lesson marks it as started, so the lists need to know. The lesson itself is left alone.
  useEffect(() => { if (q.data && !q.data.status) void refresh("/learn/summary"); }, [q.data?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const l = q.data, parts = useMemo(() => sections(l?.body ?? ""), [l?.body]);
  return (
    <Page title={l?.title ?? "Lesson"} back={{ href: `/academy/${path}`, label: l?.path_title ?? "Path" }} sub={l && <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-label">{l.minutes} minutes · {l.xp} XP{l.status === "complete" && <Status value="complete" />}</span>}>
      <Load q={q} rows={12}>{(l) => (
        <div className="grid gap-x-14 xl:grid-cols-[minmax(0,1fr)_300px]">
          <article className="min-w-0 max-w-[76ch]">
            {retirement(l.disclaimer) && <Notice tone="warn" title="The exam this path was written for has been retired">{retirement(l.disclaimer)}</Notice>}
            <section className="border-l-[3px] border-line-strong pl-4"><h2 className="text-head">By the end you can</h2><ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-2 marker:text-ink-3">{l.objectives.map((o: string) => <li key={o}><Inline>{o}</Inline></li>)}</ul></section>
            <div className="mt-7 text-[16px] leading-[27px]">{parts.map((s) => <section key={s.id} id={s.id} className="scroll-mt-20 [&+&]:mt-8"><Markdown source={s.body} /></section>)}</div>
            <Questions key={base} questions={l.questions}>{(all) => <Finish l={l} path={path} slug={slug} base={base} answered={all} opened={opened.current} />}</Questions>
            <nav aria-label="Lessons" className="mt-8 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
              {l.previous ? <Link href={`/academy/${path}/${l.previous.slug}`} className="group flex items-center gap-3 rounded-md py-2 text-label"><ArrowLeft size={16} aria-hidden className="text-ink-3" /><span><span className="block text-cap text-ink-3">Previous</span><span className="group-hover:underline">{l.previous.title}</span></span></Link> : <span />}
              {l.next && <Link href={`/academy/${path}/${l.next.slug}`} className="group flex items-center justify-end gap-3 rounded-md py-2 text-right text-label"><span><span className="block text-cap text-ink-3">Next</span><span className="group-hover:underline">{l.next.title}</span></span><ArrowRight size={16} aria-hidden className="text-ink-3" /></Link>}
            </nav>
          </article>
          <aside className="mt-8 min-w-0 xl:sticky xl:top-20 xl:mt-0 xl:max-h-[calc(100dvh-96px)] xl:self-start xl:overflow-y-auto xl:pb-2 xl:pr-1">
            <Outline parts={parts} questions={l.questions.length} />
            <Notes path={base} initial={l.notes ?? ""} />
            {l.flashcards.length > 0 && <details className="mt-6 border-t border-line pt-3"><summary className="min-h-6 text-label font-medium">{plural(l.flashcards.length, "flashcard")}</summary><p className="mt-1 text-cap text-ink-3">{l.status === "complete" ? "In your review deck." : "They join your review deck when you complete the lesson."}</p><dl>{l.flashcards.map((c: D) => <div key={c.id} className="border-b border-line py-2.5 text-label"><dt className="font-medium"><Inline>{c.front}</Inline></dt><dd className="mt-0.5 text-ink-2"><Inline>{c.back}</Inline></dd></div>)}</dl></details>}
          </aside>
        </div>)}</Load>
    </Page>
  );
}
function Outline({ parts, questions }: { parts: { id: string; title: string }[]; questions: number }) {
  const [at, setAt] = useState(parts[0]?.id), ids = [...parts.filter((p) => p.title).map((p) => [p.id, p.title]), ...(questions ? [["questions", "Check your understanding"]] : [])];
  useEffect(() => { const move = () => { let now = ids[0]?.[0]; for (const [id] of ids) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 160) now = id; } setAt(now); }; move(); addEventListener("scroll", move, { passive: true }); return () => removeEventListener("scroll", move); }, [parts]); // eslint-disable-line react-hooks/exhaustive-deps
  return <nav aria-label="In this lesson" className="max-xl:hidden"><h2 className="mb-2 text-head">In this lesson</h2><ul className="border-l border-line">{ids.map(([id, title]) => <li key={id}><a href={`#${id}`} aria-current={at === id ? "location" : undefined} className={cx("-ml-px block border-l-2 py-1 pl-3 text-label", at === id ? "border-cyan text-ink" : "border-transparent text-ink-3 hover:text-ink")}>{title}</a></li>)}</ul></nav>;
}
function Finish({ l, path, slug, base, answered, opened }: { l: D; path: string; slug: string; base: string; answered: boolean; opened: number }) {
  const [log, setLog] = useState(false), [logged, setLogged] = useState(false), box = useRef<HTMLDivElement>(null);
  const m = useSend<D>("POST", `${base}/complete`, { refresh: PROGRESS }), was = l.status === "complete";
  useEffect(() => { if (m.data) box.current?.focus(); }, [m.data]);
  const minutes = Math.min(240, Math.max(1, Math.round((Date.now() - opened) / 60000)));
  return (
    <div className="mt-6" ref={box} tabIndex={-1}>
      {m.data ? <Reward xp={m.data.xp} achievements={m.data.achievements} title="Lesson complete">
        {l.next ? <LinkButton kind="primary" href={`/academy/${path}/${l.next.slug}`}>Next lesson: {l.next.title}</LinkButton> : <LinkButton kind="primary" href={`/academy/${path}`}>Back to the path</LinkButton>}
        <Button disabled={logged} onClick={() => setLog(true)}>{logged ? "Study time logged" : "Log study time"}</Button>
      </Reward> : was ? <p className="text-label text-ink-2">You have completed this lesson. Answer again whenever you like: it won’t change your XP.</p> : <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button kind={answered ? "primary" : "secondary"} busy={m.isPending} onClick={() => m.mutate(undefined)}>Complete lesson</Button>
        <p className="text-label text-ink-3">{answered ? `Earns ${l.xp} XP and adds ${plural(l.flashcards.length, "card")} to your review deck.` : "Answer every question first. Answers from earlier visits count."}</p></div>}
      {m.error && <Notice tone="warn">{m.error.message}</Notice>}
      <RecordDialog open={log} onClose={() => setLog(false)} title="New study session" submit="Log study" path="/study-sessions" refresh={["/study-sessions", "/learn/summary"]} onSaved={() => setLogged(true)} fields={[{ name: "topic", label: "Topic", required: true, default: l.title }, { name: "studied_on", label: "Date", type: "date", required: true, half: true, default: today() }, { name: "minutes", label: "Minutes", type: "number", required: true, half: true, min: 1, max: 1440, default: minutes, help: "Filled in from the time this page was open." }]} />
    </div>
  );
}
/** Saves a moment after typing stops, and says plainly when it has not. */
function Notes({ path, initial }: { path: string; initial: string }) {
  const [text, set] = useState(initial), [state, setState] = useState<"saved" | "typing" | "saving" | "failed" | "">(""), [error, setError] = useState(""), saved = useRef(initial), now = useRef(initial), timer = useRef<ReturnType<typeof setTimeout>>(undefined), refresh = useRefresh();
  const save = async () => { clearTimeout(timer.current); const body = now.current; if (body === saved.current) { setState(body ? "saved" : ""); return; } setState("saving"); try { await api(`${path}/notes`, { method: "PUT", body: { body } }); saved.current = body; setState(now.current === body ? "saved" : "typing"); if (now.current !== body) timer.current = setTimeout(() => void save(), 900); } catch (e) { setState("failed"); setError((e as ApiError).message); } };
  const latest = useRef(save); latest.current = save;
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (now.current !== saved.current) { void latest.current(); e.preventDefault(); } }; addEventListener("beforeunload", warn); return () => { removeEventListener("beforeunload", warn); if (now.current !== saved.current) void latest.current().then(() => refresh(path)); else void refresh(path); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Region title="Your notes" note="Only you can see these." className="mt-6" actions={<span role="status" className={cx("text-cap", state === "failed" ? "text-crit" : "text-ink-3")}>{{ "": "", saved: "Saved", typing: "Not saved yet", saving: "Saving", failed: "Not saved" }[state]}</span>}>
      <Textarea aria-label="Your notes on this lesson" rows={7} maxLength={50000} value={text} placeholder="What would you tell yourself in six months?" onBlur={() => void save()} onChange={(e) => { set(e.target.value); now.current = e.target.value; setState("typing"); clearTimeout(timer.current); timer.current = setTimeout(() => void save(), 900); }} />
      {state === "failed" && <p className="mt-1 flex flex-wrap items-center gap-2 text-cap text-crit">{error}<Button small onClick={() => void save()}>Save again</Button></p>}
    </Region>
  );
}
