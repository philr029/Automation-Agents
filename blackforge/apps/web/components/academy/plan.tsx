"use client";
import { Check, ChevronLeft, ChevronRight, Minus, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useGet, useSend } from "@/lib/api";
import { cx, num, plural } from "@/lib/format";
import { DeleteDialog, RecordDialog, today, type F } from "../record-form";
import { Bar, Button, IconButton, Load, Menu, Notice, Region, Status, useToast } from "../ui";
import type { D } from "./common";

const DAY = 86_400_000, at = (s: string) => new Date(`${s}T12:00:00Z`), iso = (d: Date) => d.toISOString().slice(0, 10), shift = (s: string, n: number) => iso(new Date(+at(s) + n * DAY));
const monday = (s: string) => shift(s, -((at(s).getUTCDay() + 6) % 7)), long = (s: string) => at(s).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
const REFRESH = ["/study-sessions", "/learn/summary"];
const fields = (day: string, planned: boolean): F[] => [{ name: "topic", label: "What will you study?", placeholder: "Incident response, lesson 2", default: "" }, { name: "studied_on", label: "Date", type: "date", required: true, half: true, default: day }, { name: "minutes", label: "Minutes", type: "number", required: true, half: true, min: 1, max: 1440, default: 30 }, { name: "notes", label: "Notes", type: "textarea", rows: 3 }, { name: "planned", label: "Still planned", type: "toggle", default: planned, help: "Turn this off once you have done it. Only finished study counts towards your streak." }];
const text = (b: D) => ("topic" in b && b.topic === null ? { ...b, topic: "" } : b);

export function Plan() {
  const now = today(), [month, setMonth] = useState(now.slice(0, 7)), [day, setDay] = useState(now), [dialog, setDialog] = useState<{ planned: boolean; record?: D } | null>(null), [drop, setDrop] = useState<D | null>(null), grid = useRef<HTMLDivElement>(null);
  const q = useGet<{ items: D[]; total: number }>("/study-sessions?limit=500"), toast = useToast();
  const finish = useSend<D, D>("PATCH", (s) => `/study-sessions/${s.id}`, { refresh: REFRESH, body: (s) => ({ planned: false, ...(s.studied_on > now ? { studied_on: now } : {}) }), onSuccess: () => toast("Marked as done") });
  const by = useMemo(() => { const m = new Map<string, D[]>(); q.data?.items.forEach((s) => m.set(s.studied_on, [...(m.get(s.studied_on) ?? []), s])); return m; }, [q.data]);
  const first = monday(`${month}-01`), last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0, 12)), weeks = Math.ceil(((+last - +at(first)) / DAY + 1) / 7), days = Array.from({ length: weeks * 7 }, (_, i) => shift(first, i));
  const inMonth = (q.data?.items ?? []).filter((s) => s.studied_on.startsWith(month)), sum = (l: D[]) => l.reduce((n, s) => n + s.minutes, 0), chosen = by.get(day) ?? [];
  const pick = (d: string, focus = false) => { setDay(d); setMonth(d.slice(0, 7)); if (focus) requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-day="${d}"]`)?.focus()); };
  const step = (n: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + n, 1, 12)), m = iso(d).slice(0, 7); setMonth(m); setDay(m === now.slice(0, 7) ? now : `${m}-01`); };
  const keys = (e: KeyboardEvent) => { const n = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key]; if (n) { e.preventDefault(); pick(shift(day, n), true); } else if (e.key === "Home") { e.preventDefault(); pick(monday(day), true); } else if (e.key === "End") { e.preventDefault(); pick(shift(monday(day), 6), true); } };
  return (
    <Load q={q} rows={9}>{() => (
      <div className="grid gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="min-w-0" aria-label="Study calendar">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex items-center gap-1"><IconButton icon={ChevronLeft} label="Previous month" onClick={() => step(-1)} /><h2 className="min-w-36 text-center text-title" aria-live="polite">{at(`${month}-15`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h2><IconButton icon={ChevronRight} label="Next month" onClick={() => step(1)} />{month !== now.slice(0, 7) && <Button small kind="quiet" onClick={() => pick(now)}>Today</Button>}</div>
            <div className="flex gap-2"><Button onClick={() => setDialog({ planned: false })}>Log study</Button><Button kind="primary" icon={Plus} onClick={() => setDialog({ planned: true })}>Plan a session</Button></div>
          </div>
          <div role="grid" aria-label="Month" ref={grid} onKeyDown={keys} className="border-l border-t border-line">
            <div role="row" className="grid grid-cols-7">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} role="columnheader" className="border-b border-r border-line px-2 py-1.5 text-cap text-ink-3">{d}</span>)}</div>
            {Array.from({ length: weeks }, (_, w) => <div key={w} role="row" className="grid grid-cols-7">{days.slice(w * 7, w * 7 + 7).map((d) => { const list = by.get(d) ?? [], done = list.filter((s) => !s.planned), plan = list.filter((s) => s.planned), out = !d.startsWith(month); return (
              <div key={d} role="gridcell" aria-selected={d === day} className="min-w-0 border-b border-r border-line">
                <button type="button" data-day={d} tabIndex={d === day ? 0 : -1} onClick={() => pick(d)} aria-current={d === now ? "date" : undefined} className={cx("flex h-16 w-full flex-col items-stretch gap-1 p-1.5 text-left focus-visible:-outline-offset-2 sm:h-24 sm:p-2", d === day ? "bg-hover" : "hover:bg-hover/50", out && "bg-raised/50")}>
                  <span className={cx("grid size-6 place-items-center rounded-sm text-label tabular-nums", d === now ? "bg-ink font-semibold text-canvas" : out && "text-ink-3")}>{Number(d.slice(8))}</span><span className="sr-only">{at(d).toLocaleDateString("en-GB", { month: "long", weekday: "long", timeZone: "UTC" })}{done.length ? `, ${hours(sum(done))} studied` : ""}{plan.length ? `, ${hours(sum(plan))} planned` : ""}{list.length ? "" : ", nothing recorded"}</span>
                  <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">{list.slice(0, 2).map((s) => <span key={s.id} className="flex min-w-0 items-center gap-1.5 text-[11px] leading-[15px] text-ink-2"><Dot s={s} now={now} /><span className="truncate">{s.topic || hours(s.minutes)}</span></span>)}{list.length > 2 && <span className="text-[11px] leading-[15px] text-ink-3">{list.length - 2} more</span>}</span>
                  <span className="flex flex-wrap gap-1 sm:hidden">{list.slice(0, 4).map((s) => <Dot key={s.id} s={s} now={now} />)}</span>
                </button></div>); })}</div>)}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-cap text-ink-3"><ul className="flex flex-wrap gap-x-4 gap-y-1"><li className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px] bg-good" />Done</li><li className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px] border border-ink-2" />Planned</li><li className="flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px] border border-warn bg-warn/40" />Planned, date has passed</li></ul><p>{hours(sum(inMonth.filter((s) => !s.planned)))} studied, {hours(sum(inMonth.filter((s) => s.planned)))} still planned this month</p></div>
          {q.data!.total > 500 && <Notice>Only your 500 latest sessions are shown here.</Notice>}
        </section>
        <aside className="min-w-0 space-y-6">
          <Region title={long(day)} className="border-t-0" flush>
            {chosen.length ? <ul>{chosen.map((s) => <li key={s.id} className="border-t border-line py-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{s.topic || "Study"}</p><div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-label text-ink-3">{hours(s.minutes)}<Status tone={!s.planned ? "good" : s.studied_on < now ? "warn" : "none"}>{!s.planned ? "Done" : s.studied_on < now ? "Not marked done" : "Planned"}</Status></div>{s.notes && <p className="mt-1.5 whitespace-pre-wrap text-label text-ink-2 [overflow-wrap:anywhere]">{s.notes}</p>}</div>
              <Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for ${s.topic || "this session"}`} />} items={[{ label: "Edit", icon: Pencil, onSelect: () => setDialog({ planned: s.planned, record: s }) }, { label: "Delete", icon: Trash2, danger: true, onSelect: () => setDrop(s) }]} /></div>
              {s.planned && <Button small icon={Check} className="mt-2" busy={finish.isPending && finish.variables?.id === s.id} onClick={() => finish.mutate(s)}>{s.studied_on > now ? "Done today instead" : "Mark as done"}</Button>}</li>)}</ul>
              : <p className="border-t border-line py-3 text-label text-ink-3">Nothing recorded. {day >= now ? "Plan a session to give this day a job." : "Log study if you did some."}</p>}
          </Region>
          <Goals week={monday(day)} current={monday(now)} />
        </aside>
        <RecordDialog open={!!dialog} onClose={() => setDialog(null)} title={dialog?.record ? "Edit session" : dialog?.planned ? "New planned session" : "New study session"} submit={dialog?.record ? undefined : dialog?.planned ? "Add to plan" : "Log study"} path="/study-sessions" record={dialog?.record} refresh={REFRESH} before={text} fields={fields(dialog?.planned ? day : day > now ? now : day, dialog?.planned ?? true).filter((f) => dialog?.record || f.name !== "planned")} extra={dialog?.record ? undefined : { planned: dialog?.planned }} onSaved={(r) => pick(r.studied_on)} />
        <DeleteDialog open={!!drop} onClose={() => setDrop(null)} path={`/study-sessions/${drop?.id}`} what="session" refresh={REFRESH} />
      </div>)}</Load>
  );
}
const Dot = ({ s, now }: { s: D; now: string }) => <span aria-hidden className={cx("size-2 shrink-0 rounded-[2px]", !s.planned ? "bg-good" : s.studied_on < now ? "border border-warn bg-warn/40" : "border border-ink-2")} />;

function Goals({ week, current }: { week: string; current: string }) {
  const q = useGet<{ items: D[] }>(`/learning-goals?week_start=${week}`), [edit, setEdit] = useState<D | true | null>(null), [drop, setDrop] = useState<D | null>(null);
  const move = useSend<D, { g: D; progress: number }>("PATCH", (b) => `/learning-goals/${b.g.id}`, { refresh: ["/learning-goals"], body: (b) => ({ progress: b.progress }) });
  const end = shift(week, 6), short = (s: string) => at(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <Region title="Weekly goals" note={`${week === current ? "This week" : week < current ? "Past week" : "Coming week"}, ${short(week)} to ${short(end)}`} flush actions={<Button small icon={Plus} onClick={() => setEdit(true)}>Add goal</Button>}>
      <Load q={q} rows={2}>{({ items }) => items.length ? <ul>{items.map((g) => { const busy = move.isPending && move.variables?.g.id === g.id; return (
        <li key={g.id} className="border-t border-line py-3"><div className="flex items-start justify-between gap-2"><p className="min-w-0 font-medium [overflow-wrap:anywhere]">{g.title}</p><Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for ${g.title}`} />} items={[{ label: "Edit", icon: Pencil, onSelect: () => setEdit(g) }, { label: "Delete", icon: Trash2, danger: true, onSelect: () => setDrop(g) }]} /></div>
          <div className="mt-1.5 flex items-center gap-2"><IconButton small icon={Minus} label={`One less for ${g.title}`} disabled={busy || g.progress <= 0} onClick={() => move.mutate({ g, progress: g.progress - 1 })} /><div className="flex-1"><Bar label={g.title} value={g.progress} max={g.target} tone={g.progress >= g.target ? "good" : "cyan"} /></div><span className="text-label tabular-nums text-ink-2">{num(g.progress)} of {num(g.target)}</span><IconButton small icon={Plus} label={`One more for ${g.title}`} disabled={busy} onClick={() => move.mutate({ g, progress: g.progress + 1 })} /></div>
          {g.progress >= g.target && <p className="mt-1"><Status tone="good">Met</Status></p>}</li>); })}</ul>
        : <p className="border-t border-line py-3 text-label text-ink-3">No goals for this week. Small and countable works best: {plural(3, "lesson")}, one lab, 20 cards.</p>}</Load>
      {move.error && <Notice tone="crit">{move.error.message}</Notice>}
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={edit === true ? "New goal" : "Edit goal"} submit={edit === true ? "Add goal" : undefined} path="/learning-goals" record={edit === true ? null : edit} refresh={["/learning-goals"]} extra={edit === true ? { week_start: week } : undefined} fields={[{ name: "title", label: "Goal", required: true, placeholder: "Finish the incident response path" }, { name: "target", label: "Target", type: "number", required: true, half: true, min: 1, max: 1000, default: 3, help: "How many times or how much" }, { name: "progress", label: "Done so far", type: "number", required: true, half: true, min: 0, max: 1000, default: 0 }]} />
      <DeleteDialog open={!!drop} onClose={() => setDrop(null)} path={`/learning-goals/${drop?.id}`} what="goal" refresh={["/learning-goals"]} />
    </Region>
  );
}
