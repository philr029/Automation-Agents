"use client";
import { DndContext, PointerSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { GripVertical, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { Button, Demo, Empty, Load, Select, Status, Table } from "@/components/ui";
import { useGet } from "@/lib/api";
import { ago, cx, day, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { IncidentDialog, useIncidentStatus } from "./incident-form";
import { Capped, Filters, INCIDENT_STATUSES, SEVERITIES, SearchBox, useMembers, useUrl, type Incident, type List } from "./shared";

const ACTIVE = "new,investigating,contained";
export function Incidents() {
  const url = useUrl(), router = useRouter(), can = useCan(), who = useMembers(), board = url.get("view") === "board", status = board ? "all" : url.get("status", ACTIVE), sev = url.get("severity"), q = url.get("q"), mine = url.get("assignee");
  const query = useGet<List<Incident>>(`/incidents?limit=500${status === "all" ? "" : `&status=${encodeURIComponent(status)}`}${sev ? `&severity=${encodeURIComponent(sev)}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}${mine ? `&assignee_id=${encodeURIComponent(mine)}` : ""}`, { placeholderData: (p) => p });
  // The dialog reports a save and then closes. One navigation has to cover both, or the second replaces the first.
  const made = useRef<string | null>(null);
  const filtered = !!(sev || q || mine || (!board && status !== ACTIVE));
  const clear = () => url.set({ status: null, severity: null, q: null, assignee: null });
  return (
    <>
      <Filters>
        <SearchBox label="Search incidents" value={q} onChange={(v) => url.set({ q: v })} />
        {!board && <Select aria-label="Status" className="w-40 max-sm:w-[calc(50%-4px)]" value={status} onChange={(e) => url.set({ status: e.target.value === ACTIVE ? null : e.target.value })} options={[{ value: ACTIVE, label: "All active" }, ...INCIDENT_STATUSES, { value: "all", label: "All statuses" }]} />}
        <Select aria-label="Severity" className="w-40 max-sm:w-[calc(50%-4px)]" value={sev} blank="All severities" onChange={(e) => url.set({ severity: e.target.value })} options={SEVERITIES} />
        <Select aria-label="Assignee" className="w-40 max-sm:w-[calc(50%-4px)]" value={mine} blank="Anyone" onChange={(e) => url.set({ assignee: e.target.value })} options={who.options} />
        {filtered && <Button kind="quiet" onClick={clear}>Clear filters</Button>}
        <div role="group" aria-label="View" className="flex rounded-md border border-line-strong p-0.5 sm:ml-auto">{(["list", "board"] as const).map((v) => <button key={v} type="button" aria-pressed={board === (v === "board")} onClick={() => url.set({ view: v === "board" ? v : null, status: null })} className={cx("h-7 rounded-sm px-3 text-label pointer-coarse:h-10", board === (v === "board") ? "bg-hover font-medium" : "text-ink-3 hover:text-ink")}>{words(v)}</button>)}</div>
      </Filters>
      <Load q={query} rows={7}>{(d) => <>{board ? <Board items={d.items} /> : <Table label="Incidents" rows={d.items} href={(i) => `/soc/incidents/${i.id}`} cols={[
        { key: "title", label: "Incident", render: (i) => <><span className="data mr-2 font-normal text-ink-3">{i.reference}</span>{i.title}{i.is_demo && <span className="ml-2"><Demo /></span>}<span className="mt-1 flex gap-4 md:hidden"><Status value={i.severity} /><Status value={i.status} /></span></> },
        { key: "status", label: "Status", hide: "md", render: (i) => <Status value={i.status} /> }, { key: "severity", label: "Severity", hide: "md", render: (i) => <Status value={i.severity} /> },
        { key: "priority", label: "Priority", hide: "lg", className: "whitespace-nowrap text-label text-ink-2", render: (i) => words(i.priority) }, { key: "assignee_id", label: "Assignee", hide: "lg", className: "text-label text-ink-2", render: (i) => who.name(i.assignee_id) },
        { key: "detected_at", label: "Detected", hide: "sm", className: "whitespace-nowrap text-label text-ink-2", render: (i) => <span title={day(i.detected_at)}>{ago(i.detected_at)}</span> },
      ]} empty={filtered ? <Empty title="No incidents match these filters" action={<Button onClick={clear}>Clear filters</Button>} /> : <Empty title="No active incidents" action={can && <Button icon={Plus} onClick={() => url.set({ new: "1" })}>Create an incident</Button>}>Create one here, or escalate an alert to start with its evidence. Resolved and closed incidents are under All statuses.</Empty>} />}<Capped shown={d.items.length} total={d.total} what="incidents" /></>}</Load>
      <IncidentDialog open={can && url.get("new") === "1"} onClose={() => { const id = made.current; made.current = null; if (id) router.push(`/soc/incidents/${id}`); else url.set({ new: null }); }} onSaved={(i) => { made.current = i.id; }} />
    </>
  );
}

function Board({ items }: { items: Incident[] }) {
  const s = useIncidentStatus(), can = useCan(), who = useMembers();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }));
  return (
    <DndContext id="incidents" sensors={sensors} collisionDetection={pointerWithin} onDragEnd={(e) => { const i = items.find((x) => x.id === e.active.id); if (i && e.over) void s.change(i, String(e.over.id)); }}>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" tabIndex={0} role="region" aria-label="Incident board"><div className="grid min-w-[1060px] grid-cols-5 border-t border-line">{INCIDENT_STATUSES.map((st) => <Column key={st} status={st} items={items.filter((i) => s.statusOf(i) === st)} render={(i) => <Item key={i.id} i={i} can={can} who={who.name(i.assignee_id)} onMove={(to) => void s.change(i, to)} />} />)}</div></div>
      {s.dialog}
    </DndContext>
  );
}
function Column({ status, items, render }: { status: string; items: Incident[]; render: (i: Incident) => React.ReactNode }) {
  const d = useDroppable({ id: status });
  return <section ref={d.setNodeRef} aria-label={words(status)} className={cx("min-h-72 min-w-0 border-line px-3 pb-6 first:pl-0 [&:not(:first-child)]:border-l", d.isOver && "bg-hover/50")}><h2 className="flex h-11 items-center justify-between text-head"><Status value={status} /><span className="text-label font-normal text-ink-3 tabular-nums">{items.length}</span></h2>{items.length ? <ul>{items.map(render)}</ul> : <p className="border-t border-line pt-3 text-cap text-ink-3">None</p>}</section>;
}
function Item({ i, can, who, onMove }: { i: Incident; can: boolean; who: string; onMove: (to: string) => void }) {
  const d = useDraggable({ id: i.id, disabled: !can });
  return (
    <li ref={d.setNodeRef} style={d.transform ? { transform: `translate3d(${d.transform.x}px,${d.transform.y}px,0)` } : undefined} className={cx("border-t border-line py-3", d.isDragging && "relative z-30 rounded-md bg-raised px-2 opacity-95")}>
      <div className="flex items-start gap-1"><div className="min-w-0 flex-1"><p className="data text-ink-3">{i.reference}</p><Link href={`/soc/incidents/${i.id}`} className="text-label font-medium hover:underline [overflow-wrap:anywhere]">{i.title}</Link></div>{can && <span ref={d.setActivatorNodeRef} {...d.listeners} aria-hidden title="Drag to another status" className="grid size-7 shrink-0 cursor-grab touch-none place-items-center text-ink-3 hover:text-ink pointer-coarse:size-11"><GripVertical size={15} /></span>}</div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-cap text-ink-3"><Status value={i.severity} /><span>{words(i.priority).slice(0, 2)}</span><span className="truncate">{who}</span>{i.is_demo && <Demo />}</p>
      {can && <Select aria-label={`Status of ${i.reference}`} className="mt-2" value={i.status} onChange={(e) => onMove(e.target.value)} options={INCIDENT_STATUSES} />}
    </li>
  );
}
