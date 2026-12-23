"use client";
import { Fragment, useState, type ReactNode } from "react";
import { ApiError, api, useRefresh, useSend } from "@/lib/api";
import { today, words } from "@/lib/format";
import { Button, Confirm, Dialog, Field, Input, Notice, Select, Textarea, Toggle, useToast } from "./ui";

export interface F {
  name: string; label: string; type?: "text" | "textarea" | "select" | "date" | "datetime" | "number" | "toggle" | "tags"; options?: (string | { value: string; label: string })[];
  required?: boolean; help?: string; default?: unknown; half?: boolean; rows?: number; placeholder?: string; blank?: string; min?: number; max?: number; mono?: boolean;
}
const localInput = (v: string) => { const d = new Date(v); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const initial = (f: F, record?: Record<string, any> | null) => {
  const v = record ? record[f.name] : f.default;
  if (f.type === "toggle") return !!v; if (f.type === "tags") return ((v as string[]) ?? []).join(", ");
  if (v == null) return f.type === "select" && !f.blank ? (typeof f.options![0] === "string" ? f.options![0] : (f.options![0] as any).value) : "";
  return f.type === "datetime" ? localInput(String(v)) : f.type === "date" ? String(v).slice(0, 10) : String(v);
};
const outgoing = (f: F, v: any) => f.type === "toggle" ? v : f.type === "tags" ? [...new Set(String(v).split(",").map((s) => s.trim()).filter(Boolean))] : v === "" ? null : f.type === "number" ? Number(v) : f.type === "datetime" ? new Date(v).toISOString() : v;

/** One dialog for creating or editing any typed record. The API validates the same fields again. */
export function RecordDialog({ open, onClose, ...rest }: { open: boolean; onClose: () => void } & FormProps) { return open ? <Inner key={rest.record?.id ?? "new"} onClose={onClose} {...rest} /> : null; }
interface FormProps { title: string; description?: ReactNode; path: string; fields: F[]; record?: Record<string, any> | null; extra?: Record<string, unknown>; refresh: string[]; onSaved?: (r: any) => void; submit?: string; wide?: boolean; before?: (body: Record<string, any>) => Record<string, any>; children?: ReactNode }
function Inner({ onClose, title, description, path, fields, record, extra, refresh, onSaved, submit, wide, before, children }: { onClose: () => void } & FormProps) {
  const [v, set] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => [f.name, initial(f, record)])));
  const [start] = useState(v), [asking, setAsking] = useState(false), dirty = fields.some((f) => v[f.name] !== start[f.name]);
  const [error, setError] = useState<ApiError | null>(null); const [busy, setBusy] = useState(false); const again = useRefresh(); const toast = useToast();
  async function save() {
    setBusy(true); setError(null);
    let body: Record<string, any> = {};
    for (const f of fields) { const x = outgoing(f, v[f.name]); if (record ? v[f.name] !== initial(f, record) : x !== null) body[f.name] = x; }
    body = before ? before({ ...body, ...extra }) : { ...body, ...extra };
    try {
      if (record && !Object.keys(body).length) { onClose(); return; }
      const r = await api(record ? `${path}/${record.id}` : path, { method: record ? "PATCH" : "POST", body });
      void again(...refresh); toast(record ? "Changes saved" : `${title.replace(/^(New|Add|Record|Log) /, "").replace(/^./, (c) => c.toUpperCase())} added`); onSaved?.(r); onClose();
    } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  }
  const fieldError = (n: string) => error?.fields?.find((x) => x.field === n)?.message;
  // The keys matter: without them React reuses the clicked button as the submit button, and the click then saves the form.
  return (
    <Dialog open onClose={() => (dirty ? setAsking(true) : onClose())} title={title} description={description} wide={wide} footer={asking ? <Fragment key="ask"><p role="alert" className="mr-auto self-center text-label">Discard what you typed?</p><Button autoFocus onClick={() => setAsking(false)}>Keep editing</Button><Button kind="danger" onClick={onClose}>Discard</Button></Fragment> : <Fragment key="form"><Button onClick={onClose}>Cancel</Button><Button kind="primary" busy={busy} type="submit" form="record-form">{submit ?? (record ? "Save changes" : "Add")}</Button></Fragment>}>
      <form id="record-form" onSubmit={(e) => { e.preventDefault(); void save(); }} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => f.type === "toggle"
          ? <div key={f.name} className="sm:col-span-2"><Toggle label={f.label} help={f.help} checked={v[f.name]} onChange={(x) => set({ ...v, [f.name]: x })} /></div>
          : <Field key={f.name} label={f.label} help={f.help} required={f.required || (f.type === "select" && !f.blank)} error={fieldError(f.name)} className={f.half ? "" : "sm:col-span-2"}>
              {(p) => { const c = { ...p, value: v[f.name], onChange: (e: any) => set({ ...v, [f.name]: e.target.value }) };
                return f.type === "textarea" ? <Textarea {...c} placeholder={f.placeholder} rows={f.rows} className={f.mono ? "font-mono text-cap" : ""} /> : f.type === "select" ? <Select {...c} options={f.options!} blank={f.blank} /> : <Input {...c} placeholder={f.placeholder} type={{ date: "date", datetime: "datetime-local", number: "number" }[f.type as string] ?? "text"} min={f.min} max={f.max} className={f.mono ? "font-mono" : ""} />; }}
            </Field>)}
        {children}
        {error && !error.fields?.length && <div className="sm:col-span-2"><Notice tone="crit">{error.message}</Notice></div>}
      </form>
    </Dialog>
  );
}
export function DeleteDialog({ open, onClose, path, what, refresh, onDeleted, children }: { open: boolean; onClose: () => void; path: string; what: string; refresh: string[]; onDeleted?: () => void; children?: ReactNode }) {
  const toast = useToast(); const m = useSend("DELETE", path, { refresh: onDeleted ? [] : refresh, onSuccess: () => { toast(`${words(what)} deleted`); onClose(); onDeleted?.(); } });
  return <Confirm open={open} onClose={onClose} title={`Delete this ${what}?`} action={`Delete ${what}`} onConfirm={() => m.mutate(undefined)} busy={m.isPending} error={m.error}>{children ?? <p>This can’t be undone.</p>}</Confirm>;
}
export { today };
