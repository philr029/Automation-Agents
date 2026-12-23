"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, useGet, useRefresh, type ApiError } from "@/lib/api";
import { plural } from "@/lib/format";
import { useParam } from "@/lib/params";
import { Bar, Button, Empty, LinkButton, Load, Select, useToast } from "../ui";
import { Inline, PROGRESS, usePaths, type D } from "./common";

const GRADES = [{ label: "Again", help: "I didn’t know it" }, { label: "Hard", help: "It took real effort" }, { label: "Good", help: "I remembered it" }, { label: "Easy", help: "I knew it at once" }];
export function Review() {
  const [path, setPath] = useParam("path"), paths = usePaths(), [round, setRound] = useState(0);
  const q = useGet<{ items: D[] }>(`/learn/flashcards/due${path ? `?path=${encodeURIComponent(path)}` : ""}`, { staleTime: 30_000 });
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-title">Review what you have learned</h2><p className="text-label text-ink-2">Answer in your head first, then show the answer and be honest about how it went.</p></div>
        <Select aria-label="Cards from" value={path} onChange={(e) => { setPath(e.target.value || null); setRound((n) => n + 1); }} blank="Every path" options={(paths.data?.items ?? []).map((p) => ({ value: p.slug, label: p.title }))} className="w-60 max-w-full" /></div>
      <Load q={q} rows={6}>{(d) => <Session key={`${path}:${round}`} cards={d.items} path={path} again={async () => { await q.refetch(); setRound((n) => n + 1); }} />}</Load>
    </div>
  );
}
function Session({ cards, path, again }: { cards: D[]; path: string; again: () => Promise<void> }) {
  // The queue is fixed when the session starts, so a refetch cannot swap the card you are looking at.
  const [queue, setQueue] = useState(cards), [shown, setShown] = useState(false), [last, setLast] = useState(""), [tally, setTally] = useState([0, 0, 0, 0]), [checking, setChecking] = useState(false), total = useMemo(() => cards.length, [cards]);
  const refresh = useRefresh(), toast = useToast(), box = useRef<HTMLDivElement>(null), card = queue[0], graded = tally.reduce((a, b) => a + b, 0), left = new Set(queue.map((c) => c.id)).size;
  const reveal = useCallback(() => setShown(true), []);
  const grade = useCallback((g: number) => {
    if (!card || !shown) return; const c = card;
    setShown(false); setQueue((l) => (g === 0 ? [...l.slice(1), l[0]] : l.slice(1))); setTally((t) => t.map((n, i) => (i === g ? n + 1 : n))); box.current?.focus({ preventScroll: true });
    api<{ interval_days: number }>(`/learn/flashcards/${c.id}/review`, { method: "POST", body: { grade: g } })
      .then((r) => setLast(g === 0 ? "You will see that card again at the end of this session." : `Saved. That card returns in ${plural(r.interval_days, "day")}.`))
      .catch((e: ApiError) => { toast(`That grade wasn’t saved: ${e.message}`, "crit"); setTally((t) => t.map((n, i) => (i === g ? n - 1 : n))); if (g) setQueue((l) => [...l, c]); });
  }, [card, shown, toast]);
  useEffect(() => { if (graded && !queue.length) void refresh(...PROGRESS.slice(0, 1)); }, [queue.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void refresh("/learn/flashcards", "/learn/summary"), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !card || t.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
      // Space belongs to a focused control, except inside the card itself.
      if (e.key === " " && !shown && (t === document.body || t.id === "main" || t === box.current || box.current?.contains(t))) { e.preventDefault(); reveal(); }
      else if (shown && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(Number(e.key) - 1); }
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [card, shown, grade, reveal]);
  if (!card) return graded
    ? <Empty title="That’s everything due" action={<div className="flex flex-wrap gap-2"><Button busy={checking} onClick={() => { setChecking(true); void again().finally(() => setChecking(false)); }}>Check for more</Button><LinkButton href="/academy">Back to learning</LinkButton></div>}><p>You graded {plural(graded, "card")}: {GRADES.map((g, i) => tally[i] && `${tally[i]} ${g.label.toLowerCase()}`).filter(Boolean).join(", ")}.</p><p role="status" className="mt-1 text-ink-3">{last}</p></Empty>
    : <Empty title="No cards are due" action={<LinkButton href={path ? `/academy/${path}` : "/academy"}>Go to lessons</LinkButton>}>Cards join your deck when you complete a lesson, then come back at longer intervals as you remember them.</Empty>;
  return (
    <div>
      <div className="mb-3 flex items-center gap-4 text-label text-ink-3"><span className="shrink-0 tabular-nums">{plural(left, "card")} left</span><div className="flex-1"><Bar label="Cards finished" value={total - left} max={total} /></div></div>
      <div ref={box} tabIndex={-1} role="group" aria-label="Flashcard" className="flex min-h-[300px] flex-col rounded-lg border border-line-strong bg-surface outline-none focus-visible:border-cyan">
        <p className="border-b border-line px-5 py-2.5 text-cap text-ink-3">{card.path_title}</p>
        <div className="flex flex-1 flex-col justify-center px-5 py-8 sm:px-10" aria-live="polite">
          <p className="text-[21px] font-semibold leading-[29px] [text-wrap:balance]"><Inline>{card.front}</Inline></p>
          {shown && <p key={card.id} className="bf-in mt-5 border-t border-line pt-5 text-[17px] leading-[27px] text-ink-2"><Inline>{card.back}</Inline></p>}
        </div>
        <div className="border-t border-line p-3">{shown
          ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{GRADES.map((g, i) => <button key={g.label} type="button" onClick={() => grade(i)} title={g.help} className="flex min-h-12 flex-col items-center justify-center rounded-md border border-line-strong px-2 py-1.5 text-label font-medium hover:bg-hover"><span>{g.label} <kbd className="ml-1 font-mono text-cap font-normal text-ink-3 pointer-coarse:hidden">{i + 1}</kbd></span><span className="text-cap font-normal text-ink-3">{g.help}</span></button>)}</div>
          : <Button kind="primary" className="h-12 w-full" onClick={reveal}>Show answer <kbd className="font-mono text-cap font-normal opacity-80 pointer-coarse:hidden">Space</kbd></Button>}</div>
      </div>
      <p role="status" className="mt-3 min-h-5 text-label text-ink-3">{last}</p>
    </div>
  );
}
