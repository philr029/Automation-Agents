"use client";
import { ChevronRight } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, useGet, useRefresh } from "@/lib/api";
import { cx, num, plural, time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Button, Dialog, Empty, Field, Input, LinkButton, Load, Notice, Select, Strip, Textarea, useToast } from "../ui";
import { ExternalAddress, useFeeds, useFilters } from "./shared";

interface T { id: string; name: string; tactics: string[]; is_subtechnique: boolean; level: number }
interface Row extends T { alerts: number; subs: number; subsCovered: number }
export const LEVELS = [
  { level: 0, name: "None", help: "You would not notice this." }, { level: 1, name: "Logged", help: "The activity is recorded, but nothing looks for it." },
  { level: 2, name: "Detected", help: "A detection exists and someone sees the result." }, { level: 3, name: "Tested", help: "You have tested the detection and it worked." },
];
// Attack order. Anything MITRE adds later follows, so nothing is hidden.
const ORDER = ["Reconnaissance", "Resource Development", "Initial Access", "Execution", "Persistence", "Privilege Escalation", "Stealth", "Defense Evasion", "Defense Impairment", "Credential Access", "Discovery", "Lateral Movement", "Collection", "Command and Control", "Exfiltration", "Impact"];
const fill = (n: number) => (n ? { background: `color-mix(in srgb, var(--bf-chart-1) ${[0, 14, 30, 48][n]}%, var(--bf-canvas))` } : undefined);
const Level = ({ n }: { n: number }) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-cap text-ink-2"><span aria-hidden className="flex gap-0.5">{[1, 2, 3].map((i) => <span key={i} className={cx("h-2.5 w-1.5 rounded-[1px]", i > n && "bg-hover")} style={i <= n ? { background: "var(--bf-chart-1)" } : undefined} />)}</span>{n} {LEVELS[n].name}</span>;

export function Attack() {
  const q = useGet<{ items: T[]; alerts: { technique: string; n: number }[] }>("/intel/attack", { staleTime: 60_000 }), feeds = useFeeds(), feed = feeds.data?.items.find((f) => f.source === "attack");
  const [p, set] = useFilters(), id = p.get("technique"), from = useRef<HTMLElement | null>(null);
  // The dialog has no trigger of its own, so put focus back on the technique that opened it.
  const open = useCallback((t: string | null) => { if (t && !document.querySelector("[role=dialog]")) from.current = document.activeElement as HTMLElement; set({ technique: t }); }, [set]), showing = !!id;
  useEffect(() => { if (showing) return () => { setTimeout(() => from.current?.focus(), 30); }; }, [showing]);
  return (
    <Load q={q} rows={12}>{(d) => d.items.length ? <>
      <Board items={d.items} alerts={d.alerts} open={open} />
      <p className="mt-6 text-cap text-ink-3">{feed ? <>{feed.attribution} Technique list {feed.last_success_at ? `last updated ${time(feed.last_success_at)}` : "never updated"}.</> : null}</p>
      {id && <Technique id={id} items={d.items} alerts={d.alerts} open={open} />}
    </> : <Empty title="The technique list has not been downloaded" action={<LinkButton kind="primary" href="/intel?tab=sources">Open sources</LinkButton>}>Turn on MITRE ATT&CK in Sources to browse techniques and record how well you could detect each one.</Empty>}</Load>
  );
}
function Board({ items, alerts, open }: { items: T[]; alerts: { technique: string; n: number }[]; open: (id: string) => void }) {
  const [text, setText] = useState(""), [tactic, setTactic] = useState(""), [show, setShow] = useState(""), find = useDeferredValue(text.trim().toLowerCase());
  const rows = useMemo<Row[]>(() => {
    const subs = new Map<string, T[]>(), seen = new Map<string, number>();
    for (const t of items) if (t.is_subtechnique) { const k = t.id.split(".")[0]; subs.set(k, [...(subs.get(k) ?? []), t]); }
    for (const a of alerts) { const k = a.technique.split(".")[0]; seen.set(k, (seen.get(k) ?? 0) + a.n); }
    const hit = (t: T) => t.name.toLowerCase().includes(find) || t.id.toLowerCase().includes(find);
    return items.filter((t) => !t.is_subtechnique && (!find || hit(t) || (subs.get(t.id) ?? []).some(hit)))
      .map((t) => ({ ...t, alerts: seen.get(t.id) ?? 0, subs: subs.get(t.id)?.length ?? 0, subsCovered: (subs.get(t.id) ?? []).filter((s) => s.level).length }))
      .filter((t) => (!show ? true : show === "alerts" ? t.alerts > 0 : show === "gaps" ? t.alerts > 0 && t.level < 2 : t.level === Number(show)));
  }, [items, alerts, find, show]);
  const tactics = useMemo(() => [...new Set(items.flatMap((t) => t.tactics))].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)), [items]);
  const columns = useMemo(() => tactics.filter((t) => !tactic || t === tactic).map((name) => ({ name, rows: rows.filter((r) => r.tactics.includes(name)) })).filter((c) => c.rows.length), [tactics, tactic, rows]);
  const parents = items.filter((t) => !t.is_subtechnique), at = (n: number) => parents.filter((t) => t.level === n).length;
  return (
    <>
      <p className="mb-4 max-w-[72ch] text-ink-2">Levels are your own judgement of how well you could detect each technique. BLACKFORGE does not measure them.</p>
      <Strip items={LEVELS.map((l) => ({ label: `${l.level} ${l.name}`, value: num(at(l.level)), note: l.help }))} />
      <div className="mt-5 grid gap-2 sm:grid-cols-3 lg:max-w-3xl">
        <Input type="search" aria-label="Find a technique" placeholder="Find a technique or ID" value={text} onChange={(e) => setText(e.target.value)} />
        <Select aria-label="Tactic" blank="All tactics" value={tactic} onChange={(e) => setTactic(e.target.value)} options={tactics.map((t) => ({ value: t, label: t }))} />
        <Select aria-label="Show" blank="Any coverage" value={show} onChange={(e) => setShow(e.target.value)} options={[...LEVELS.map((l) => ({ value: String(l.level), label: `Level ${l.level}: ${l.name}` })), { value: "alerts", label: "Seen in your alerts" }, { value: "gaps", label: "In alerts, below level 2" }]} />
      </div>
      <p role="status" className="mb-3 mt-3 text-cap text-ink-3">{plural(rows.length, "technique")}<span className="max-lg:hidden">. Use the arrow keys to move around the matrix.</span></p>
      {columns.length ? <><div className="max-lg:hidden"><Matrix columns={columns} open={open} /></div><div className="lg:hidden"><List columns={columns} open={open} single={!!tactic || !!find} /></div></> : <Empty title="No techniques match">Change the search or the coverage filter.</Empty>}
    </>
  );
}
type Column = { name: string; rows: Row[] };
const Matrix = memo(function Matrix({ columns, open }: { columns: Column[]; open: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // One tab stop for the whole matrix; arrows move within it.
  function move(e: KeyboardEvent<HTMLDivElement>) {
    const d = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[e.key], from = (e.target as HTMLElement).dataset.cell?.split(":").map(Number); if (!d || !from) return;
    e.preventDefault(); const c = Math.min(columns.length - 1, Math.max(0, from[0] + d[0])), r = Math.min(columns[c].rows.length - 1, Math.max(0, from[1] + d[1])), to = box.current?.querySelector<HTMLElement>(`[data-cell="${c}:${r}"]`);
    if (to) { box.current!.querySelectorAll<HTMLElement>('[tabindex="0"]').forEach((x) => { x.tabIndex = -1; }); to.tabIndex = 0; to.focus(); }
  }
  return (
    <div ref={box} onKeyDown={move} role="group" aria-label="Coverage matrix" className="overflow-x-auto pb-2">
      <div className="flex min-w-fit gap-1.5">{columns.map((c, x) => <section key={c.name} aria-label={c.name} className={columns.length === 1 ? "w-80" : "w-[136px] shrink-0"}>
        <h2 className="flex min-h-14 flex-col justify-end border-b border-line-strong pb-1.5 text-cap">{c.name}<span className="font-normal text-ink-3">{c.rows.filter((r) => r.level).length} of {c.rows.length} covered</span></h2>
        <ul className="mt-1.5 space-y-1">{c.rows.map((t, y) => <li key={t.id}><button type="button" data-cell={`${x}:${y}`} tabIndex={x + y === 0 ? 0 : -1} onClick={() => open(t.id)} title={t.id} style={fill(t.level)} className="block min-h-11 w-full rounded-sm border border-line px-2 py-1.5 text-left hover:border-line-strong focus-visible:-outline-offset-2">
          <span className="block text-cap [overflow-wrap:anywhere]">{t.name}</span><span className="mt-0.5 flex justify-between gap-1 text-[11px] leading-4 text-ink-2"><span>Level {t.level}</span>{t.alerts > 0 && <span>{plural(t.alerts, "alert")}</span>}</span></button></li>)}</ul>
      </section>)}</div>
    </div>
  );
});
const List = memo(function List({ columns, open, single }: { columns: Column[]; open: (id: string) => void; single: boolean }) {
  return <div className="border-t border-line">{columns.map((c) => <details key={`${c.name}${single}`} open={single} className="group border-b border-line"><summary className="flex min-h-12 list-none items-center gap-2 [&::-webkit-details-marker]:hidden"><ChevronRight size={16} aria-hidden className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" /><span className="flex-1 text-head font-semibold">{c.name}</span><span className="text-cap text-ink-3">{c.rows.filter((r) => r.level).length} of {c.rows.length} covered</span></summary>
    <ul className="pb-3 pl-6">{c.rows.map((t) => <li key={t.id} className="border-t border-line"><button type="button" onClick={() => open(t.id)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left"><span className="min-w-0 flex-1"><span className="block text-label font-medium">{t.name}</span><span className="text-cap text-ink-3"><span className="data">{t.id}</span>{t.alerts > 0 && ` · ${plural(t.alerts, "alert")}`}</span></span><Level n={t.level} /></button></li>)}</ul></details>)}</div>;
});
function Technique({ id, items, alerts, open }: { id: string; items: T[]; alerts: { technique: string; n: number }[]; open: (id: string | null) => void }) {
  const q = useGet<any>(`/intel/attack/${encodeURIComponent(id)}`), t = items.find((x) => x.id === id), parent = id.includes(".") ? items.find((x) => x.id === id.split(".")[0]) : null, subs = items.filter((x) => x.is_subtechnique && x.id.startsWith(`${id}.`)), n = alerts.find((a) => a.technique === id)?.n;
  return (
    <Dialog open wide onClose={() => open(null)} title={t?.name ?? id} description={<span className="flex flex-wrap gap-x-3"><span className="data">{id}</span>{t && <span>{t.tactics.join(", ")}</span>}{n ? <span>Tagged on {plural(n, "alert")}</span> : null}</span>}>
      {parent && <Button small kind="quiet" className="-ml-2.5 mb-2" onClick={() => open(parent.id)}>← {parent.name}</Button>}
      <Load q={q}>{(d) => <>
        <Coverage key={`${id}${d.coverage_id}${d.level}`} d={d} />
        <h3 className="mb-1 mt-6 text-head">About this technique</h3><p className="whitespace-pre-line text-ink-2">{d.description || "No description published."}</p>
        {d.platforms.length > 0 && <p className="mt-3 text-label text-ink-3">Platforms: {d.platforms.join(", ")}</p>}
        {subs.length > 0 && <><h3 className="mb-1 mt-6 text-head">Sub-techniques</h3><ul className="border-t border-line">{subs.map((s) => <li key={s.id} className="border-b border-line"><button type="button" onClick={() => open(s.id)} className="flex min-h-11 w-full items-center gap-3 text-left hover:bg-hover/50"><span className="data w-20 shrink-0 text-ink-3">{s.id}</span><span className="min-w-0 flex-1 text-label font-medium">{s.name}</span><Level n={s.level} /></button></li>)}</ul></>}
        {d.url && <div className="mt-5"><ExternalAddress url={d.url} /></div>}
      </>}</Load>
    </Dialog>
  );
}
function Coverage({ d }: { d: any }) {
  const can = useCan(), toast = useToast(), again = useRefresh(), [level, setLevel] = useState<number>(d.level), [notes, setNotes] = useState<string>(d.notes ?? ""), [error, setError] = useState<Error | null>(null), [busy, setBusy] = useState(false);
  if (!can) return <div className="border-y border-line py-3"><Level n={d.level} />{d.notes && <p className="mt-2 whitespace-pre-line text-ink-2">{d.notes}</p>}</div>;
  async function save() {
    setBusy(true); setError(null);
    try { await api(d.coverage_id ? `/attack-coverage/${d.coverage_id}` : "/attack-coverage", { method: d.coverage_id ? "PATCH" : "POST", body: { ...(d.coverage_id ? {} : { technique_id: d.id }), level, notes: notes || null } }); await again("/intel/attack"); toast(`Coverage saved for ${d.id}`); } catch (e) { setError(e as Error); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4 border-b border-line pb-5">
      <fieldset><legend className="mb-1.5 text-label font-medium">Your coverage</legend><div className="grid gap-2 sm:grid-cols-4">{LEVELS.map((l) => <label key={l.level} className={cx("cursor-pointer rounded-md border px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cyan", level === l.level ? "border-cyan bg-raised" : "border-line-strong hover:bg-hover")}><input type="radio" name="level" className="sr-only" checked={level === l.level} onChange={() => setLevel(l.level)} /><span className="block text-label font-medium">{l.level} {l.name}</span><span className="block text-cap text-ink-3">{l.help}</span></label>)}</div></fieldset>
      <Field label="Notes" help="For example the log source, the rule, and when you last tested it.">{(p) => <Textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      {error && <Notice tone="crit">{error.message}</Notice>}
      <Button kind="primary" type="submit" busy={busy} disabled={level === d.level && notes === (d.notes ?? "")}>Save coverage</Button>
    </form>
  );
}
