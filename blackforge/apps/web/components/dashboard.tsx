"use client";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { toolMeta } from "@blackforge/toolkit/meta";
import { Check, GripVertical, LayoutDashboard, Plus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, useGet, useRefresh, useSend } from "@/lib/api";
import { ago, bytes, cx, day, num, overdue, plural, time, words } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { Bars, SEVERITY, Segments, TimeChart } from "./charts";
import { Bar, Button, Demo, IconButton, LinkButton, Load, Menu, Notice, Page, Select, Status, Strip, useToast } from "./ui";

type D = Record<string, any>;
type Size = "s" | "m" | "l";
interface W { id: string; title: string; size: Size; href?: string; render: (d: D) => ReactNode }
const span: Record<Size, string> = { s: "xl:col-span-4", m: "xl:col-span-6", l: "xl:col-span-12" };
const wk = (v: string) => new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const None = ({ children }: { children: ReactNode }) => <p className="py-3 text-label text-ink-3">{children}</p>;

/** One line per record: a bounded list, not a card. */
function Rows({ items, empty }: { items: { key: string; href?: string; title: ReactNode; meta?: ReactNode; side?: ReactNode; demo?: boolean }[]; empty: ReactNode }) {
  if (!items.length) return <None>{empty}</None>;
  return <ul>{items.map((i) => <li key={i.key} className={cx("relative flex items-center gap-4 border-b border-line py-2.5 last:border-0", i.href && "hover:bg-hover/50")}><div className="min-w-0 flex-1"><p className="truncate text-label font-medium">{i.href ? <Link href={i.href} className="after:absolute after:inset-0">{i.title}</Link> : i.title}</p>{i.meta && <p className="truncate text-cap text-ink-3">{i.meta}</p>}</div>{i.demo && <Demo />}{i.side}</li>)}</ul>;
}
const Tools = () => { const q = useGet<{ favourites: string[]; recent: string[] }>("/tools"); return <Load q={q} rows={3}>{(t) => <Rows empty={<>Tools you use or star appear here. <Link href="/toolkit" className="text-cyan underline">Open the toolkit</Link></>} items={[...new Set([...t.favourites, ...t.recent])].slice(0, 7).flatMap((s) => { const m = toolMeta.find((x) => x.slug === s); return m ? [{ key: m.slug, href: `/toolkit/${m.slug}`, title: m.name, meta: m.summary, side: t.favourites.includes(s) ? <span className="text-cap text-ink-3">Starred</span> : null }] : []; })} />}</Load>; };
const Learning = () => { const q = useGet<any>("/learn/summary"); return <Load q={q} rows={3}>{(s) => <div className="space-y-4 py-2"><p className="text-label text-ink-2"><span className="figure mr-2 text-ink">{num(s.xp)}</span>XP · {s.streak}-day streak</p><p className="text-label text-ink-2">{plural(s.totals.lessons, "lesson")} complete, {plural(s.totals.labs, "lab")} passed, {plural(s.totals.cards_due, "flashcard")} due</p>{s.continue ? <LinkButton small href={`/academy/${s.continue.path_slug}/${s.continue.lesson_slug}`}>Continue {s.continue.title}</LinkButton> : <LinkButton small href="/academy">Choose a path</LinkButton>}</div>}</Load>; };
const Meter = ({ label, used, of, value, max }: { label: string; used: string; of: string; value: number; max: number }) => <div><p className="mb-1.5 flex justify-between text-label"><span className="text-ink-2">{label}</span><span className="tabular-nums">{used} <span className="text-ink-3">of {of}</span></span></p><Bar label={label} value={value} max={max} tone={value / max > 0.85 ? "warn" : "cyan"} /></div>;
const Usage = () => { const q = useGet<any>("/usage"), ai = useGet<any>("/ai/status"); return <Load q={q} rows={3}>{(u) => <div className="space-y-4 py-2"><Meter label="File storage" used={bytes(u.storage_bytes)} of={bytes(u.storage_quota_bytes)} value={u.storage_bytes} max={u.storage_quota_bytes} />{ai.data && <Meter label="Forge AI this month" used={`$${ai.data.spent_usd.toFixed(2)}`} of={`$${Number(ai.data.monthly_budget_usd).toFixed(2)}`} value={ai.data.spent_usd} max={Number(ai.data.monthly_budget_usd) || 1} />}</div>}</Load>; };

const WIDGETS: W[] = [
  { id: "findings_time", title: "Findings recorded each week", size: "m", href: "/findings", render: (d) => <TimeChart title="Findings recorded each week, by severity" data={d.findings_over_time} x="week" format={wk} series={[...SEVERITY].reverse()} /> },
  { id: "attention", title: "Needs attention", size: "m", render: (d) => <Rows empty="Nothing is overdue or waiting for you." items={[
    ...d.findings.filter((f: D) => overdue(f.due_on)).map((f: D) => ({ key: f.id, href: `/findings/${f.id}`, title: f.title, meta: `Overdue since ${day(f.due_on)}`, side: <Status value={f.severity} />, demo: f.is_demo })),
    ...d.alerts.slice(0, 3).map((a: D) => ({ key: a.id, href: `/soc/alerts/${a.id}`, title: a.title, meta: `Alert · ${ago(a.last_seen)}`, side: <Status value={a.severity} />, demo: a.is_demo })),
    ...d.tasks.filter((t: D) => overdue(t.due_on)).map((t: D) => ({ key: t.id, href: "/engagements?tab=board", title: t.title, meta: `Task due ${day(t.due_on)}`, side: <Status tone="warn">Overdue</Status>, demo: t.is_demo })),
  ].slice(0, 6)} /> },
  { id: "posture", title: "Outstanding findings", size: "m", href: "/findings", render: (d) => <TimeChart kind="line" title="Outstanding and remediated findings" data={d.outstanding_over_time} x="week" format={wk} series={[{ key: "outstanding", label: "Outstanding", color: "var(--bf-chart-5)" }, { key: "remediated", label: "Remediated in total", color: "var(--bf-chart-3)" }]} /> },
  { id: "severity", title: "Open findings by severity", size: "s", href: "/findings", render: (d) => { const by = Object.fromEntries(d.findings_by_severity.map((r: D) => [r.severity, r.open])); const items = [["critical", "var(--bf-chart-5)"], ["high", "var(--bf-chart-4)"], ["medium", "var(--bf-chart-2)"], ["low", "var(--bf-chart-1)"], ["info", "var(--bf-text-3)"]].map(([name, color]) => ({ name, color, value: by[name] ?? 0 })); return items.some((i) => i.value) ? <div className="py-2"><Segments label="Open findings by severity" data={items} /></div> : <None>No open findings.</None>; } },
  { id: "incidents", title: "Active incidents", size: "m", href: "/soc?tab=incidents", render: (d) => <Rows empty="No active incidents." items={d.incidents.map((i: D) => ({ key: i.id, href: `/soc/incidents/${i.id}`, title: i.title, meta: `${i.reference} · ${words(i.priority)} · detected ${ago(i.detected_at)}`, side: <Status value={i.status} />, demo: i.is_demo }))} /> },
  { id: "alerts", title: "New alerts", size: "m", href: "/soc", render: (d) => <Rows empty={<>No new alerts. <Link href="/soc?tab=logs&new=1" className="text-cyan underline">Import logs</Link> to look for suspicious activity.</>} items={d.alerts.slice(0, 5).map((a: D) => ({ key: a.id, href: `/soc/alerts/${a.id}`, title: a.title, meta: `${words(a.confidence)} confidence · ${ago(a.last_seen)}`, side: <Status value={a.severity} />, demo: a.is_demo }))} /> },
  { id: "categories", title: "Incidents by category", size: "s", href: "/soc?tab=incidents", render: (d) => d.incident_categories.length ? <div className="py-2"><Bars data={d.incident_categories.map((r: D) => ({ name: r.category, value: r.n }))} /></div> : <None>No incidents recorded.</None> },
  { id: "inc_status", title: "Incident status", size: "s", href: "/soc?tab=incidents", render: (d) => d.incident_status.length ? <div className="py-2"><Bars data={d.incident_status.map((r: D) => ({ name: r.status, value: r.n }))} /></div> : <None>No incidents recorded.</None> },
  { id: "remediation", title: "Remediation progress", size: "s", href: "/findings", render: (d) => { const total = d.remediation.reduce((a: number, r: D) => a + (r.status === "false_positive" ? 0 : r.n), 0), done = d.remediation.filter((r: D) => ["remediated", "closed"].includes(r.status)).reduce((a: number, r: D) => a + r.n, 0); return total ? <div className="space-y-4 py-2"><p><span className="figure">{Math.round((done / total) * 100)}%</span><span className="ml-2 text-label text-ink-2">{done} of {plural(total, "finding")} fixed or closed</span></p><Bar label="Remediation progress" value={done} max={total} tone="good" /><Bars data={d.remediation.map((r: D) => ({ name: r.status, value: r.n }))} /></div> : <None>No findings recorded.</None>; } },
  { id: "tasks", title: "Tasks", size: "s", href: "/engagements?tab=board", render: (d) => <Rows empty="No open tasks." items={d.tasks.map((t: D) => ({ key: t.id, href: "/engagements?tab=board", title: t.title, meta: t.due_on ? `Due ${day(t.due_on)}` : "No due date", side: overdue(t.due_on) ? <Status tone="warn">Overdue</Status> : <Status value={t.status} />, demo: t.is_demo }))} /> },
  { id: "traffic", title: "Latest packet capture", size: "m", href: "/network", render: (d) => { const t = d.traffic[0]; return t?.timeline?.length ? <><p className="mb-2 text-cap text-ink-3">{t.name} · bytes in each {t.bucket_seconds < 1 ? `${Math.round(t.bucket_seconds * 1000)} ms` : `${Number(t.bucket_seconds.toFixed(1))} s`}</p><TimeChart kind="area" height={180} title="Traffic volume" data={t.timeline} x="start" format={(v) => new Date(v).toLocaleTimeString("en-GB")} series={[{ key: "bytes", label: "Bytes", color: "var(--bf-chart-1)" }]} unit=" bytes" /></> : <None>No captures yet. <Link href="/network?new=1" className="text-cyan underline">Upload one</Link></None>; } },
  { id: "intel", title: "Latest advisories", size: "m", href: "/intel", render: (d) => <Rows empty={<>No advisories yet. <Link href="/intel?tab=sources" className="text-cyan underline">Turn on a source</Link></>} items={d.advisories.map((a: D) => ({ key: a.id, href: `/intel/${a.id}`, title: a.title, meta: `${a.external_id} · ${words(a.source)} · ${day(a.published_at)}`, side: a.known_exploited ? <Status tone="crit">Exploited</Status> : a.severity ? <Status value={a.severity} /> : null }))} /> },
  { id: "learning", title: "Learning", size: "s", href: "/academy", render: () => <Learning /> },
  { id: "tools", title: "Your tools", size: "s", href: "/toolkit", render: () => <Tools /> },
  { id: "activity", title: "Recent activity", size: "m", href: "/settings?tab=audit", render: (d) => <Rows empty="Nothing has happened yet." items={d.activity.map((a: D) => ({ key: String(a.id), title: words(String(a.action).replace(/\./g, " ")), meta: `${a.actor} · ${ago(a.created_at)}` }))} /> },
  { id: "health", title: "Services", size: "s", href: "/automation?tab=health", render: (d) => <Rows empty={<>No checks have run yet. <Link href="/automation?tab=health" className="text-cyan underline">Run a health check</Link></>} items={[...d.integrations.map((i: D) => ({ key: i.key, title: words(i.key), meta: i.last_checked_at ? `Checked ${ago(i.last_checked_at)}` : "Not checked yet", side: <Status value={i.status} /> })), ...d.feeds.filter((f: D) => f.enabled).map((f: D) => ({ key: f.source, title: f.name, meta: f.last_success_at ? `Updated ${ago(f.last_success_at)}` : "No successful update yet", side: <Status tone={f.last_error ? "warn" : f.last_success_at ? "good" : "none"}>{f.last_error ? "Last update failed" : f.last_success_at ? "Up to date" : "Waiting"}</Status> }))]} /> },
  { id: "jobs", title: "Background jobs, last 7 days", size: "s", href: "/automation?tab=jobs", render: (d) => <Rows empty="No jobs in the last week." items={d.jobs.map((j: D) => ({ key: j.kind + j.status, title: words(j.kind), meta: plural(j.n, "job"), side: <Status value={j.status} /> }))} /> },
  { id: "reports", title: "Recent reports", size: "s", href: "/reports", render: (d) => <Rows empty="No reports yet." items={d.reports.map((r: D) => ({ key: r.id, href: "/reports", title: r.title, meta: `${words(r.format)} · ${time(r.created_at)}`, side: <Status value={r.status} /> }))} /> },
  { id: "usage", title: "Usage", size: "s", href: "/settings?tab=usage", render: () => <Usage /> },
];
const byId = Object.fromEntries(WIDGETS.map((w) => [w.id, w]));
const DEFAULT = ["findings_time", "attention", "incidents", "alerts", "severity", "remediation", "tasks", "posture", "traffic", "learning", "tools", "health", "intel", "activity"].map((id) => ({ id, size: byId[id].size }));

function Cell({ w, size, editing, d, onRemove, onSize, onStep }: { w: W; size: Size; editing: boolean; d: D; onStep: (by: number) => void; onRemove: () => void; onSize: (s: Size) => void }) {
  const s = useSortable({ id: w.id, disabled: !editing });
  return (
    <section ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }} aria-label={w.title} className={cx("min-w-0 border-t border-line pb-6 md:col-span-1", size === "l" && "md:col-span-2", span[size], s.isDragging && "z-10 rounded-md bg-raised opacity-90", editing && "outline-1 -outline-offset-1 outline-dashed outline-line-strong")}>
      <header className={cx("flex min-h-12 items-center gap-2", editing && "px-2")}>
        {editing && <button type="button" ref={s.setActivatorNodeRef} {...s.attributes} {...s.listeners} onKeyDown={(e) => { const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); onStep(by); } }} aria-label={`Move ${w.title}`} className="grid size-8 cursor-grab touch-none place-items-center rounded-md text-ink-3 hover:bg-hover pointer-coarse:size-11"><GripVertical size={16} /></button>}
        <h2 className="min-w-0 flex-1 truncate text-head">{w.title}</h2>
        {editing ? <><Select aria-label={`Width of ${w.title}`} value={size} onChange={(e) => onSize(e.target.value as Size)} options={[{ value: "s", label: "Third" }, { value: "m", label: "Half" }, { value: "l", label: "Full" }]} className="w-24" /><IconButton icon={X} label={`Remove ${w.title}`} onClick={onRemove} /></> : w.href && <Link href={w.href} aria-label={`Open ${w.title}`} className="inline-flex min-h-8 items-center px-1 text-label text-ink-3 hover:text-ink">Open</Link>}
      </header>
      <div className={editing ? "pointer-events-none px-2" : ""} inert={editing}>{w.render(d)}</div>
    </section>
  );
}
export function Dashboard() {
  const me = useMe(), can = useCan(), refresh = useRefresh(), toast = useToast();
  const [days, setDays] = useState("90"); const q = useGet<D>(`/dashboard?days=${days}`, { refetchInterval: 60_000, placeholderData: (p: D | undefined) => p });
  const [editing, setEditing] = useState(false), [list, setList] = useState<{ id: string; size: Size }[]>(DEFAULT);
  const saved = q.data?.layout?.widgets; useEffect(() => { if (!editing) setList(saved ? saved.filter((w: D) => byId[w.id]) : DEFAULT); }, [saved, editing]);
  const [said, setSaid] = useState("");
  const step = (id: string, by: number) => { const i = list.findIndex((l) => l.id === id), to = i + by; if (to < 0 || to >= list.length) return; setList(arrayMove(list, i, to)); setSaid(`${byId[id].title} is now ${to + 1} of ${list.length}`); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[aria-label="Move ${byId[id].title}"]`)?.focus()); };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const move = (e: DragEndEvent) => { if (e.over && e.active.id !== e.over.id) setList((l) => arrayMove(l, l.findIndex((x) => x.id === e.active.id), l.findIndex((x) => x.id === e.over!.id))); };
  const save = async () => { try { await api("/dashboard/layout", { method: "PUT", body: { widgets: list } }); await refresh("/dashboard"); setEditing(false); toast("Layout saved"); } catch (e) { toast((e as Error).message, "crit"); } };
  const demo = useSend("DELETE", "/demo", { refresh: ["/"], onSuccess: () => toast("Demonstration data removed") }), load = useSend("POST", "/demo", { refresh: ["/"], onSuccess: () => toast("Demonstration data added. Sample logs are being processed.") });
  const missing = useMemo(() => WIDGETS.filter((w) => !list.some((l) => l.id === w.id)), [list]);
  const empty = q.data && !q.data.contains_demo && !q.data.activity.some((a: D) => a.entity_type && a.entity_type !== "organisations");
  const first = me.display_name?.split(" ")[0];
  return (
    <Page title="Command centre" sub={`${first ? `${first}, here` : "Here"} is where things stand as of ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}.`} actions={editing
      ? <>{missing.length > 0 && <Menu trigger={<Button icon={Plus}>Add widget</Button>} items={missing.map((w) => ({ label: w.title, onSelect: () => setList((l) => [...l, { id: w.id, size: w.size }]) }))} />}<Button kind="quiet" onClick={() => setList(DEFAULT)}>Reset</Button><Button onClick={() => setEditing(false)}>Cancel</Button><Button kind="primary" icon={Check} onClick={() => void save()}>Save layout</Button></>
      : <><Select aria-label="Period" value={days} onChange={(e) => setDays(e.target.value)} options={[{ value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "180", label: "Last 6 months" }, { value: "365", label: "Last year" }]} className="w-40" /><Button icon={LayoutDashboard} onClick={() => setEditing(true)}>Edit layout</Button>{can && <LinkButton kind="primary" icon={Plus} href="/soc?tab=incidents&new=1">New incident</LinkButton>}</>}>
      <Load q={q} rows={10}>{(d) => <>
        {d.contains_demo && <Notice title="You’re looking at demonstration data" action={me.role === "owner" || me.role === "admin" ? <Button small busy={demo.isPending} onClick={() => demo.mutate(undefined)}>Remove demo data</Button> : undefined}>Records marked Demo describe a fictional organisation. Removing them leaves your own records alone.</Notice>}
        {empty && <Notice title="Your workspace is empty" action={(me.role === "owner" || me.role === "admin") && <Button small busy={load.isPending} onClick={() => load.mutate({})}>Add demonstration data</Button>}>Start with an <Link href="/engagements?new=1" className="text-cyan underline">engagement</Link>, <Link href="/soc?tab=logs&new=1" className="text-cyan underline">import logs</Link>, or explore with labelled demonstration records you can remove later.</Notice>}
        <div className="mb-7 mt-4"><Strip items={[
          { label: "Open findings", value: d.figures.open_findings, note: `${d.figures.serious_findings} critical or high`, href: "/findings?status=open,in_progress", tone: d.figures.serious_findings ? "crit" : undefined },
          { label: "Past their due date", value: d.figures.overdue, note: "Findings not yet fixed", href: "/findings?due=overdue", tone: d.figures.overdue ? "warn" : undefined },
          { label: "Active incidents", value: d.figures.open_incidents, note: "Not yet resolved", href: "/soc?tab=incidents" },
          { label: "New alerts", value: d.figures.new_alerts, note: "Waiting for triage", href: "/soc" },
          { label: "Evidence held", value: d.figures.evidence, note: d.figures.evidence_mismatch ? `${d.figures.evidence_mismatch} failed verification` : "No integrity failures recorded", href: "/forensics?tab=evidence", tone: d.figures.evidence_mismatch ? "crit" : undefined },
        ]} /></div>
        <p role="status" className="sr-only">{said}</p><DndContext id="dash" sensors={sensors} collisionDetection={closestCenter} onDragEnd={move} accessibility={{ screenReaderInstructions: { draggable: "Use the arrow keys to move this one place earlier or later." } }}><SortableContext items={list.map((l) => l.id)} strategy={rectSortingStrategy}><div className="grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-2 xl:grid-cols-12">{list.map((l) => <Cell key={l.id} onStep={(by) => step(l.id, by)} w={byId[l.id]} size={l.size} editing={editing} d={d} onRemove={() => setList((x) => x.filter((y) => y.id !== l.id))} onSize={(size) => setList((x) => x.map((y) => (y.id === l.id ? { ...y, size } : y)))} />)}</div></SortableContext></DndContext>
      </>}</Load>
    </Page>
  );
}
