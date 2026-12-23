"use client";
import { Gauge, MoreHorizontal, Pencil, Plus, Trash2, Unlink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { day, today, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { Markdown } from "../markdown";
import { DeleteDialog, RecordDialog } from "../record-form";
import { Button, Demo, Dialog, Empty, Facts, Field, IconButton, Input, Load, Menu, Notice, Page, Region, Select, Status, Tab, Table, Tabs, useToast } from "../ui";
import { CvssDialog } from "./cvss";
import { OUTSTANDING, STATUSES, findingFields, late, list, type Row } from "./data";
import { Files } from "./files";
import { Notes } from "../notes";

type List = { items: Row[]; total: number };
const TABS = ["detail", "retests", "attachments", "evidence", "notes"];
export function Finding({ id }: { id: string }) {
  const q = useGet<Row>(`/findings/${id}`);
  return q.data ? <Detail f={q.data} /> : <Page title="Finding" back={{ href: "/findings", label: "Findings" }}><Load q={q}>{() => null}</Load></Page>;
}
function Detail({ f }: { f: Row }) {
  const router = useRouter(), write = useCan(), remove = useCan("records.delete"); const [raw, setTab] = useParam("tab", "detail"), tab = TABS.includes(raw) ? raw : "detail"; const [open, setOpen] = useState<"edit" | "status" | "cvss" | "delete" | null>(null), close = () => setOpen(null);
  const engagements = useGet<List>(list("/engagements")), assets = useGet<List>(f.engagement_id ? list(`/assets?engagement_id=${f.engagement_id}`) : null), retests = useGet<List>(list(`/retests?finding_id=${f.id}`)), files = useGet<{ items: Row[] }>(`/files?entity_type=finding&entity_id=${f.id}`), evidence = useGet<List>(list(`/evidence?finding_id=${f.id}`));
  return (
    <Page back={{ href: "/findings", label: "Findings" }} title={f.title} sub={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><Status value={f.severity}>{words(f.severity)} severity</Status><Status value={f.status} />{late(f) && <Status tone="warn">Overdue since {day(f.due_on)}</Status>}{f.is_demo && <Demo />}</span>}
      actions={write && <><Button kind="primary" onClick={() => setOpen("status")}>Change status</Button><Button icon={Gauge} onClick={() => setOpen("cvss")}>{f.cvss_vector ? "Edit score" : "Score with CVSS"}</Button><Button icon={Pencil} onClick={() => setOpen("edit")}>Edit</Button>{remove && <Menu trigger={<IconButton icon={MoreHorizontal} label="More actions" />} items={[{ label: "Delete finding", icon: Trash2, danger: true, onSelect: () => setOpen("delete") }]} />}</>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "detail", label: "Detail" }, { id: "retests", label: "Retests", count: retests.data?.total }, { id: "attachments", label: "Attachments", count: files.data?.items.length }, { id: "evidence", label: "Evidence", count: evidence.data?.total }, { id: "notes", label: "Notes" }]}>
        <Tab id="detail"><div className="grid gap-x-10 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0"><Prose first f={f} name="description" title="Description" empty="Explain what is wrong and how it was confirmed." /><Prose f={f} name="impact" title="Impact" empty="Say what could happen, in terms the client’s business would recognise." /><Prose f={f} name="recommendation" title="Recommendation" empty="Say what to change, and how to tell that it worked." /><References f={f} /></div>
          <aside className="min-w-0 max-xl:order-first"><Region className="border-t-0" title="Details"><Facts className="sm:grid-cols-2 xl:grid-cols-1" rows={[
            ["Engagement", f.engagement_id ? <Link className="text-cyan underline underline-offset-2" href={`/engagements/${f.engagement_id}?tab=findings`}>{f.engagement_name}</Link> : "None"], ["Asset", f.asset_name], ["Category", f.category], ["Found", day(f.found_on)], ["Due", day(f.due_on)], ["Remediated", day(f.remediated_on)], ["Recorded", f.source === "manual" ? "By hand" : f.source === "import" ? "Imported from a report" : words(f.source)],
            ["CVSS", f.cvss_score == null ? "Not scored" : <><span className="text-title tabular-nums">{Number(f.cvss_score).toFixed(1)}</span><span className="data block text-ink-2">{f.cvss_vector}</span></>]]} /></Region></aside>
        </div></Tab>
        <Tab id="retests"><Retests f={f} q={retests} onStatus={() => setOpen("status")} /></Tab>
        <Tab id="attachments"><Files id={f.id} /></Tab>
        <Tab id="evidence"><EvidenceList id={f.id} q={evidence} /></Tab>
        <Tab id="notes"><Notes type="finding" id={f.id} /></Tab>
      </Tabs>
      <RecordDialog open={open === "edit"} onClose={close} wide title="Edit finding" path="/findings" record={f} refresh={["/findings", "/dashboard"]} fields={findingFields({ engagements: engagements.data?.items, assets: f.engagement_id ? assets.data?.items ?? [] : undefined })} before={(b) => ("engagement_id" in b && !("asset_id" in b) && f.asset_id ? { ...b, asset_id: null } : b)}>{f.asset_id && <p className="text-cap text-ink-3 sm:col-span-2">Moving the finding to another engagement clears its asset, because assets belong to one engagement.</p>}</RecordDialog>
      {open === "status" && <StatusDialog f={f} onClose={close} />}{open === "cvss" && <CvssDialog finding={f} onClose={close} />}
      <DeleteDialog open={open === "delete"} onClose={close} path={`/findings/${f.id}`} what="finding" refresh={["/findings"]} onDeleted={() => router.push("/findings")}><p><strong className="text-ink">{f.title}</strong>, its retests, tasks, notes and attachments are deleted. Linked evidence is kept. This can’t be undone.</p><p>If it was recorded in error, the status “False positive” keeps the history.</p></DeleteDialog>
    </Page>
  );
}
function Prose({ f, name, title, empty, first }: { f: Row; name: string; title: string; empty: string; first?: boolean }) {
  const [edit, setEdit] = useState(false), write = useCan();
  return <Region className={first ? "border-t-0" : ""} title={title} actions={write && <Button small kind="quiet" icon={Pencil} aria-label={`${f[name] ? "Edit" : "Write"} ${title.toLowerCase()}`} onClick={() => setEdit(true)}>{f[name] ? "Edit" : "Write"}</Button>}>{f[name] ? <Markdown source={f[name]} /> : <p className="text-ink-3">{empty}</p>}
    <RecordDialog open={edit} onClose={() => setEdit(false)} wide title={title} path="/findings" record={f} refresh={["/findings"]} fields={[{ name, label: title, type: "textarea", rows: 14, help: "Markdown is supported, here and in PDF and Word reports." }]} /></Region>;
}
/** One reference a line. Only https addresses become links, and nothing is fetched until someone follows one. */
function References({ f }: { f: Row }) {
  const [edit, setEdit] = useState(false), write = useCan(); const lines = String(f.reference_links ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean); const safe = (l: string) => { try { return !/\s/.test(l) && new URL(l).protocol === "https:"; } catch { return false; } };
  return <Region title="References" actions={write && <Button small kind="quiet" icon={Pencil} aria-label={`${lines.length ? "Edit" : "Add"} references`} onClick={() => setEdit(true)}>{lines.length ? "Edit" : "Add"}</Button>}>{lines.length ? <ul className="space-y-1.5">{lines.map((l, i) => <li key={i} className="[overflow-wrap:anywhere]">{safe(l) ? <a href={l} target="_blank" rel="noopener noreferrer nofollow" className="text-cyan underline underline-offset-2">{l}</a> : l}</li>)}</ul> : <p className="text-ink-3">Vendor advisories, standards or guidance that support this finding.</p>}
    <RecordDialog open={edit} onClose={() => setEdit(false)} wide title="References" path="/findings" record={f} refresh={["/findings"]} fields={[{ name: "reference_links", label: "References", type: "textarea", rows: 6, help: "One on each line. Addresses that start with https:// become links." }]} /></Region>;
}
function StatusDialog({ f, onClose }: { f: Row; onClose: () => void }) {
  const toast = useToast(); const [status, setStatus] = useState<string>(f.status), [due, setDue] = useState<string>(f.due_on ?? ""), [fixed, setFixed] = useState<string>(f.remediated_on ?? today());
  const m = useSend<Row, Record<string, unknown>>("PATCH", `/findings/${f.id}`, { refresh: ["/findings", "/dashboard"], onSuccess: (r) => { toast(`Status is now ${words(r.status).toLowerCase()}`); onClose(); } }); const ended = status === "remediated" || status === "closed";
  return <Dialog open onClose={onClose} title="Change status" footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="finding-status" busy={m.isPending}>Save status</Button></>}>
    <form id="finding-status" className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate({ status, due_on: due || null, remediated_on: ended ? fixed || null : OUTSTANDING.includes(status) ? null : f.remediated_on }); }}>
      <Field label="Status" required help={{ remediated: "A fix is in place. Record a retest to show that it was checked.", accepted: "The owner has decided to live with the risk. Note who decided, and when to look at it again.", closed: "Nothing more will be done.", false_positive: "It was not a real weakness. It is left out of engagement reports." }[status]}>{(p) => <Select {...p} value={status} onChange={(e) => setStatus(e.target.value)} options={STATUSES} />}</Field>
      {ended ? <Field label="Remediated on" help="Leave blank if it was closed without a fix.">{(p) => <Input {...p} type="date" value={fixed} onChange={(e) => setFixed(e.target.value)} />}</Field> : <Field label="Fix due by">{(p) => <Input {...p} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>}
      {m.error && <Notice tone="crit">{m.error.message}</Notice>}
    </form></Dialog>;
}
const RESULTS = ["resolved", "partially_resolved", "not_resolved", "not_tested"];
function Retests({ f, q, onStatus }: { f: Row; q: { data?: List; error: Error | null; refetch: () => unknown }; onStatus: () => void }) {
  const write = useCan(), remove = useCan("records.delete"); const [add, setAdd] = useState(false), [edit, setEdit] = useState<Row | null>(null), [gone, setGone] = useState<Row | null>(null); const last = q.data?.items.find((r) => r.result !== "not_tested");
  const mismatch = last && (last.result === "resolved" ? OUTSTANDING.includes(f.status) : ["remediated", "closed"].includes(f.status));
  return (
    <Region className="border-t-0" title="Retest history" actions={write && <Button small icon={Plus} onClick={() => setAdd(true)}>Record retest</Button>}>
      {mismatch && <Notice tone="warn" title={`The latest retest says ${words(last.result).toLowerCase()}, but the finding is ${words(f.status).toLowerCase()}`} action={write && <Button small onClick={onStatus}>Change status</Button>}>Recording a retest does not change the status by itself.</Notice>}
      <Load q={q} rows={3}>{({ items }) => <Table label="Retests" rows={items} empty={<Empty title="Not retested yet">After the fix, repeat the original check and record what you saw.</Empty>} cols={[{ key: "tested_on", label: "Tested", render: (r) => day(r.tested_on) }, { key: "result", label: "Result", render: (r) => <Status value={r.result} tone={r.result === "not_tested" ? "none" : undefined} /> }, { key: "notes", label: "Notes", className: "min-w-52 max-w-xl whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]" },
        ...(write ? [{ key: "id", label: "Actions", className: "w-10 pr-0 text-right", render: (r: Row) => <Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for the retest on ${day(r.tested_on)}`} />} items={[{ label: "Edit", icon: Pencil, onSelect: () => setEdit(r) }, remove && { label: "Delete", icon: Trash2, danger: true, onSelect: () => setGone(r) }]} /> }] : [])]} />}</Load>
      <RecordDialog open={add || !!edit} onClose={() => { setAdd(false); setEdit(null); }} title={edit ? "Edit retest" : "Record retest"} path="/retests" record={edit} extra={edit ? undefined : { finding_id: f.id }} refresh={["/retests"]} submit={edit ? undefined : "Save retest"} fields={[{ name: "tested_on", label: "Tested on", type: "date", required: true, default: today(), half: true }, { name: "result", label: "Result", type: "select", options: RESULTS, half: true }, { name: "notes", label: "What was checked", type: "textarea" }]} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/retests/${gone.id}`} what="retest" refresh={["/retests"]} />}
    </Region>
  );
}
function EvidenceList({ id, q }: { id: string; q: { data?: List; error: Error | null; refetch: () => unknown } }) {
  const manage = useCan("evidence.manage"), toast = useToast(); const [open, setOpen] = useState(false), [pick, setPick] = useState(""); const all = useGet<List>(open ? list("/evidence") : null), free = (all.data?.items ?? []).filter((e) => !e.finding_id && e.status !== "disposed");
  const link = useSend<Row, { id: string; to: string | null }>("PATCH", (b) => `/evidence/${b.id}`, { body: (b) => ({ finding_id: b.to }), refresh: ["/evidence"], onSuccess: (r) => { toast(`${r.reference} ${r.finding_id ? "linked" : "unlinked"}`); setOpen(false); setPick(""); } });
  return (
    <Region className="border-t-0" title="Linked evidence" note="Items from the evidence register that support this finding." actions={manage && <Button small icon={Plus} onClick={() => { link.reset(); setOpen(true); }}>Link evidence</Button>}>
      {link.error && !open && <Notice tone="crit">{link.error.message}</Notice>}
      <Load q={q} rows={3}>{({ items }) => <Table label="Linked evidence" rows={items} href={(e) => `/forensics/evidence/${e.id}`} empty={<Empty title="No evidence linked">Use the evidence register when you need a hash and a chain of custody. Ordinary screenshots belong under Attachments.</Empty>} cols={[{ key: "title", label: "Evidence", render: (e) => <><span className="data mr-2 text-ink-3">{e.reference}</span>{e.title}</> }, { key: "status", label: "Status", render: (e) => <Status value={e.status} /> }, { key: "sha256", label: "SHA-256", hide: "lg", render: (e) => <span className="data [overflow-wrap:anywhere]">{e.sha256 ?? "No stored file"}</span> },
        ...(manage ? [{ key: "id", label: "Actions", className: "w-10 pr-0 text-right", render: (e: Row) => e.status !== "disposed" && <span className="relative z-10"><IconButton small icon={Unlink} label={`Unlink ${e.reference}`} onClick={() => link.mutate({ id: e.id, to: null })} /></span> }] : [])]} />}</Load>
      <Dialog open={open} onClose={() => setOpen(false)} title="Link evidence" footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button kind="primary" disabled={!pick} busy={link.isPending} onClick={() => link.mutate({ id: pick, to: id })}>Link evidence</Button></>}>
        <Load q={all} rows={2}>{() => free.length ? <Field label="Evidence" required help="Items already linked to a finding are not listed. An item supports one finding at a time.">{(p) => <Select {...p} value={pick} onChange={(e) => setPick(e.target.value)} blank="Choose an item" options={free.map((e) => ({ value: e.id, label: `${e.reference} ${e.title}` }))} />}</Field> : <p className="text-ink-2">Every registered item is already linked. <Link className="text-cyan underline" href="/forensics?tab=evidence&new=1">Register new evidence</Link></p>}</Load>
        {link.error && <Notice tone="crit">{link.error.message}</Notice>}
      </Dialog>
    </Region>
  );
}
