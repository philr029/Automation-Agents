"use client";
import { CopyPlus, Download, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { download, useGet, useRefresh, useSend } from "@/lib/api";
import { bytes, day, plural, utc, words } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { useParam } from "@/lib/params";
import { Markdown } from "../markdown";
import { DeleteDialog, RecordDialog, type F } from "../record-form";
import { Button, Confirm, CopyButton, Demo, Dialog, Empty, Facts, Field, IconButton, Input, Load, Menu, Notice, Page, Region, Select, Status, Tab, Table, Tabs, Textarea, useToast } from "../ui";
import { Integrity, Limits, holds, list, party, useCase, type List, type Row } from "./data";
import { Notes } from "../notes";
import { Register } from "./register";

const TABS = ["record", "custody", "links", "notes"], A = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="text-cyan underline underline-offset-2">{children}</Link>;
export function Evidence({ id }: { id: string }) {
  const q = useGet<Row>(`/evidence/${id}`);
  return q.data ? <Detail e={q.data} /> : <Page title="Evidence" back={{ href: "/forensics?tab=evidence", label: "Evidence register" }}><Load q={q}>{() => null}</Load></Page>;
}
function Detail({ e }: { e: Row }) {
  const router = useRouter(), manage = useCan("evidence.manage"), toast = useToast(), refresh = useRefresh(); const [raw, setTab] = useParam("tab", "record"), tab = TABS.includes(raw) ? raw : "record"; const [open, setOpen] = useState<"edit" | "hold" | "copy" | "dispose" | "download" | null>(null), close = () => setOpen(null); const gone = e.status === "disposed", live = manage && !gone;
  const k = useCase(e.case_id), incident = useGet<Row>(e.incident_id ? `/incidents/${e.incident_id}` : null), finding = useGet<Row>(e.finding_id ? `/findings/${e.finding_id}` : null), engagement = useGet<Row>(e.engagement_id ? `/engagements/${e.engagement_id}` : null), parent = useGet<Row>(e.parent_id ? `/evidence/${e.parent_id}` : null);
  const cases = useGet<List>(open === "edit" ? list("/cases") : null), incidents = useGet<List>(open === "edit" ? list("/incidents") : null), engagements = useGet<List>(open === "edit" ? list("/engagements") : null), links = useGet<{ items: Row[] }>(`/evidence/${e.id}/links`);
  const verify = useSend<{ ok: boolean; sha256: string; verified_at: string }, void>("POST", `/evidence/${e.id}/verify`, { refresh: ["/evidence"] }), patch = useSend<Row, Row>("PATCH", `/evidence/${e.id}`, { refresh: ["/evidence"], onSuccess: (r, b) => { toast("status" in b ? `Status is now ${words(r.status).toLowerCase()}` : r.legal_hold ? "Legal hold placed" : "Legal hold released"); close(); } });
  const pick = (q: { data?: List }, label: (r: Row) => string) => (q.data?.items ?? []).map((r) => ({ value: r.id, label: label(r) }));
  const fields: F[] = [{ name: "title", label: "Title", required: true }, { name: "case_id", label: "Case", type: "select", blank: "No case", options: pick(cases, (r) => `${r.reference} ${r.title}`), half: true }, { name: "incident_id", label: "Incident", type: "select", blank: "No incident", options: pick(incidents, (r) => `${r.reference} ${r.title}`), half: true }, { name: "engagement_id", label: "Engagement", type: "select", blank: "No engagement", options: pick(engagements, (r) => r.name) },
    { name: "collected_by", label: "Collected by", half: true }, { name: "source_location", label: "Source", half: true }, { name: "retention_until", label: "Keep until", type: "date", half: true, help: "Disposal is blocked until this date" }, { name: "description", label: "Description", type: "textarea" }];
  const result = verify.data;
  return (
    <Page back={k.data ? { href: `/forensics/${k.data.id}?tab=evidence`, label: `${k.data.reference} ${k.data.title}` } : { href: "/forensics?tab=evidence", label: "Evidence register" }} title={e.title}
      sub={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="data">{e.reference}</span><Status value={e.status} /><span>{e.kind === "derived" ? "Working copy" : "Original"}</span>{(e.legal_hold || k.data?.legal_hold) && <Status tone="warn">{e.legal_hold ? "Legal hold" : "Legal hold on the case"}</Status>}{e.is_demo && <Demo />}</span>}
      actions={live && <>{e.file_id && <Button kind="primary" icon={ShieldCheck} busy={verify.isPending} onClick={() => verify.mutate()}>Verify now</Button>}<Button icon={CopyPlus} onClick={() => setOpen("copy")}>Register working copy</Button><Button icon={Pencil} onClick={() => setOpen("edit")}>Edit</Button>
        <Menu trigger={<IconButton icon={MoreHorizontal} label="More actions" />} items={[!!e.file_id && { label: "Download file", icon: Download, onSelect: () => setOpen("download") }, { label: e.legal_hold ? "Release legal hold" : "Place legal hold", onSelect: () => { patch.reset(); setOpen("hold"); } }, { label: "Dispose of evidence", icon: Trash2, danger: true, onSelect: () => setOpen("dispose") }]} /></>}>
      <Limits />
      <div aria-live="polite">{verify.error ? <Notice tone="crit" title="The check did not run">{verify.error.message}</Notice> : result && (result.ok ? <Notice tone="good" title="The hash matches">The stored file was read again at {utc(result.verified_at)}. Its SHA-256 is the same as when it was registered.</Notice> : <Notice tone="crit" title="The hash does not match">The stored file is no longer the one that was registered. Do not rely on it. Check storage and access before doing anything else, and use your source copy if you have one.</Notice>)}</div>
      {!result && e.last_verified_ok === false && !gone && <Notice tone="crit" title="The latest check failed">On {utc(e.last_verified_at)} the stored file did not match its registered hash. Do not rely on it until you know why.</Notice>}
      {gone && <Notice tone="none" title="Disposed of">The record, hash and custody history are kept and can no longer be edited.</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "record", label: "Record" }, { id: "custody", label: "Chain of custody" }, { id: "links", label: "Linked evidence", count: links.data?.items.length }, { id: "notes", label: "Notes" }]}>
        <Tab id="record">
          <Region className="border-t-0" title="Integrity" actions={e.sha256 && <CopyButton text={e.sha256} label="Copy hash" />}>
            <p className="text-label text-ink-3">SHA-256 recorded at registration</p><p className="data mt-1 text-[13px] [overflow-wrap:anywhere]">{e.sha256 ?? "None. This item was registered without a stored file."}</p>
            <Facts className="mt-3 lg:grid-cols-2" rows={[["Latest check", <Integrity key="i" e={e} />], ["Checked", utc(e.last_verified_at)], ["File", e.file_name ?? (gone ? "Disposed of" : "No stored file")], ["Size", bytes(e.file_size)]]} />
          </Region>
          <div className="grid gap-x-10 xl:grid-cols-2">
            <Region title="Collection"><Facts className="" rows={[["Collected", utc(e.collected_at)], ["Collected by", e.collected_by], ["Source", e.source_location], ["Registered", utc(e.created_at)], ...(e.parent_id ? [["Copy of", parent.data ? <A key="p" href={`/forensics/evidence/${e.parent_id}`}>{parent.data.reference} {parent.data.title}</A> : "–"] as [string, ReactNode]] : [])]} /></Region>
            <Region title="Handling"><Facts className="" rows={[["Status", live ? <Select key="s" aria-label="Status" className="w-40 text-left" disabled={patch.isPending} value={e.status} onChange={(x) => patch.mutate({ status: x.target.value })} options={["registered", "in_review", "reviewed"]} /> : <Status key="s" value={e.status} />], ["Keep until", day(e.retention_until)], ["Legal hold", e.legal_hold ? "On this item" : k.data?.legal_hold ? "On the case" : "None"], ["Case", k.data ? <A key="c" href={`/forensics/${k.data.id}`}>{k.data.reference} {k.data.title}</A> : "None"], ["Incident", incident.data ? <A key="n" href={`/soc/incidents/${incident.data.id}`}>{incident.data.reference} {incident.data.title}</A> : "None"], ["Finding", finding.data ? <A key="f" href={`/findings/${finding.data.id}`}>{finding.data.title}</A> : "None"], ["Engagement", engagement.data ? <A key="e" href={`/engagements/${engagement.data.id}`}>{engagement.data.name}</A> : "None"]]} />{patch.error && open !== "hold" && <Notice tone="crit">{patch.error.message}</Notice>}</Region>
          </div>
          <Region title="Description">{e.description ? <Markdown source={e.description} /> : <p className="text-ink-3">No description recorded.</p>}</Region>
        </Tab>
        <Tab id="custody"><Custody e={e} live={live} /></Tab>
        <Tab id="links"><Links e={e} live={live} q={links} onCopy={() => setOpen("copy")} /></Tab>
        <Tab id="notes"><Notes type="evidence" id={e.id} /></Tab>
      </Tabs>
      <RecordDialog open={open === "edit"} onClose={close} wide title="Edit evidence record" description="The file, hash, reference and collection time can’t be changed. Record a correction to those as a note." path="/evidence" record={e} fields={fields} refresh={["/evidence"]} />
      <Confirm open={open === "hold"} onClose={close} title={e.legal_hold ? "Release the legal hold?" : "Place a legal hold?"} action={e.legal_hold ? "Release legal hold" : "Place legal hold"} busy={patch.isPending} error={patch.error} onConfirm={() => patch.mutate({ legal_hold: !e.legal_hold })}>{e.legal_hold ? <p>{e.reference} can then be disposed of once its retention date has passed. Release a hold only when the person who asked for it agrees.</p> : <p>{e.reference} can’t be disposed of until the hold is released.</p>}</Confirm>
      {open === "download" && <Dialog open onClose={close} title={`Download ${e.reference}?`} footer={<><Button onClick={close}>Cancel</Button><Button kind="primary" icon={Download} onClick={() => { close(); void download(e.file_id).then(() => refresh("/evidence")).catch((x) => toast(x.message, "crit")); }}>Download file</Button></>}><div className="space-y-3 text-ink-2"><p>The download is added to the chain of custody under your name.</p><p>Treat the file as hostile. Open it only on a system meant for analysis, and register anything you produce from it as a working copy.</p></div></Dialog>}
      {open === "copy" && <Register parent={e} onClose={close} onDone={(x) => { close(); router.push(`/forensics/evidence/${x.id}`); }} />}
      {open === "dispose" && <Dispose e={e} k={k.data} onClose={close} />}
    </Page>
  );
}

/* --- Custody: entries are added, never edited --- */
const ACTIONS = [{ value: "transferred", label: "Transferred to someone else" }, { value: "accessed", label: "Accessed" }, { value: "analysed", label: "Analysed" }, { value: "returned", label: "Returned" }];
function Custody({ e, live }: { e: Row; live: boolean }) {
  const q = useGet<{ items: Row[] }>(`/evidence/${e.id}/custody`), me = useMe(); const [open, setOpen] = useState(false);
  return (
    <Region className="border-t-0" title="Chain of custody" note="Times are in UTC. Entries can’t be edited or removed. If one is wrong, add another that corrects it." actions={live && <Button small icon={Plus} onClick={() => setOpen(true)}>Record custody event</Button>}>
      <Load q={q}>{({ items }) => <Table label="Chain of custody" rows={items} cols={[{ key: "occurred_at", label: "When", render: (c) => <span className="data">{utc(c.occurred_at)}</span> }, { key: "action", label: "Action", hide: "sm", render: (c) => words(c.action) }, { key: "to_party", label: "From and to", hide: "sm", render: (c) => party(c) || "–" }, { key: "reason", label: "Reason", className: "min-w-52 max-w-md [overflow-wrap:anywhere]", render: (c) => <><span className="block font-medium sm:hidden">{words(c.action)}</span>{c.reason ?? "–"}{party(c) && <span className="block text-cap text-ink-3 sm:hidden">{party(c)}</span>}{c.sha256 && c.sha256 !== e.sha256 && <span className="data mt-1 block text-crit">Read as {c.sha256}</span>}</> }, { key: "actor", label: "Recorded by", hide: "md", render: (c) => c.actor ?? (c.actor_id ? "Former member" : "Automatic check") }]} />}</Load>
      <RecordDialog open={open} onClose={() => setOpen(false)} title="Record custody event" path={`/evidence/${e.id}/custody`} refresh={["/evidence"]} submit="Add to custody record" description="This can’t be edited once it is saved." fields={[{ name: "action", label: "Action", type: "select", options: ACTIONS }, { name: "from_party", label: "Handed over by", half: true, default: me.display_name ?? me.email, help: "Needed for a transfer" }, { name: "to_party", label: "Received by", half: true, help: "Needed for a transfer" }, { name: "reason", label: "Reason", required: true, placeholder: "Handed to the forensic laboratory for imaging" }, { name: "occurred_at", label: "When", type: "datetime", help: "Your local time. Leave blank for now." }]} />
    </Region>
  );
}

/* --- Links --- */
const OUT: Record<string, string> = { derived_from: "Derived from", duplicates: "Duplicates", corroborates: "Corroborates", contradicts: "Contradicts", related: "Related to" }, IN: Record<string, string> = { derived_from: "Source of", duplicates: "Duplicated by", corroborates: "Corroborated by", contradicts: "Contradicted by", related: "Related to" };
function Links({ e, live, q, onCopy }: { e: Row; live: boolean; q: { data?: { items: Row[] }; error: Error | null; refetch: () => unknown }; onCopy: () => void }) {
  const remove = useCan("records.delete"); const [open, setOpen] = useState(false), [gone, setGone] = useState<Row | null>(null); const all = useGet<List>(open ? list("/evidence") : null);
  // The link to the original is part of the registration, so it stays.
  const fixed = (l: Row) => l.relationship === "derived_from" && (l.outgoing ? l.other_id === e.parent_id : l.other_id !== e.parent_id);
  return (
    <Region className="border-t-0" title="Derived and linked evidence" note="Originals are never replaced. Anything made from one is registered as its own item." actions={live && <><Button small onClick={onCopy}>Register working copy</Button><Button small icon={Plus} onClick={() => setOpen(true)}>Link evidence</Button></>}>
      <Load q={q} rows={3}>{({ items }) => <Table label="Linked evidence" rows={items} href={(l) => `/forensics/evidence/${l.other_id}`} empty={<Empty title="Nothing linked">Register a working copy, or link another item that supports or contradicts this one.</Empty>} cols={[{ key: "title", label: "Item", render: (l) => <><span className="data mr-2 text-ink-3">{l.reference}</span>{l.title}</> }, { key: "relationship", label: `How ${e.reference} relates to it`, render: (l) => (l.outgoing ? OUT : IN)[l.relationship] }, { key: "notes", label: "Notes", hide: "md", className: "max-w-md text-ink-2 [overflow-wrap:anywhere]" },
        ...(live && remove ? [{ key: "id", label: "Actions", className: "w-10 pr-0 text-right", render: (l: Row) => !fixed(l) && <span className="relative z-10"><IconButton small icon={Trash2} label={`Remove link to ${l.reference}`} onClick={() => setGone(l)} /></span> }] : [])]} />}</Load>
      <RecordDialog open={open && !!all.data} onClose={() => setOpen(false)} title="Link evidence" path="/evidence-links" extra={{ evidence_id: e.id }} refresh={["/evidence"]} submit="Link evidence" fields={[{ name: "relationship", label: `How ${e.reference} relates to the other item`, type: "select", options: Object.entries(OUT).filter(([v]) => v !== "derived_from").map(([value, label]) => ({ value, label: label.toLowerCase() })) }, { name: "related_id", label: "Item", type: "select", blank: "Choose an item", required: true, options: (all.data?.items ?? []).filter((x) => x.id !== e.id).map((x) => ({ value: x.id, label: `${x.reference} ${x.title}` })) }, { name: "notes", label: "Notes", type: "textarea" }]} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/evidence-links/${gone.id}`} what="link" refresh={["/evidence"]}><p>The link to {gone.reference} is removed. Both items are kept.</p></DeleteDialog>}
    </Region>
  );
}

/* --- Disposal --- */
function Dispose({ e, k, onClose }: { e: Row; k?: Row; onClose: () => void }) {
  const toast = useToast(); const [reason, setReason] = useState(""), [typed, setTyped] = useState(""); const captures = useGet<List>(e.file_id ? `/captures?file_id=${e.file_id}` : null), shared = !!captures.data?.total, blocked = holds(e, k);
  const m = useSend<Row, void>("POST", `/evidence/${e.id}/dispose`, { body: () => ({ reason: reason.trim(), confirm: e.reference }), refresh: ["/evidence", "/files", "/usage", "/cases"], onSuccess: () => { toast(`${e.reference} disposed of`); onClose(); } });
  return (
    <Dialog open onClose={onClose} title={`Dispose of ${e.reference}?`} footer={<><Button onClick={onClose}>{blocked.length ? "Close" : "Cancel"}</Button>{!blocked.length && <Button kind="danger" type="submit" form="dispose" busy={m.isPending} disabled={typed.trim() !== e.reference || !reason.trim() || (!!e.file_id && !captures.data)}>Dispose of evidence</Button>}</>}>
      {blocked.length ? <Notice tone="warn" title="This item can’t be disposed of now">{blocked.map((b) => <p key={b}>{b}</p>)}{e.retention_until && <p>Keep until: {day(e.retention_until)}</p>}</Notice>
        : <form id="dispose" className="space-y-4 text-ink-2" onSubmit={(x) => { x.preventDefault(); m.mutate(); }}>
          <p>{!e.file_id ? "The item is marked as disposed of." : shared ? `The item is marked as disposed of. Its file is also used by ${plural(captures.data!.total, "packet capture")}, so the file itself is kept there.` : <>The stored file <strong className="text-ink [overflow-wrap:anywhere]">{e.file_name}</strong> is permanently deleted.</>} The record, hash and custody history are kept. This can’t be undone.</p>
          <Field label="Reason" required help="Added to the chain of custody">{(p) => <Textarea {...p} rows={2} maxLength={300} value={reason} onChange={(x) => setReason(x.target.value)} />}</Field>
          <Field label={`Type ${e.reference} to confirm`} required>{(p) => <Input {...p} className="font-mono" value={typed} onChange={(x) => setTyped(x.target.value)} autoComplete="off" />}</Field>
          {m.error && <Notice tone="crit" title="Not disposed of">{m.error.message}</Notice>}
        </form>}
    </Dialog>
  );
}
