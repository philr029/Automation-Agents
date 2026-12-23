"use client";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useGet } from "@/lib/api";
import { day, overdue, plural } from "@/lib/format";
import { useCan } from "@/lib/me";
import { DeleteDialog, RecordDialog } from "../record-form";
import { Empty, IconButton, LinkButton, Load, Menu, Select, Status, Table } from "../ui";
import { REVIEW, ReviewSelect, SeverityMark, useFilters } from "./shared";

export function Saved() {
  const [p, set] = useFilters(), status = p.get("status") ?? "", can = useCan(), canDelete = useCan("records.delete") && can, [edit, setEdit] = useState<any>(null), [drop, setDrop] = useState<any>(null);
  const q = useGet<{ items: any[]; total: number }>(`/saved-advisories?limit=500${status ? `&status=${status}` : ""}`, { placeholderData: (x: any) => x });
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><Select aria-label="Review status" blank="All review statuses" className="w-52" value={status} onChange={(e) => set({ status: e.target.value })} options={REVIEW} />{q.data && <p className="text-label text-ink-3">{plural(q.data.total, "saved advisory", "saved advisories")}</p>}</div>
      <Load q={q}>{(d) => <Table label="Saved advisories" rows={d.items} href={(r) => `/intel/${r.advisory_id}`} cols={[
        { key: "advisory_title", label: "Advisory", render: (r) => <><span className="line-clamp-2 max-w-[68ch]">{r.advisory_title}</span><span className="data font-normal text-ink-3">{r.external_id}</span>{r.notes && <span className="mt-0.5 line-clamp-2 max-w-[68ch] text-cap font-normal text-ink-2">{r.notes}</span>}</> },
        { key: "status", label: "Review status", render: (r) => can ? <ReviewSelect id={r.id} value={r.status} title={r.external_id} /> : <Status value={r.status} /> },
        { key: "severity", label: "Severity", hide: "sm", render: (r) => <SeverityMark value={r.severity} /> },
        { key: "due_on", label: "Due (CISA)", hide: "md", render: (r) => r.due_on ? <span className={overdue(r.due_on) && ["to_review", "reviewing"].includes(r.status) ? "text-warn" : ""}>{day(r.due_on)}</span> : "–" },
        { key: "created_at", label: "Saved", hide: "md", className: "whitespace-nowrap", render: (r) => day(r.created_at) },
        { key: "menu", label: "Actions", render: (r) => can && <span className="relative z-10"><Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${r.external_id}`} />} items={[{ label: "Edit review notes", icon: Pencil, onSelect: () => setEdit(r) }, canDelete && { label: "Remove from saved", icon: Trash2, danger: true, onSelect: () => setDrop(r) }]} /></span> },
      ]} empty={status ? <Empty title="Nothing has this status">Choose another review status.</Empty> : <Empty title="No saved advisories" action={<LinkButton href="/intel">Browse advisories</LinkButton>}>Save an advisory to track whether you have checked it and what you decided.</Empty>} />}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title="Review notes" description={edit?.external_id} path="/saved-advisories" record={edit} refresh={["/saved-advisories", "/intel/advisories"]} fields={[{ name: "status", label: "Review status", type: "select", options: REVIEW }, { name: "notes", label: "Notes", type: "textarea", rows: 6, help: "What you checked and what you decided." }]} />
      {drop && <DeleteDialog open onClose={() => setDrop(null)} path={`/saved-advisories/${drop.id}`} what="saved advisory" refresh={["/saved-advisories", "/intel/advisories"]}><p>This removes your review status and notes for <span className="data">{drop.external_id}</span>. The advisory itself stays available.</p></DeleteDialog>}
    </>
  );
}
