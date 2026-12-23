"use client";
import { DndContext, DragOverlay, KeyboardSensor, MeasuringStrategy, PointerSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent, type KeyboardCoordinateGetter } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowRight, ArrowUp, GripVertical, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { api, useGet, useRefresh } from "@/lib/api";
import { cx, day, num, overdue, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { DeleteDialog, RecordDialog, type F } from "../record-form";
import { Demo, Empty, IconButton, Load, Menu, Select, Status, useToast } from "../ui";
import { list, named, useFilter, type Row } from "./fields";
import { COLUMNS, place, type Placed } from "./order";

interface Task extends Row { id: string; title: string; status: string; position: number }
type Cols = Record<string, string[]>;
const PATH = list("/tasks"), columnId = (s: string) => `column-${s}`;
const find = (cols: Cols, id: string) => COLUMNS.find((s) => cols[s].includes(id));
const shift = (cols: Cols, id: string, to: string, index: number): Cols => { const from = find(cols, id)!; const next = { ...cols, [from]: cols[from].filter((x) => x !== id) }; next[to] = [...next[to].slice(0, index), id, ...next[to].slice(index)]; return next; };

export function Board({ adding, setAdding }: { adding: boolean; setAdding: (o: boolean) => void }) {
  const q = useGet<{ items: Task[]; total: number }>(PATH), projects = useGet<{ items: Row[] }>(list("/projects")), engagements = useGet<{ items: Row[] }>(list("/engagements"));
  const [project, setProject] = useFilter("project"), [engagement, setEngagement] = useFilter("engagement"); const [edit, setEdit] = useState<Task | null>(null), [gone, setGone] = useState<Task | null>(null); const write = useCan();
  const eng = useMemo(() => Object.fromEntries((engagements.data?.items ?? []).map((e) => [e.id, e])), [engagements.data]);
  const shown = (t: Task) => (!engagement || t.engagement_id === engagement) && (!project || t.project_id === project || eng[t.engagement_id]?.project_id === project);
  const fields: F[] = [
    { name: "title", label: "Task", required: true }, { name: "status", label: "Column", type: "select", options: [...COLUMNS], half: true }, { name: "priority", label: "Priority", type: "select", options: ["high", "medium", "low"], default: "medium", half: true },
    { name: "due_on", label: "Due", type: "date", half: true }, { name: "project_id", label: "Project", type: "select", options: named(projects.data?.items), blank: "No project", default: project || undefined, half: true },
    { name: "engagement_id", label: "Engagement", type: "select", options: named(engagements.data?.items), blank: "No engagement", default: engagement || undefined }, { name: "description", label: "Detail", type: "textarea" },
  ];
  return (
    <>
      <div className="mb-3 grid gap-2 sm:flex sm:flex-wrap"><Select aria-label="Project" className="sm:w-60" value={project} onChange={(e) => setProject(e.target.value || null)} blank="Any project" options={named(projects.data?.items)} /><Select aria-label="Engagement" className="sm:w-72" value={engagement} onChange={(e) => setEngagement(e.target.value || null)} blank="Any engagement" options={named(engagements.data?.items)} /></div>
      <Load q={q}>{({ items, total }) => !items.length ? <Empty title="No tasks yet">Add the first task. Tasks can belong to a project, an engagement, or neither.</Empty>
        : <><Columns tasks={items} shown={shown} eng={eng} onEdit={setEdit} onDelete={setGone} />{total > items.length && <p className="pt-4 text-label text-ink-3">Showing {num(items.length)} of {num(total)} tasks. Delete finished tasks to bring the rest onto the board.</p>}</>}</Load>
      <RecordDialog open={adding || !!edit} onClose={() => { if (edit) setEdit(null); else setAdding(false); }} title={edit ? "Edit task" : "New task"} path="/tasks" record={edit} fields={fields} refresh={["/tasks"]} submit={edit ? undefined : "Create task"} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/tasks/${gone.id}`} what="task" refresh={["/tasks"]}><p><strong className="text-ink">{gone.title}</strong></p><p>This can’t be undone.</p></DeleteDialog>}
    </>
  );
}

function Columns({ tasks, shown, eng, onEdit, onDelete }: { tasks: Task[]; shown: (t: Task) => boolean; eng: Record<string, Row>; onEdit: (t: Task) => void; onDelete: (t: Task) => void }) {
  const write = useCan(), remove = useCan("records.delete"), qc = useQueryClient(), refresh = useRefresh(), toast = useToast();
  const byId = useMemo(() => Object.fromEntries(tasks.map((t) => [t.id, t])), [tasks]);
  const saved = Object.fromEntries(COLUMNS.map((s) => [s, tasks.filter((t) => t.status === s && shown(t)).sort((a, b) => a.position - b.position).map((t) => t.id)])) as Cols;
  // While a task is being moved the columns come from here. The ref lets the keyboard handler read the latest layout.
  const [draft, setDraft] = useState<Cols | null>(null), live = useRef<Cols>(saved), [active, setActive] = useState<string | null>(null), byKey = useRef(false), [said, say] = useState(""); const queue = useRef<Promise<unknown>>(Promise.resolve());
  const cols = draft ?? saved; if (!draft) live.current = saved;
  const update = (c: Cols) => { live.current = c; setDraft(c); };
  const where = (c: Cols, id: string) => { const s = find(c, id)!; return `${byId[id]?.title}: ${words(s)}, position ${c[s].indexOf(id) + 1} of ${c[s].length}`; };
  // A task that changes column is drawn afresh, which drops focus. Put it back on the same task.
  const refocus = (id: string) => setTimeout(() => document.getElementById(`task-${id}`)?.focus(), 60);
  const stop = () => { setDraft(null); setActive(null); byKey.current = false; };

  function commit(id: string, c: Cols) {
    const status = find(c, id)!, at = c[status].indexOf(id), dragged = !!active && !byKey.current; stop(); if (!dragged) refocus(id);
    if (saved[status].indexOf(id) === at) return;
    const current = qc.getQueryData<{ items: Task[]; total: number }>([PATH])?.items ?? tasks, changes = place(current, id, status, c[status][at - 1], c[status][at + 1]);
    const patch = new Map<string, Placed>(changes.map((p) => [p.id, p]));
    void qc.cancelQueries({ queryKey: [PATH] });
    qc.setQueryData<{ items: Task[]; total: number }>([PATH], (d) => d && { ...d, items: d.items.map((t) => (patch.has(t.id) ? { ...t, ...patch.get(t.id)! } : t)) });
    say(`Moved. ${where(c, id)}`);
    // Moves are written one after another, so a quick second move cannot overtake the first.
    queue.current = queue.current.then(() => Promise.all(changes.map((p) => api(`/tasks/${p.id}`, { method: "PATCH", body: p.id === id ? { status: p.status, position: p.position } : { position: p.position } }))))
      .catch((e: Error) => { toast(`The move was not saved. ${e.message}`, "crit"); say("The move was not saved."); }).finally(() => void refresh("/tasks", "/dashboard"));
  }
  const nudge = (id: string, by: number) => { const s = find(saved, id)!, i = saved[s].indexOf(id); commit(id, { ...saved, [s]: arrayMove(saved[s], i, i + by) }); };

  const coordinates: KeyboardCoordinateGetter = (e, { context: { active: a, droppableRects }, currentCoordinates }) => {
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.code]; if (!step || !a) return; e.preventDefault();
    const id = String(a.id), c = live.current, from = find(c, id); if (!from) return; const i = c[from].indexOf(id);
    const to = COLUMNS[COLUMNS.indexOf(from) + step[0]], at = step[0] ? Math.min(i, c[to]?.length ?? 0) : i + step[1]; if (!to || at < 0 || at > c[to].length - (step[0] ? 0 : 1)) return currentCoordinates;
    const rect = droppableRects.get(c[to][at] ?? columnId(to)), next = shift(c, id, to, at); update(next); say(where(next, id));
    return rect ? { x: rect.left, y: rect.top } : currentCoordinates;
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: coordinates }));
  // The keyboard moves the task itself. For a pointer, the card under it wins, then the column under it.
  const collide: CollisionDetection = (args) => { if (byKey.current) return [{ id: args.active.id }]; const hit = pointerWithin(args); if (!hit.length) return closestCenter(args); const cards = hit.filter((h) => !String(h.id).startsWith("column-")); return cards.length ? cards : hit; };
  const target = (over: string) => (over.startsWith("column-") ? over.slice(7) : find(live.current, over));
  function onOver({ active: a, over }: DragOverEvent) {
    if (byKey.current || !over) return; const id = String(a.id), o = String(over.id), to = target(o); if (!to || to === find(live.current, id)) return;
    update(shift(live.current, id, to, o.startsWith("column-") ? live.current[to].length : live.current[to].indexOf(o)));
  }
  function onEnd({ active: a, over }: DragEndEvent) {
    const id = String(a.id); if (!byKey.current && !over) return stop(); let c = live.current; const s = find(c, id)!;
    if (!byKey.current && over && over.id !== id) { const o = String(over.id), to = o.startsWith("column-") ? c[s].length - 1 : c[s].indexOf(o); if (to >= 0) c = { ...c, [s]: arrayMove(c[s], c[s].indexOf(id), to) }; }
    commit(id, c);
  }
  const card = (id: string, handle?: ReactNode) => { const t = byId[id]; const s = t.status, i = saved[s].indexOf(id); return (
    <div className="flex items-start gap-1 py-2.5">
      {handle}
      <div className="min-w-0 flex-1 py-0.5"><p className="text-label font-medium [overflow-wrap:anywhere]">{write ? <button type="button" className="text-left hover:underline" onClick={() => onEdit(t)}>{t.title}</button> : t.title}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-cap text-ink-3">{t.priority === "high" && <Status tone="warn">High priority</Status>}{t.due_on && <span className={cx(t.status !== "done" && overdue(t.due_on) && "text-warn")}>{t.status !== "done" && overdue(t.due_on) ? "Overdue since" : "Due"} {day(t.due_on)}</span>}{t.is_demo && <Demo />}</p>
        <p className="mt-0.5 text-cap">{t.finding_id ? <Link className="text-cyan underline underline-offset-2" href={`/findings/${t.finding_id}`}>Open finding</Link> : t.incident_id ? <Link className="text-cyan underline underline-offset-2" href={`/soc/incidents/${t.incident_id}`}>Open incident</Link> : t.engagement_id && eng[t.engagement_id] ? <Link className="text-cyan underline underline-offset-2 [overflow-wrap:anywhere]" href={`/engagements/${t.engagement_id}`}>{eng[t.engagement_id].name}</Link> : null}</p></div>
      {write && <Menu trigger={<IconButton small icon={MoreHorizontal} label={`Move or change ${t.title}`} />} items={[...COLUMNS.filter((x) => x !== s).map((x) => ({ label: `Move to ${words(x).toLowerCase()}`, icon: ArrowRight, onSelect: () => commit(id, shift(saved, id, x, saved[x].length)) })),
        i > 0 && { label: "Move up", icon: ArrowUp, onSelect: () => nudge(id, -1) }, i < saved[s].length - 1 && { label: "Move down", icon: ArrowDown, onSelect: () => nudge(id, 1) }, { label: "Edit", icon: Pencil, onSelect: () => onEdit(t) }, remove && { label: "Delete", icon: Trash2, danger: true, onSelect: () => onDelete(t) }]} />}
    </div>); };
  return (
    <DndContext sensors={sensors} collisionDetection={collide} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={({ active: a, activatorEvent }) => { byKey.current = activatorEvent instanceof KeyboardEvent; setActive(String(a.id)); update(saved); say(`Picked up ${where(saved, String(a.id))}`); }}
      onDragOver={onOver} onDragEnd={onEnd} onDragCancel={({ active: a }) => { if (byKey.current) refocus(String(a.id)); stop(); say("Move cancelled."); }}
      accessibility={{ announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined }, screenReaderInstructions: { draggable: "Press space to pick up the task, arrow keys to move it within or between columns, space to drop it, or escape to cancel." } }}>
      <p className="sr-only" role="status">{said}</p>
      <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-4">{COLUMNS.map((s) => (
        <Column key={s} status={s} count={cols[s].length} over={!!active && find(cols, active) === s}>
          <SortableContext id={s} items={cols[s]} strategy={verticalListSortingStrategy}>{cols[s].map((id) => byId[id] && <Item key={id} id={id} title={byId[id].title} write={write} render={(h) => card(id, h)} />)}</SortableContext>
          {!cols[s].length && <li className="py-4 text-label text-ink-3">{active ? "Drop here" : "Nothing here"}</li>}
        </Column>))}</div>
      <DragOverlay dropAnimation={null}>{active && byId[active] ? <div inert className="rounded-md border border-line-strong bg-raised px-2">{card(active, <span className="grid size-7 place-items-center text-ink-3 pointer-coarse:size-11"><GripVertical size={15} aria-hidden /></span>)}</div> : null}</DragOverlay>
    </DndContext>
  );
}
function Column({ status, count, over, children }: { status: string; count: number; over: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: columnId(status) });
  return <section aria-label={words(status)} className={cx("flex min-w-0 flex-col border-t", over ? "border-cyan" : "border-line")}><h2 className="flex min-h-11 items-center gap-2 text-head"><Status value={status} /> <span className="font-normal text-ink-3 tabular-nums">{count}</span></h2><ul ref={setNodeRef} className="min-h-24 flex-1 border-t border-line">{children}</ul></section>;
}
function Item({ id, title, write, render }: { id: string; title: string; write: boolean; render: (handle?: ReactNode) => ReactNode }) {
  const s = useSortable({ id, disabled: !write });
  return <li ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }} className={cx("border-b border-line", s.isDragging && "opacity-40")}>
    {render(write && <button type="button" ref={s.setActivatorNodeRef} {...s.attributes} {...s.listeners} id={`task-${id}`} aria-label={`Drag ${title}`} className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-11"><GripVertical size={15} aria-hidden /></button>)}
  </li>;
}
