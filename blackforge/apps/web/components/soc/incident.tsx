"use client";
import { Notes } from "@/components/notes";
import { ArrowDownUp, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DeleteDialog, RecordDialog, type F } from "@/components/record-form";
import { Markdown } from "@/components/markdown";
import { Button, Confirm, Demo, Dialog, Facts, Field, IconButton, LinkButton, Load, Menu, Notice, Page, Region, Select, Status, useToast } from "@/components/ui";
import { api, useGet, useRefresh, useSend } from "@/lib/api";
import { cx, day, overdue, plural, time, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { IncidentDialog, useIncidentStatus } from "./incident-form";
import { INCIDENT_STATUSES, PRIORITIES, SEVERITIES, TOUCHES, link, useMembers, type Alert, type Incident, type List } from "./shared";

type Entry = { id: string; occurred_at: string; kind: string; title: string; detail: string | null; source: string | null; created_by: string | null };
type Task = { id: string; title: string; description: string | null; status: string; priority: string; due_on: string | null };
type Evidence = { id: string; reference: string; title: string; status: string; sha256: string | null; collected_at: string; incident_id: string | null; last_verified_ok: boolean | null };
const between = (a: string, b: string) => { const m = Math.max(0, Math.round((+new Date(b) - +new Date(a)) / 60000)); return m < 120 ? plural(m, "minute") : m < 2880 ? plural(Math.round(m / 60), "hour") : plural(Math.round(m / 1440), "day"); };
const ENTRY: F[] = [
  { name: "title", label: "What happened", required: true }, { name: "occurred_at", label: "When", type: "datetime", required: true, half: true, help: "In your local time." },
  { name: "kind", label: "Kind", type: "select", options: ["observation", "action", "decision", "communication", "evidence"], half: true }, { name: "detail", label: "Detail", type: "textarea", rows: 5 }, { name: "source", label: "Source", placeholder: "Who or what reported this" },
];
const TASK: F[] = [{ name: "title", label: "Task", required: true }, { name: "description", label: "Detail", type: "textarea", rows: 3 }, { name: "priority", label: "Priority", type: "select", options: ["high", "medium", "low"], default: "medium", half: true }, { name: "due_on", label: "Due", type: "date", half: true }, { name: "status", label: "Status", type: "select", options: ["todo", "doing", "review", "done"], half: true }];
const REVIEW: F[] = [{ name: "review_what_happened", label: "What happened", type: "textarea", rows: 5 }, { name: "review_went_well", label: "What went well", type: "textarea", rows: 4 }, { name: "review_improve", label: "What to improve", type: "textarea", rows: 4, help: "Turn anything that needs doing into a task." }];

export function IncidentDetail({ id }: { id: string }) {
  const q = useGet<Incident>(`/incidents/${id}`);
  return q.data ? <Body i={q.data} /> : <Page title="Incident" back={{ href: "/soc?tab=incidents", label: "Incidents" }}><Load q={q} rows={8}>{() => null}</Load></Page>;
}
function Body({ i }: { i: Incident }) {
  const can = useCan(), del = useCan("records.delete"), who = useMembers(), router = useRouter(), refresh = useRefresh(), toast = useToast(), status = useIncidentStatus(), [edit, setEdit] = useState(false), [gone, setGone] = useState(false);
  const save = useSend<Incident, Partial<Incident>>("PATCH", `/incidents/${i.id}`, { refresh: TOUCHES, onSuccess: () => toast("Changes saved") });
  const field = ({ label, value, options, onChange, blank }: { label: string; value: string; options: any[]; onChange: (v: string) => void; blank?: string }) => <Field label={label} required>{(p) => <Select {...p} required={false} value={value} blank={blank} options={options} disabled={!can || save.isPending} onChange={(e) => onChange(e.target.value)} />}</Field>;
  const pending = { ...i, ...(save.isPending ? save.variables : {}) } as Incident;
  return (
    <Page back={{ href: "/soc?tab=incidents", label: "Incidents" }} title={i.title} sub={<span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1"><span className="data">{i.reference}</span><Status value={i.status} /><Status value={i.severity}>{words(i.severity)} severity</Status>{i.is_demo && <Demo />}</span>}
      actions={<>{can && <Button icon={Pencil} onClick={() => setEdit(true)}>Edit</Button>}<LinkButton kind="primary" href={`/reports?new=1&template=incident&subject=${i.id}`}>Generate report</LinkButton>{can && del && <Menu trigger={<Button aria-label="More actions"><MoreHorizontal size={16} aria-hidden /></Button>} items={[{ label: "Delete incident", icon: Trash2, danger: true, onSelect: () => setGone(true) }]} />}</>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-line py-4 sm:gap-x-6 lg:grid-cols-4">
        {field({ label: "Status", value: status.statusOf(i), options: INCIDENT_STATUSES, onChange: (v) => void status.change(i, v) })}
        {field({ label: "Priority", value: pending.priority, options: PRIORITIES, onChange: (v) => save.mutate({ priority: v }) })}
        {field({ label: "Severity", value: pending.severity, options: SEVERITIES, onChange: (v) => save.mutate({ severity: v }) })}
        {field({ label: "Assignee", value: pending.assignee_id ?? "", blank: "Unassigned", options: who.options, onChange: (v) => save.mutate({ assignee_id: v || null }) })}
      </div>
      {save.error && <Notice tone="crit" title="That change was not saved">{save.error.message}</Notice>}
      <div className="mt-4 grid gap-x-10 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <Region title="Summary" className="border-t-0">{i.description ? <p className="max-w-[72ch] whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{i.description}</p> : <p className="text-label text-ink-3">No description yet.</p>}<Facts className="mt-3 sm:grid-cols-2" rows={[["Category", words(i.category)], ["Detected", <span key="d" title={utc(i.detected_at)}>{time(i.detected_at)}</span>], ["Resolved", i.resolved_at ? <span key="r" title={utc(i.resolved_at)}>{time(i.resolved_at)}</span> : "Not yet"], [i.resolved_at ? "Time to resolve" : "Open for", between(i.detected_at, i.resolved_at ?? new Date().toISOString())]]} /></Region>
          <Timeline id={i.id} />
          <Resolution i={i} />
          <Review i={i} />
          <Notes type="incident" id={i.id} />
        </div>
        <aside className="min-w-0" aria-label="Linked records"><LinkedAlerts id={i.id} /><EvidenceList id={i.id} /><Tasks id={i.id} /></aside>
      </div>
      {status.dialog}
      <IncidentDialog open={edit} onClose={() => setEdit(false)} record={i} />
      <DeleteDialog open={gone} onClose={() => setGone(false)} path={`/incidents/${i.id}`} what="incident" refresh={[]} onDeleted={() => { router.push("/soc?tab=incidents"); void refresh("/incidents?", "/alerts?", "/entity-map", "/dashboard"); }}><p>{i.reference} and its timeline and tasks are deleted. Linked alerts and evidence are kept, but no longer point to it. This can’t be undone.</p></DeleteDialog>
    </Page>
  );
}

function Timeline({ id }: { id: string }) {
  const q = useGet<List<Entry>>(`/incident-events?incident_id=${id}&limit=500`), can = useCan(), del = useCan("records.delete"), who = useMembers(), [edit, setEdit] = useState<Entry | "new" | null>(null), [gone, setGone] = useState<string | null>(null), [desc, setDesc] = useState(false);
  const days = useMemo(() => { const m = new Map<string, Entry[]>(); for (const e of desc ? [...(q.data?.items ?? [])].reverse() : (q.data?.items ?? [])) { const k = new Date(e.occurred_at).toLocaleDateString("sv-SE"); m.set(k, [...(m.get(k) ?? []), e]); } return [...m]; }, [q.data, desc]);
  const record = edit && edit !== "new" ? edit : null;
  return (
    <Region title="Timeline" actions={<><Button small kind="quiet" icon={ArrowDownUp} onClick={() => setDesc(!desc)}>{desc ? "Newest first" : "Oldest first"}</Button>{can && <Button small icon={Plus} onClick={() => setEdit("new")}>Add entry</Button>}</>}>
      <Load q={q} rows={4}>{(d) => d.items.length ? <>{days.map(([k, list]) => <section key={k} className="grid gap-x-6 border-t border-line pt-3 first:border-0 first:pt-0 md:grid-cols-[96px_minmax(0,1fr)]"><h3 className="pb-2 text-label font-medium text-ink-3">{day(k)}</h3><ol className="border-l border-line pb-3">{list.map((e) => (
        <li key={e.id} className="relative pb-4 pl-5 last:pb-1"><span aria-hidden className={cx("absolute -left-[3px] top-1.5 h-3 w-[5px] rounded-full", e.kind === "alert" ? "bg-warn" : e.kind === "decision" ? "bg-violet" : e.kind === "action" ? "bg-good" : "bg-line-strong")} />
          <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><p className="flex flex-wrap gap-x-3 text-cap text-ink-3"><time dateTime={e.occurred_at} title={utc(e.occurred_at)} className="tabular-nums">{new Date(e.occurred_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time><span>{words(e.kind)}</span></p><p className="font-medium [overflow-wrap:anywhere]">{e.title}</p>{e.detail && <p className="mt-0.5 max-w-[72ch] whitespace-pre-wrap text-label text-ink-2 [overflow-wrap:anywhere]">{e.detail}</p>}<p className="mt-0.5 text-cap text-ink-3 [overflow-wrap:anywhere]">{[e.source, e.created_by && `Added by ${who.name(e.created_by)}`].filter(Boolean).join(" · ")}</p></div>{can && <span className="flex"><IconButton small icon={Pencil} label={`Edit ${e.title}`} onClick={() => setEdit(e)} />{del && <IconButton small icon={Trash2} label={`Delete ${e.title}`} onClick={() => setGone(e.id)} />}</span>}</div>
        </li>))}</ol></section>)}{d.total > d.items.length && <p className="text-label text-ink-3">Showing the first {d.items.length} of {d.total} entries.</p>}</> : <p className="text-label text-ink-3">Nothing recorded yet. Add what was seen, decided and done, in the order it happened.</p>}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={record ? "Edit timeline entry" : "Add timeline entry"} path="/incident-events" record={record} fields={ENTRY.map((f) => f.name === "occurred_at" ? { ...f, default: new Date().toISOString() } : f.name === "kind" && record?.kind === "alert" ? { ...f, options: [...f.options!, "alert"] } : f)} extra={record ? {} : { incident_id: id }} refresh={["/incident-events"]} />
      <DeleteDialog open={!!gone} onClose={() => setGone(null)} path={`/incident-events/${gone}`} what="timeline entry" refresh={["/incident-events"]} />
    </Region>
  );
}

function Resolution({ i }: { i: Incident }) {
  const can = useCan(), [open, setOpen] = useState(false);
  return <Region title="Resolution" actions={can && <Button small onClick={() => setOpen(true)}>{i.resolution ? "Edit" : "Write resolution"}</Button>}>{i.resolution ? <Markdown source={i.resolution} /> : <p className="text-label text-ink-3">Not resolved yet. You’ll be asked for this when you move the incident to resolved.</p>}<RecordDialog open={open} onClose={() => setOpen(false)} title="Resolution" path="/incidents" record={i} fields={[{ name: "resolution", label: "Resolution", type: "textarea", rows: 8, help: "What was found, what was done and what remains. Markdown works here." }]} refresh={["/incidents"]} /></Region>;
}
function Review({ i }: { i: Incident }) {
  const can = useCan(), toast = useToast(), [open, setOpen] = useState(false), parts = REVIEW.map((f) => [f.label, (i as any)[f.name]] as [string, string | null]), any = parts.some(([, v]) => v), over = i.status === "resolved" || i.status === "closed";
  const mark = useSend("PATCH", `/incidents/${i.id}`, { refresh: ["/incidents"], onSuccess: () => toast(i.review_completed_at ? "Review reopened" : "Review marked complete") });
  return (
    <Region title="Post-incident review" note={i.review_completed_at ? `Completed ${day(i.review_completed_at)}` : any ? "In progress" : over ? "Due now that the incident is over" : "Written once the incident is over"} actions={can && <>{any && <Button small kind="quiet" busy={mark.isPending} onClick={() => mark.mutate({ review_completed_at: i.review_completed_at ? null : new Date().toISOString() })}>{i.review_completed_at ? "Reopen review" : "Mark review complete"}</Button>}<Button small onClick={() => setOpen(true)}>{any ? "Edit" : "Write review"}</Button></>}>
      {any ? <div className="space-y-4">{parts.map(([k, v]) => <div key={k}><h3 className="mb-1 text-label font-medium text-ink-3">{k}</h3>{v ? <Markdown source={v} /> : <p className="text-label text-ink-3">Not written.</p>}</div>)}</div> : <p className="text-label text-ink-3">What happened, what went well and what to improve. Keep it about the process, not people.</p>}
      {mark.error && <Notice tone="crit">{mark.error.message}</Notice>}
      <RecordDialog open={open} onClose={() => setOpen(false)} title="Post-incident review" path="/incidents" record={i} fields={REVIEW} refresh={["/incidents"]} wide />
    </Region>
  );
}

function LinkedAlerts({ id }: { id: string }) {
  const q = useGet<List<Alert>>(`/alerts?incident_id=${id}&limit=100`), can = useCan(), toast = useToast(), [out, setOut] = useState<Alert | null>(null);
  const m = useSend("PATCH", () => `/alerts/${out!.id}`, { refresh: TOUCHES, body: () => ({ incident_id: null, status: "triaged" }), onSuccess: () => { toast("Alert removed from incident"); setOut(null); } });
  return (
    <Region title="Alerts" className="xl:border-t-0" actions={<LinkButton small kind="quiet" href="/soc">Find alerts</LinkButton>}>
      <Load q={q} rows={2}>{(d) => d.items.length ? <ul>{d.items.map((a) => <li key={a.id} className="flex items-start gap-2 border-b border-line py-2 first:pt-0 last:border-0"><div className="min-w-0 flex-1"><Link href={`/soc/alerts/${a.id}`} className="text-label font-medium hover:underline [overflow-wrap:anywhere]">{a.title}</Link><p className="mt-1 flex gap-4 text-cap text-ink-3"><Status value={a.severity} /><span className="leading-[18px]">{words(a.confidence)} confidence</span></p></div>{can && <Button small kind="quiet" aria-label={`Remove ${a.title} from this incident`} onClick={() => setOut(a)}>Remove</Button>}</li>)}</ul> : <p className="text-label text-ink-3">No alerts linked. Escalate one to this incident to bring its evidence with it.</p>}</Load>
      <Confirm open={!!out} onClose={() => setOut(null)} title="Remove this alert?" action="Remove alert" busy={m.isPending} error={m.error} onConfirm={() => m.mutate(undefined)}><p>The alert goes back to triaged. The timeline entry made when it was escalated stays.</p></Confirm>
    </Region>
  );
}
function EvidenceList({ id }: { id: string }) {
  const q = useGet<List<Evidence>>(`/evidence?incident_id=${id}&limit=100`), can = useCan("evidence.manage"), toast = useToast(), [open, setOpen] = useState(false), [pick, setPick] = useState("");
  const all = useGet<List<Evidence>>(open ? "/evidence?limit=500" : null), free = (all.data?.items ?? []).filter((e) => !e.incident_id && e.status !== "disposed");
  const m = useSend("PATCH", () => `/evidence/${pick}`, { refresh: ["/evidence"], body: () => ({ incident_id: id }), onSuccess: () => { toast("Evidence linked to incident"); setOpen(false); setPick(""); } });
  return (
    <Region title="Evidence" actions={can && <Button small kind="quiet" onClick={() => setOpen(true)}>Link evidence</Button>}>
      <Load q={q} rows={2}>{(d) => d.items.length ? <ul>{d.items.map((e) => <li key={e.id} className="relative border-b border-line py-2 first:pt-0 last:border-0 hover:bg-hover/50"><Link href={`/forensics/evidence/${e.id}`} className="text-label font-medium after:absolute after:inset-0 [overflow-wrap:anywhere]"><span className="data mr-2 font-normal text-ink-3">{e.reference}</span>{e.title}</Link><p className="mt-1 flex flex-wrap items-center gap-x-4 text-cap text-ink-3"><Status value={e.status} />{e.last_verified_ok === false && <Status tone="crit">Failed verification</Status>}{e.sha256 && <span className="data" title={e.sha256}>SHA-256 {e.sha256.slice(0, 12)}…</span>}</p></li>)}</ul> : <p className="text-label text-ink-3">No evidence linked. <Link href="/forensics?tab=evidence" className={link}>Register it in Forensics</Link>, then link it here.</p>}</Load>
      <Dialog open={open} onClose={() => setOpen(false)} title="Link evidence" description="Linking changes only which incident the item points to. The item and its custody record stay as they are." footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button kind="primary" disabled={!pick} busy={m.isPending} onClick={() => m.mutate(undefined)}>Link evidence</Button></>}>
        <Load q={all} rows={2}>{() => free.length ? <Field label="Evidence item" required>{(p) => <Select {...p} value={pick} onChange={(e) => setPick(e.target.value)} blank="Choose an item" options={free.map((e) => ({ value: e.id, label: `${e.reference} ${e.title}` }))} />}</Field> : <p className="text-ink-2">Every registered item already belongs to an incident. Register new material in <Link href="/forensics?tab=evidence" className={link}>Forensics</Link>.</p>}</Load>
        {m.error && <Notice tone="crit">{m.error.message}</Notice>}
      </Dialog>
    </Region>
  );
}
function Tasks({ id }: { id: string }) {
  const q = useGet<List<Task>>(`/tasks?incident_id=${id}&limit=200`), can = useCan(), del = useCan("records.delete"), toast = useToast(), refresh = useRefresh(), [edit, setEdit] = useState<Task | "new" | null>(null), [gone, setGone] = useState<string | null>(null), [busy, setBusy] = useState("");
  const tick = async (t: Task) => { setBusy(t.id); try { await api(`/tasks/${t.id}`, { method: "PATCH", body: { status: t.status === "done" ? "todo" : "done" } }); await refresh("/tasks", "/dashboard"); } catch (e) { toast((e as Error).message, "crit"); } setBusy(""); };
  const record = edit && edit !== "new" ? edit : null;
  return (
    <Region title="Tasks" actions={can && <Button small icon={Plus} onClick={() => setEdit("new")}>Add task</Button>}>
      <Load q={q} rows={2}>{(d) => d.items.length ? <ul>{[...d.items].sort((a, b) => +(a.status === "done") - +(b.status === "done")).map((t) => <li key={t.id} className="flex items-start gap-1 border-b border-line py-1.5 last:border-0"><label className="-ml-2 grid size-8 shrink-0 cursor-pointer place-items-center pointer-coarse:size-11"><input type="checkbox" className="size-4 accent-[var(--bf-cyan)]" checked={t.status === "done"} disabled={!can || busy === t.id} aria-label={`${t.title}: done`} onChange={() => void tick(t)} /></label><div className="min-w-0 flex-1 pt-1.5"><p className={cx("text-label font-medium [overflow-wrap:anywhere]", t.status === "done" && "text-ink-3 line-through")}>{t.title}</p><p className="flex flex-wrap items-center gap-x-3 text-cap text-ink-3"><Status value={t.status} /><span>{words(t.priority)} priority</span>{t.due_on && (t.status !== "done" && overdue(t.due_on) ? <Status tone="warn">Overdue, {day(t.due_on)}</Status> : <span>Due {day(t.due_on)}</span>)}</p></div>{can && <IconButton small icon={Pencil} label={`Edit ${t.title}`} onClick={() => setEdit(t)} />}{can && del && <IconButton small icon={Trash2} label={`Delete ${t.title}`} onClick={() => setGone(t.id)} />}</li>)}</ul> : <p className="text-label text-ink-3">No tasks yet.</p>}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={record ? "Edit task" : "Add task"} path="/tasks" record={record} fields={TASK} extra={record ? {} : { incident_id: id }} refresh={["/tasks", "/dashboard"]} />
      <DeleteDialog open={!!gone} onClose={() => setGone(null)} path={`/tasks/${gone}`} what="task" refresh={["/tasks", "/dashboard"]} />
    </Region>
  );
}
