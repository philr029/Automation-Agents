"use client";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { DeleteDialog, RecordDialog, type F } from "@/components/record-form";
import { Markdown } from "@/components/markdown";
import { Button, IconButton, Load, Region } from "@/components/ui";
import { useGet } from "@/lib/api";
import { ago, utc } from "@/lib/format";
import { useCan } from "@/lib/me";

const FIELDS: F[] = [{ name: "body", label: "Note", type: "textarea", required: true, rows: 8, help: "Markdown works here." }];
type Note = { id: string; body: string; created_by: string; created_at: string; updated_at: string };
export function CaptureNotes({ id }: { id: string }) {
  const q = useGet<{ items: Note[] }>(`/notes?entity_type=capture&entity_id=${id}`), who = useGet<{ items: { id: string; display_name: string | null; email: string }[] }>("/members", { staleTime: 300_000 }), can = useCan(), del = useCan("records.delete"), [edit, setEdit] = useState<Note | "new" | null>(null), [gone, setGone] = useState<string | null>(null), record = edit && edit !== "new" ? edit : null;
  const name = (u: string) => { const m = who.data?.items.find((x) => x.id === u); return m ? m.display_name || m.email : who.data ? "Former member" : "…"; };
  return (
    <Region title="Notes" className="border-t-0" actions={can && <Button small onClick={() => setEdit("new")}>Add note</Button>}>
      <Load q={q} rows={2}>{(d) => d.items.length ? <ul>{d.items.map((n) => <li key={n.id} className="border-b border-line py-3 first:pt-0 last:border-0"><div className="mb-1 flex min-h-7 items-center gap-2 text-cap text-ink-3"><span className="font-medium text-ink-2">{name(n.created_by)}</span><time dateTime={n.created_at} title={utc(n.created_at)}>{ago(n.created_at)}</time>{n.updated_at !== n.created_at && <span>edited</span>}{can && <span className="ml-auto flex"><IconButton small icon={Pencil} label="Edit note" onClick={() => setEdit(n)} />{del && <IconButton small icon={Trash2} label="Delete note" onClick={() => setGone(n.id)} />}</span>}</div><Markdown source={n.body} /></li>)}</ul> : <p className="text-label text-ink-3">No notes yet.</p>}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={record ? "Edit note" : "Add note"} path="/notes" fields={FIELDS} record={record} extra={record ? {} : { entity_type: "capture", entity_id: id }} refresh={["/notes"]} />
      <DeleteDialog open={!!gone} onClose={() => setGone(null)} path={`/notes/${gone}`} what="note" refresh={["/notes"]} />
    </Region>
  );
}
