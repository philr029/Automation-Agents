"use client";
import { FileUp, X } from "lucide-react";
import { useRef, useState } from "react";
import { api, upload, useRefresh } from "@/lib/api";
import { bytes, cx, plural } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Bar, Button, Dialog, Field, IconButton, Input, Notice, Toggle, useToast } from "../ui";

const LIMIT = 32 * 1024 * 1024;
export function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [label, setLabel] = useState(""), [files, setFiles] = useState<File[]>([]), [over, setOver] = useState(false), [keep, setKeep] = useState(false), [error, setError] = useState(""), [note, setNote] = useState(""), [step, setStep] = useState<{ text: string; done: number } | null>(null), pick = useRef<HTMLInputElement>(null), refresh = useRefresh(), toast = useToast(), canDelete = useCan("records.delete");
  const problem = (f: File) => (!/\.(csv|json)$/i.test(f.name) ? "Only CSV and JSON exports can be read." : f.size > LIMIT ? "Larger than 32 MB." : !f.size ? "This file is empty." : ""), bad = files.some(problem);
  // The browser empties its list when the input is reset, so take a copy first.
  const add = (list: FileList | null) => { const l = [...(list ?? [])]; if (!l.length) return; setError(""); setNote(files.length + l.length > 8 ? "You can import up to eight files at a time. The extra files were not added." : ""); setFiles((x) => [...x, ...l.filter((f) => !x.some((y) => y.name === f.name && y.size === f.size))].slice(0, 8)); };
  async function go() {
    setError(""); const ids: string[] = []; let id = "", left = 0;
    try {
      for (const [i, f] of files.entries()) { setStep({ text: `Uploading ${f.name}`, done: i / files.length }); ids.push((await upload(f, "import", undefined, (p) => setStep({ text: `Uploading ${f.name}`, done: (i + p) / files.length }))).id); }
      setStep({ text: "Reading the reports", done: 1 }); id = (await api<{ id: string }>("/microsoft/import", { method: "POST", body: { label: label.trim(), file_ids: ids } })).id;
    } catch (e) { setError((e as Error).message); }
    if (canDelete && (!id || !keep)) for (const f of ids) await api(`/files/${f}`, { method: "DELETE" }).catch(() => { left++; });
    setStep(null); void refresh("/usage", "/files");
    if (!id && left) setError((x) => `${x} ${plural(left, "uploaded file")} could not be deleted and still counts towards storage.`);
    if (id) { await refresh("/microsoft/snapshots"); toast(left ? `Snapshot created, but ${plural(left, "uploaded file")} could not be deleted` : "Snapshot created from your files", left ? "warn" : "good"); onDone(id); }
  }
  return (
    <Dialog open onClose={() => !step && onClose()} title="Import Microsoft reports" description="Files are read here, in isolation. Nothing is sent to Microsoft." footer={<><Button disabled={!!step} onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="msft-import" busy={!!step} disabled={!files.length || bad || !label.trim()}>Import reports</Button></>}>
      <form id="msft-import" onSubmit={(e) => { e.preventDefault(); void go(); }} className="space-y-5">
        <Field label="Snapshot name" required help="For example the tenant and the month.">{(p) => <Input {...p} value={label} maxLength={300} disabled={!!step} onChange={(e) => setLabel(e.target.value)} />}</Field>
        <div><p className="mb-1.5 text-label font-medium" id="msft-files">Report files</p>
          <input ref={pick} type="file" multiple accept=".csv,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!step) add(e.dataTransfer.files); }} className={cx("flex flex-wrap items-center gap-3 rounded-md border border-dashed px-4 py-4", over ? "border-cyan bg-raised" : "border-line-strong")}><Button icon={FileUp} disabled={!!step || files.length >= 8} onClick={() => pick.current?.click()}>Choose files</Button><span className="text-label text-ink-3">or drop them here. CSV or JSON, one of each type.</span></div>
          <p className="mt-1.5 text-cap text-ink-3">Users, guests, MFA registration, role assignments, licences, devices, Secure Score and Conditional Access. The type is recognised from the column names.</p>
          {files.length > 0 && <ul aria-labelledby="msft-files" className="mt-2">{files.map((f) => <li key={f.name + f.size} className="flex items-center gap-3 border-b border-line py-1.5"><span className="min-w-0 flex-1"><span className="block text-label [overflow-wrap:anywhere]">{f.name}</span><span className={cx("text-cap", problem(f) ? "text-crit" : "text-ink-3")}>{problem(f) || bytes(f.size)}</span></span><IconButton small icon={X} label={`Remove ${f.name}`} disabled={!!step} onClick={() => setFiles((x) => x.filter((y) => y !== f))} /></li>)}</ul>}
        </div>
        {canDelete ? <Toggle label="Keep the uploaded files" help="Exports name real people. The snapshot keeps totals and the accounts behind each recommendation, so the originals are deleted unless you keep them." checked={keep} onChange={setKeep} /> : <p className="text-cap text-ink-3">Your role cannot delete files, so the uploaded originals stay in the workspace.</p>}
        {step && <div role="status"><p className="mb-1.5 text-label text-ink-2 [overflow-wrap:anywhere]">{step.text}</p><Bar label="Import progress" value={step.done * 100} /></div>}
        {note && <Notice tone="warn">{note}</Notice>}
        {error && <Notice tone="crit" title="Nothing was imported">{error}</Notice>}
      </form>
    </Dialog>
  );
}
