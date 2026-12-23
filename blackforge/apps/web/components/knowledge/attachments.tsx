"use client";
import { Paperclip, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { download, upload, useGet, useRefresh, type ApiError } from "@/lib/api";
import { bytes, day } from "@/lib/format";
import { useCan } from "@/lib/me";
import { DeleteDialog } from "../record-form";
import { Bar, Button, IconButton, Load, Region, useToast } from "../ui";
import type { D } from "./common";

export function Attachments({ id }: { id: string }) {
  const path = `/files?entity_type=kb_article&entity_id=${id}`, q = useGet<{ items: D[] }>(path), can = useCan(), canDelete = useCan("records.delete"), refresh = useRefresh(), toast = useToast(), pick = useRef<HTMLInputElement>(null), [busy, setBusy] = useState<{ name: string; at: number } | null>(null), [error, setError] = useState(""), [drop, setDrop] = useState<D | null>(null);
  const add = async (files: FileList | null) => { setError(""); for (const f of files ?? []) { setBusy({ name: f.name, at: 0 }); try { await upload(f, "attachment", { entity_type: "kb_article", entity_id: id }, (at) => setBusy({ name: f.name, at })); toast(`${f.name} attached`); } catch (e) { setError(`${f.name}: ${(e as ApiError).message}`); } } setBusy(null); if (pick.current) pick.current.value = ""; void refresh("/files"); };
  return (
    <Region title="Attachments" flush actions={can && <><Button small kind="quiet" icon={Paperclip} disabled={!!busy} onClick={() => pick.current?.click()}>Attach</Button><input ref={pick} type="file" multiple tabIndex={-1} aria-label="Files to attach" className="sr-only" onChange={(e) => void add(e.target.files)} /></>}>
      {busy && <div className="py-2"><p className="mb-1 truncate text-cap text-ink-3">Uploading {busy.name}</p><Bar label={`Uploading ${busy.name}`} value={busy.at * 100} /></div>}
      {error && <p role="alert" className="py-2 text-cap text-crit [overflow-wrap:anywhere]">{error}</p>}
      <Load q={q} rows={1}>{({ items }) => items.length ? <ul>{items.map((f) => <li key={f.id} className="flex items-center gap-2 border-t border-line py-2"><button type="button" onClick={() => download(f.id).catch((e: Error) => toast(e.message, "crit"))} className="min-w-0 flex-1 text-left text-label"><span className="block hover:underline [overflow-wrap:anywhere]">{f.original_name}</span><span className="block text-cap text-ink-3">{bytes(f.size_bytes)} · {day(f.created_at)}</span></button>{canDelete && <IconButton small icon={Trash2} label={`Delete ${f.original_name}`} onClick={() => setDrop(f)} />}</li>)}</ul> : !busy && <p className="border-t border-line py-2 text-label text-ink-3">None. Files are stored privately and only ever downloaded, never opened here.</p>}</Load>
      <DeleteDialog open={!!drop} onClose={() => setDrop(null)} path={`/files/${drop?.id}`} what="attachment" refresh={["/files"]}><p>{drop?.original_name} will be removed from storage. This can’t be undone.</p></DeleteDialog>
    </Region>
  );
}
