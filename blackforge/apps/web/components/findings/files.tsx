"use client";
import { Download, Eye, EyeOff, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, download, upload, useGet, useRefresh } from "@/lib/api";
import { bytes, day, plural } from "@/lib/format";
import { useCan } from "@/lib/me";
import { DeleteDialog } from "../record-form";
import { Bar, Button, Demo, Empty, IconButton, Load, Region, useToast } from "../ui";
import type { Row } from "./data";

/** Raster formats every browser decodes. The type comes from the bytes, never from the file name. */
function imageType(b: Uint8Array): string | null {
  const s = String.fromCharCode(...b.slice(0, 12));
  return s.startsWith("\x89PNG\r\n\x1a\n") ? "image/png" : s.startsWith("\xff\xd8\xff") ? "image/jpeg" : /^GIF8[79]a/.test(s) ? "image/gif" : s.startsWith("RIFF") && s.slice(8) === "WEBP" ? "image/webp" : null;
}
const LIMIT = 20 * 1024 * 1024, looksLikeImage = (f: Row) => /\.(png|jpe?g|gif|webp)$/i.test(f.original_name);

export function Files({ id }: { id: string }) {
  const q = useGet<{ items: Row[] }>(`/files?entity_type=finding&entity_id=${id}`), write = useCan(), refresh = useRefresh(), toast = useToast(), pick = useRef<HTMLInputElement>(null);
  const [at, setAt] = useState<{ name: string; done: number } | null>(null), [failed, setFailed] = useState<string[]>([]);
  async function send(files: File[]) {
    if (!files.length || at) return; const bad: string[] = []; let good = 0; setFailed([]);
    for (const f of files) { setAt({ name: f.name, done: 0 }); try { await upload(f, "attachment", { entity_type: "finding", entity_id: id }, (done) => setAt({ name: f.name, done })); good++; } catch (e) { bad.push(`${f.name}: ${(e as Error).message}`); } }
    setAt(null); setFailed(bad); if (good) toast(`${plural(good, "file")} uploaded`); void refresh("/files", "/usage"); if (pick.current) pick.current.value = "";
  }
  return (
    <Region className="border-t-0" title="Attachments and screenshots" note="Check screenshots for names, passwords and other people’s data before uploading." actions={write && <><input ref={pick} type="file" multiple hidden aria-label="Attach files" onChange={(e) => void send([...(e.target.files ?? [])])} /><Button small icon={Upload} busy={!!at} onClick={() => pick.current?.click()}>Attach files</Button></>}>
      {at && <div className="mb-3 max-w-sm" role="status"><p className="mb-1 text-label text-ink-2 [overflow-wrap:anywhere]">Uploading {at.name}</p><Bar label={`Uploading ${at.name}`} value={at.done * 100} /></div>}
      {failed.length > 0 && <div role="alert" className="mb-3 text-label text-crit">{failed.map((f) => <p key={f} className="[overflow-wrap:anywhere]">{f}</p>)}</div>}
      <Load q={q} rows={3}>{({ items }) => items.length ? <ul>{items.map((f) => <File key={f.id} f={f} write={write} />)}</ul> : <Empty title="No files attached">Add screenshots or tool output that show the weakness. Images stay hidden until you choose to show them.</Empty>}</Load>
    </Region>
  );
}
function File({ f, write }: { f: Row; write: boolean }) {
  const remove = useCan("records.delete"), toast = useToast(); const [gone, setGone] = useState(false), [src, setSrc] = useState<string | null>(null), [state, setState] = useState<"idle" | "loading">("idle"), [error, setError] = useState<string | null>(null);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  async function show() {
    if (src) return setSrc(null); setState("loading"); setError(null);
    try {
      if (f.size_bytes > LIMIT) throw new Error(`Images over ${bytes(LIMIT)} are not shown here. Download it instead.`);
      const { url } = await api<{ url: string }>(`/files/${f.id}/link`, { method: "POST", body: {} }); const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
      if (!r.ok) throw new Error("The image could not be fetched. Try again."); const data = await r.arrayBuffer(), type = imageType(new Uint8Array(data, 0, Math.min(12, data.byteLength)));
      if (!type) throw new Error("The contents of this file are not a supported image, so it is not shown."); setSrc(URL.createObjectURL(new Blob([data], { type })));
    } catch (e) { setError((e as Error).message); } finally { setState("idle"); }
  }
  return (
    <li className="border-b border-line py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><div className="min-w-0 flex-1 basis-52"><p className="text-label font-medium [overflow-wrap:anywhere]">{f.original_name} {f.is_demo && <Demo />}</p><p className="text-cap text-ink-3">{bytes(f.size_bytes)} · added {day(f.created_at)}</p></div>
        <div className="flex items-center">{looksLikeImage(f) && <Button small kind="quiet" busy={state === "loading"} icon={src ? EyeOff : Eye} aria-expanded={!!src} aria-label={`${src ? "Hide" : "Show"} image ${f.original_name}`} onClick={() => void show()}>{src ? "Hide image" : "Show image"}</Button>}<IconButton small icon={Download} label={`Download ${f.original_name}`} onClick={() => void download(f.id).catch((e) => toast(e.message, "crit"))} />{write && remove && <IconButton small icon={Trash2} label={`Delete ${f.original_name}`} onClick={() => setGone(true)} />}</div></div>
      {error && <p role="alert" className="mt-1 text-label text-crit">{error}</p>}
      {src && <img src={src} alt={`Attachment ${f.original_name}`} className="mt-3 h-auto max-h-[70dvh] max-w-full rounded-md border border-line object-contain" onError={() => { setSrc(null); setError("This image is damaged and can’t be shown."); }} />}
      <DeleteDialog open={gone} onClose={() => setGone(false)} path={`/files/${f.id}`} what="file" refresh={["/files", "/usage"]}><p><strong className="text-ink [overflow-wrap:anywhere]">{f.original_name}</strong> is removed from storage. This can’t be undone.</p></DeleteDialog>
    </li>
  );
}
