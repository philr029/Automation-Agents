"use client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useGet } from "@/lib/api";
import { time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Markdown } from "./markdown";
import { DeleteDialog, RecordDialog } from "./record-form";
import { Button, Demo, Empty, IconButton, Load, Region } from "./ui";

interface Note { id: string; body: string; created_by: string | null; created_at: string; updated_at: string; is_demo: boolean }
/** Working notes on one record. */
export function Notes({ type, id }: { type: "engagement" | "finding" | "case" | "evidence" | "capture" | "alert" | "incident"; id: string }) {
  const path = `/notes?entity_type=${type}&entity_id=${id}&limit=500`, q = useGet<{ items: Note[] }>(path), people = useGet<{ items: { id: string; display_name: string | null; email: string }[] }>("/members");
  const write = useCan(), remove = useCan("records.delete"); const [edit, setEdit] = useState<Note | "new" | null>(null), [gone, setGone] = useState<Note | null>(null);
  const who = (u: string | null) => { const p = people.data?.items.find((x) => x.id === u); return p ? p.display_name || p.email : "Former member"; };
  const add = write && <Button small icon={Plus} onClick={() => setEdit("new")}>Add note</Button>;
  return (
    <Region className="border-t-0" title="Notes" note="Working notes. Markdown is supported." actions={add}>
      <Load q={q} rows={3}>{({ items }) => items.length ? <ul>{items.map((n) => (
        <li key={n.id} className="border-b border-line py-4 first:pt-0 last:border-0">
          <div className="mb-1.5 flex min-h-8 items-center gap-2 text-cap text-ink-3"><span className="min-w-0">{who(n.created_by)} · {time(n.created_at)}{+new Date(n.updated_at) - +new Date(n.created_at) > 1000 && " · edited"}</span>{n.is_demo && <Demo />}
            <span className="ml-auto flex">{write && <IconButton small icon={Pencil} label="Edit note" onClick={() => setEdit(n)} />}{write && remove && <IconButton small icon={Trash2} label="Delete note" onClick={() => setGone(n)} />}</span></div>
          <Markdown source={n.body} />
        </li>))}</ul> : <Empty title="No notes yet">Record what you checked, who you spoke to and anything still to confirm.</Empty>}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "Add note" : "Edit note"} wide path="/notes" record={edit === "new" ? null : edit} extra={edit === "new" ? { entity_type: type, entity_id: id } : undefined} refresh={["/notes"]} submit={edit === "new" ? "Add note" : undefined}
        fields={[{ name: "body", label: "Note", type: "textarea", required: true, rows: 12, help: "Markdown is supported. Do not paste passwords or live credentials." }]} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/notes/${gone.id}`} what="note" refresh={["/notes"]} />}
    </Region>
  );
}
