"use client";
import { Download, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { download, upload, useGet, useRefresh, type Uploaded } from "@/lib/api";
import { bytes, day, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { DeleteDialog } from "../record-form";
import { Bar, Button, Demo, Empty, IconButton, Load, Notice, Region, Table, useToast } from "../ui";
import type { Row } from "./fields";

/** One file at a time, sent straight to private storage, with progress and a clear failure. */
export function UploadButton({ label, purpose, engagement, onDone, small = true }: { label: string; purpose: "attachment" | "authorisation"; engagement: string; onDone?: (f: Uploaded) => unknown; small?: boolean }) {
  const pick = useRef<HTMLInputElement>(null), refresh = useRefresh(), toast = useToast(); const [at, setAt] = useState<number | null>(null), [error, setError] = useState<string | null>(null);
  async function send(file?: File) {
    if (!file) return; setError(null); setAt(0);
    try { const f = await upload(file, purpose, { entity_type: "engagement", entity_id: engagement }, setAt); await onDone?.(f); toast(`${f.original_name} uploaded`); }
    catch (e) { setError((e as Error).message); } finally { setAt(null); void refresh("/files", "/usage"); if (pick.current) pick.current.value = ""; }
  }
  return <div className="min-w-0"><input ref={pick} type="file" hidden aria-label={label} onChange={(e) => void send(e.target.files?.[0])} /><Button small={small} icon={Upload} busy={at !== null} onClick={() => pick.current?.click()}>{at === null ? label : `Uploading ${Math.round(at * 100)}%`}</Button>{at !== null && <div className="mt-1.5"><Bar label="Upload progress" value={at * 100} /></div>}{error && <p role="alert" className="mt-1 max-w-72 text-cap text-crit">{error}</p>}</div>;
}
export function Files({ id }: { id: string }) {
  const q = useGet<{ items: Row[] }>(`/files?entity_type=engagement&entity_id=${id}`), write = useCan(), remove = useCan("records.delete"), toast = useToast(); const [gone, setGone] = useState<Row | null>(null);
  return (
    <Region className="border-t-0" title="Files" note="Private to this workspace. Files are only ever downloaded, never opened here." actions={write && <UploadButton label="Upload file" purpose="attachment" engagement={id} />}>
      <Load q={q} rows={3}>{({ items }) => <Table label="Files" rows={items} empty={<Empty title="No files yet">Add the statement of work, client documents or a delivered report.</Empty>} cols={[
        { key: "original_name", label: "File", render: (f) => <span>{f.original_name}{f.is_demo && <> <Demo /></>}</span> }, { key: "purpose", label: "Kind", hide: "sm", render: (f) => (f.purpose === "authorisation" ? "Signed authorisation" : words(f.purpose)) }, { key: "size_bytes", label: "Size", num: true, render: (f) => bytes(f.size_bytes) }, { key: "created_at", label: "Added", hide: "md", render: (f) => day(f.created_at) },
        { key: "sha256", label: "SHA-256", hide: "lg", render: (f) => <span className="data [overflow-wrap:anywhere]">{f.sha256}</span> },
        { key: "id", label: "Actions", className: "pr-0 text-right", render: (f) => <span className="inline-flex"><IconButton small icon={Download} label={`Download ${f.original_name}`} onClick={() => void download(f.id).catch((e) => toast(e.message, "crit"))} />{write && remove && <IconButton small icon={Trash2} label={`Delete ${f.original_name}`} onClick={() => setGone(f)} />}</span> },
      ]} />}</Load>
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/files/${gone.id}`} what="file" refresh={["/files", "/authorisations", "/usage"]}><p><strong className="text-ink [overflow-wrap:anywhere]">{gone.original_name}</strong> is removed from storage. This can’t be undone.</p>{gone.purpose === "authorisation" && <Notice tone="warn">This is a signed authorisation. Its record stays, but without the document that supports it.</Notice>}</DeleteDialog>}
    </Region>
  );
}
