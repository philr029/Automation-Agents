"use client";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, upload, useGet, useRefresh, type Uploaded } from "@/lib/api";
import { bytes } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { Bar, Button, Dialog, Field, Input, Notice, Select, Textarea, Toggle, useToast } from "../ui";
import { list, type List, type Row } from "./data";

const MAX = 50 * 1024 * 1024, SHA = /^[0-9a-f]{64}$/;
const localNow = () => { const d = new Date(); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const hash = async (f: File) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
type Stage = { at: "hash" } | { at: "upload"; done: number } | { at: "register" };

/**
 * Registers a new item, or a working copy when `parent` is given. The file is hashed here first, so a wrong
 * expected hash is caught before anything is sent, and the stored copy can be compared with the one on this computer.
 */
export function Register({ caseId, parent, onClose, onDone }: { caseId?: string; parent?: Row; onClose: () => void; onDone: (e: Row) => void }) {
  const me = useMe(), refresh = useRefresh(), toast = useToast(), canDelete = useCan("records.delete"); const cases = useGet<List>(list("/cases")), incidents = useGet<List>(list("/incidents")), engagements = useGet<List>(list("/engagements"));
  const [v, setV] = useState({ title: parent ? `Working copy of ${parent.title}`.slice(0, 300) : "", description: "", case_id: parent?.case_id ?? caseId ?? "", incident_id: parent?.incident_id ?? "", engagement_id: parent?.engagement_id ?? "", collected_at: localNow(), collected_by: me.display_name ?? me.email, source_location: parent ? `Copied from ${parent.reference}` : "", retention_until: "", legal_hold: false });
  const [file, setFile] = useState<File | null>(null), [expected, setExpected] = useState(""), [stage, setStage] = useState<Stage | null>(null), [error, setError] = useState<ApiError | null>(null), [touched, setTouched] = useState(false);
  // An upload that has not become evidence yet. It is reused on a second try and removed if the person gives up.
  const stored = useRef<{ file: File; up: Uploaded; local: string } | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const chosen = cases.data?.items.find((c) => c.id === v.case_id), wanted = expected.trim().toLowerCase(); const keep = touched ? v.retention_until : chosen?.retention_until ?? "";
  const problem = (n: string) => error?.fields.find((x) => x.field === n)?.message, busy = !!stage;
  const discard = () => { const s = stored.current; stored.current = null; if (s && canDelete) void api(`/files/${s.up.id}`, { method: "DELETE" }).then(() => refresh("/files", "/usage")).catch(() => {}); };
  const close = () => { if (busy) return; discard(); onClose(); };
  useEffect(() => { if (!busy) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", stay); return () => removeEventListener("beforeunload", stay); }, [busy]);
  async function save() {
    setError(null);
    try {
      if (file) {
        if (file.size > MAX) throw new ApiError(`This file is ${bytes(file.size)}. Uploads can be up to ${bytes(MAX)}. For a larger image, register the item without a file and record its hash and location in the description.`, 413);
        if (wanted && !SHA.test(wanted)) throw new ApiError("A SHA-256 hash is 64 characters, using 0 to 9 and a to f.", 422);
        if (stored.current?.file !== file) {
          discard(); setStage({ at: "hash" }); const local = await hash(file).catch(() => { throw new ApiError("The file could not be read. Choose it again.", 0); });
          if (wanted && wanted !== local) throw new ApiError(`This file’s SHA-256 is ${local}, which is not the hash you expected. Nothing was uploaded.`, 409);
          setStage({ at: "upload", done: 0 }); const up = await upload(file, "evidence", undefined, (done) => setStage({ at: "upload", done })); stored.current = { file, up, local };
          if (up.sha256 !== local) { discard(); throw new ApiError("The stored copy does not match the file on this computer, so it was not registered. Try again.", 409); }
        }
      }
      setStage({ at: "register" }); const text = (s: string) => s.trim() || null;
      const e = await api<Row>("/evidence", { method: "POST", body: { title: v.title, description: text(v.description), file_id: file ? stored.current!.up.id : null, case_id: v.case_id || null, incident_id: v.incident_id || null, engagement_id: v.engagement_id || null, parent_id: parent?.id ?? null, collected_at: v.collected_at ? new Date(v.collected_at).toISOString() : null, collected_by: text(v.collected_by), source_location: text(v.source_location), retention_until: keep || null, legal_hold: v.legal_hold, expected_sha256: file && wanted ? wanted : null } });
      stored.current = null; void refresh("/evidence", "/cases", "/files", "/usage"); toast(`${e.reference} registered`); setStage(null); onDone(e);
    } catch (e) { setError(e as ApiError); setStage(null); }
  }
  const options = (q: { data?: List }, label: (r: Row) => string) => (q.data?.items ?? []).map((r) => ({ value: r.id, label: label(r) }));
  return (
    <Dialog open wide onClose={close} title={parent ? `Register a working copy of ${parent.reference}` : "Register evidence"} description={parent ? "The original is not opened or changed. The copy gets its own reference, hash and custody record." : "The hash, file and collection time can’t be changed afterwards, and a registered item can’t be deleted."}
      footer={<><Button onClick={close} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" form="register-evidence" busy={busy}>{parent ? "Register working copy" : "Register evidence"}</Button></>}>
      <form id="register-evidence" onSubmit={(e) => { e.preventDefault(); void save(); }}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        <Field label="File" className="sm:col-span-2" help={`Up to ${bytes(MAX)}. Stored as it is and never opened. Leave empty for a physical item, or something held elsewhere.`}>{(p) => <input {...p} type="file" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setError(null); if (f && !v.title) setV((x) => ({ ...x, title: f.name.slice(0, 300) })); }} className="block w-full min-w-0 text-label text-ink-2 file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-line-strong file:bg-transparent file:px-3.5 file:text-label file:font-medium file:text-ink pointer-coarse:file:h-11" />}</Field>
        {file && <Field label="Expected SHA-256" className="sm:col-span-2" help="If you were given a hash, enter it here. The item is only registered if the file matches." error={problem("expected_sha256")}>{(p) => <Input {...p} className="font-mono" value={expected} onChange={(e) => setExpected(e.target.value)} autoComplete="off" spellCheck={false} />}</Field>}
        <Field label="Title" required className="sm:col-span-2" error={problem("title")}>{(p) => <Input {...p} value={v.title} maxLength={300} onChange={set("title")} />}</Field>
        <Field label="Case">{(p) => <Select {...p} value={v.case_id} onChange={set("case_id")} blank="No case" options={options(cases, (r) => `${r.reference} ${r.title}`)} />}</Field>
        <Field label="Incident">{(p) => <Select {...p} value={v.incident_id} onChange={set("incident_id")} blank="No incident" options={options(incidents, (r) => `${r.reference} ${r.title}`)} />}</Field>
        <Field label={parent ? "Copy made by" : "Collected by"} help="Opens the chain of custody" error={problem("collected_by")}>{(p) => <Input {...p} value={v.collected_by} maxLength={500} onChange={set("collected_by")} />}</Field>
        <Field label={parent ? "Copy made at" : "Collected at"} required help="Your local time. Shown in UTC afterwards.">{(p) => <Input {...p} type="datetime-local" max={localNow()} value={v.collected_at} onChange={set("collected_at")} />}</Field>
        <Field label="Source" help="The system, person or place it came from" error={problem("source_location")}>{(p) => <Input {...p} value={v.source_location} maxLength={500} onChange={set("source_location")} />}</Field>
        <Field label="Keep until" help={!touched && chosen?.retention_until ? "Taken from the case" : "Disposal is blocked until this date"}>{(p) => <Input {...p} type="date" value={keep} onChange={(e) => { setTouched(true); set("retention_until")(e); }} />}</Field>
        <Field label="Engagement" className="sm:col-span-2">{(p) => <Select {...p} value={v.engagement_id} onChange={set("engagement_id")} blank="No engagement" options={options(engagements, (r) => r.name)} />}</Field>
        <Field label="Description" className="sm:col-span-2" error={problem("description")}>{(p) => <Textarea {...p} value={v.description} onChange={set("description")} placeholder="Condition, seals, tools used to collect it" />}</Field>
        <div className="sm:col-span-2"><Toggle checked={v.legal_hold} onChange={(x) => setV({ ...v, legal_hold: x })} label="Legal hold" help="Blocks disposal until the hold is released" disabled={busy} /></div>
      </fieldset></form>
      {stage && <div role="status" className="mt-4"><p className="mb-1.5 text-label text-ink-2">{stage.at === "hash" ? "Working out the SHA-256 on this computer…" : stage.at === "upload" ? `Uploading ${Math.round(stage.done * 100)}%` : "Recording the item and its custody…"}</p>{stage.at === "upload" && <Bar label="Upload progress" value={stage.done * 100} />}</div>}
      {error && <Notice tone="crit" title="Not registered">{error.message}</Notice>}
    </Dialog>
  );
}
