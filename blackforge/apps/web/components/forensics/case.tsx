"use client";
import { FileText, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { day, plural, today, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { Markdown } from "../markdown";
import { DeleteDialog, RecordDialog } from "../record-form";
import { Button, Confirm, Demo, Dialog, Empty, Facts, IconButton, LinkButton, Load, Menu, Notice, Page, Region, Status, Tab, Table, Tabs, useToast } from "../ui";
import { Integrity, Limits, caseFields, list, useCase, useTimeline, type Event, type List, type Row } from "./data";
import { Notes } from "../notes";
import { Register } from "./register";

const TABS = ["overview", "evidence", "timeline", "notes"];
export function ForensicCase({ id }: { id: string }) {
  const q = useCase(id);
  return q.data ? <Detail k={q.data} /> : <Page title="Case" back={{ href: "/forensics", label: "Forensics" }}><Load q={q}>{() => null}</Load></Page>;
}
function Detail({ k }: { k: Row }) {
  const router = useRouter(), manage = useCan("evidence.manage"), remove = useCan("records.delete"), toast = useToast(); const [raw, setTab] = useParam("tab", "overview"), tab = TABS.includes(raw) ? raw : "overview"; const [open, setOpen] = useState<"edit" | "hold" | "register" | "delete" | null>(null), close = () => setOpen(null);
  const evidence = useGet<List>(list(`/evidence?case_id=${k.id}`)), items = evidence.data?.items ?? [], failed = items.filter((e) => e.last_verified_ok === false && e.status !== "disposed");
  const hold = useSend<Row, { legal_hold: boolean }>("PATCH", `/cases/${k.id}`, { refresh: ["/cases"], onSuccess: (r) => { toast(r.legal_hold ? "Legal hold placed" : "Legal hold released"); close(); } });
  return (
    <Page back={{ href: "/forensics", label: "Forensics" }} title={k.title} sub={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="data">{k.reference}</span><Status value={k.status} tone={k.status === "open" ? "cyan" : undefined} />{k.legal_hold && <Status tone="warn">Legal hold</Status>}{k.is_demo && <Demo />}</span>}
      actions={<>{manage && <Button kind="primary" icon={Plus} onClick={() => setOpen("register")}>Register evidence</Button>}<LinkButton icon={FileText} href={`/reports?tab=preview&template=evidence&subject=${k.id}`}>Case report</LinkButton>{manage && <Button icon={Pencil} onClick={() => setOpen("edit")}>Edit</Button>}
        {manage && <Menu trigger={<IconButton icon={MoreHorizontal} label="More actions" />} items={[{ label: k.legal_hold ? "Release legal hold" : "Place legal hold", onSelect: () => { hold.reset(); setOpen("hold"); } }, remove && { label: "Delete case", icon: Trash2, danger: true, onSelect: () => setOpen("delete") }]} />}</>}>
      <Limits />
      {failed.length > 0 && <Notice tone="crit" title={`${plural(failed.length, "item")} failed the latest integrity check`}><p>{failed.map((e, i) => <span key={e.id}>{i > 0 && ", "}<Link className="text-cyan underline underline-offset-2" href={`/forensics/evidence/${e.id}`}>{e.reference}</Link></span>)}. The stored file no longer matches its registered hash. Do not rely on it until you know why.</p></Notice>}
      <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ id: t, label: words(t), count: t === "evidence" ? evidence.data?.total : undefined }))}>
        <Tab id="overview"><div className="grid gap-x-10 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Region className="border-t-0" title="Description">{k.description ? <Markdown source={k.description} /> : <p className="text-ink-3">Not written yet. Say what happened, who asked for the work and what it covers.</p>}</Region>
          <Region title="Details" className="border-t-0 max-xl:order-first"><Facts className="sm:grid-cols-2 xl:grid-cols-1" rows={[["Lead", k.lead_name], ["Opened", day(k.opened_on)], ["Closed", day(k.closed_on)], ["Keep until", day(k.retention_until)], ["Legal hold", k.legal_hold ? <Status tone="warn">On hold</Status> : "None"], ["Evidence", evidence.data ? plural(evidence.data.total, "item") : "–"]]} /><p className="mt-3 text-cap text-ink-3">A hold on the case blocks disposal of everything in it. The case’s “keep until” date is only a suggestion for new items: each item’s own date decides when it can be disposed of.</p></Region></div></Tab>
        <Tab id="evidence"><Load q={evidence}>{({ items: rows }) => <Table label="Evidence in this case" rows={rows} href={(e) => `/forensics/evidence/${e.id}`} empty={<Empty title="No evidence in this case">Register a file or physical item, or edit an existing item to add it to this case.</Empty>} cols={[
          { key: "title", label: "Item", render: (e) => <><span className="data mr-2 text-ink-3">{e.reference}</span>{e.title}</> }, { key: "last_verified_ok", label: "Integrity", render: (e) => <Integrity e={e} /> }, { key: "status", label: "Status", hide: "sm", render: (e) => <Status value={e.status} /> }, { key: "collected_at", label: "Collected (UTC)", hide: "md", render: (e) => <span className="data whitespace-nowrap">{utc(e.collected_at)}</span> }, { key: "retention_until", label: "Keep until", hide: "lg", render: (e) => day(e.retention_until) }, { key: "legal_hold", label: "Legal hold", hide: "lg", render: (e) => (e.legal_hold ? <Status tone="warn">On hold</Status> : "None") }]} />}</Load></Tab>
        <Tab id="timeline"><Timeline k={k} evidence={evidence.data?.items} /></Tab>
        <Tab id="notes"><Notes type="case" id={k.id} /></Tab>
      </Tabs>
      <RecordDialog open={open === "edit"} onClose={close} title="Edit case" path="/cases" record={k} refresh={["/cases"]} fields={[...caseFields, { name: "closed_on", label: "Closed on", type: "date", half: true, help: "Set to today when you close the case, if left blank" }]} before={(b) => (b.status === "closed" && !k.closed_on && !b.closed_on ? { ...b, closed_on: today() } : b.status && b.status !== "closed" && k.closed_on && !("closed_on" in b) ? { ...b, closed_on: null } : b)} />
      <Confirm open={open === "hold"} onClose={close} title={k.legal_hold ? "Release the legal hold?" : "Place a legal hold?"} action={k.legal_hold ? "Release legal hold" : "Place legal hold"} busy={hold.isPending} error={hold.error} onConfirm={() => hold.mutate({ legal_hold: !k.legal_hold })}>{k.legal_hold ? <p>Items in {k.reference} can then be disposed of once their own holds and retention dates allow it. Release a hold only when the person who asked for it agrees.</p> : <p>Nothing in {k.reference} can be disposed of until the hold is released.</p>}</Confirm>
      {evidence.data?.total ? <Dialog open={open === "delete"} onClose={close} title={`${k.reference} can’t be deleted`} footer={<Button onClick={close}>Close</Button>}><div className="text-ink-2"><p>{k.reference} still holds {plural(evidence.data.total, "item")} of evidence, so it can’t be deleted. Close it instead.</p></div></Dialog>
        : <DeleteDialog open={open === "delete"} onClose={close} path={`/cases/${k.id}`} what="case" refresh={["/cases"]} onDeleted={() => router.push("/forensics")}><p><strong className="text-ink">{k.reference} {k.title}</strong> is deleted. This can’t be undone.</p></DeleteDialog>}
      {open === "register" && <Register caseId={k.id} onClose={close} onDone={(e) => { close(); router.push(`/forensics/evidence/${e.id}`); }} />}
    </Page>
  );
}
const SOURCES: Event["source"][] = ["Case", "Custody", "Incident", "Notes"];
function Timeline({ k, evidence }: { k: Row; evidence?: Row[] }) {
  const q = useTimeline(k, evidence); const [off, setOff] = useState<string[]>([]);
  return <Region className="border-t-0" title="Combined timeline" note="Oldest first, in UTC. Case dates have no time recorded. Edit the record itself to change an entry."><Load q={q} rows={6}>{(all) => { const has = SOURCES.filter((s) => all.some((e) => e.source === s)), rows = all.filter((e) => !off.includes(e.source)); return <>
    <div role="group" aria-label="Show entries from" className="mb-3 flex flex-wrap gap-x-5 gap-y-1">{has.map((s) => <label key={s} className="inline-flex min-h-6 cursor-pointer items-center gap-2 text-label text-ink-2 pointer-coarse:min-h-11"><input type="checkbox" className="size-4 accent-[var(--bf-cyan)]" checked={!off.includes(s)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== s) : [...off, s])} />{s} <span className="text-ink-3 tabular-nums">{all.filter((e) => e.source === s).length}</span></label>)}</div>
    {rows.length ? <ol>{rows.map((e) => <li key={e.id} className="grid gap-x-6 gap-y-0.5 border-t border-line py-3 sm:grid-cols-[180px_90px_minmax(0,1fr)]"><time dateTime={e.at} className="data text-ink-2">{e.source === "Case" ? e.at.slice(0, 10) : utc(e.at)}</time><span className="text-label text-ink-3">{e.source}</span><div className="min-w-0"><p className="text-label font-medium [overflow-wrap:anywhere]">{e.href ? <Link href={e.href} className="hover:underline">{e.title}</Link> : e.title}</p>{e.detail && <p className="mt-0.5 line-clamp-4 max-w-[80ch] whitespace-pre-wrap text-label text-ink-2 [overflow-wrap:anywhere]">{e.detail}</p>}{e.who && <p className="mt-0.5 text-cap text-ink-3">{e.who}</p>}</div></li>)}</ol> : <p className="py-4 text-ink-3">Every source is switched off.</p>}</>; }}</Load></Region>;
}
