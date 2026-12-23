"use client";
import { useMemo, useState, type ReactNode } from "react";
import { api, useGet, type ApiError } from "@/lib/api";
import { RecordDialog, type F } from "../record-form";
import { Notice, Select } from "../ui";
import { KINDS } from "./files";

export type D = Record<string, any>;
export const KIND_LABEL: Record<string, string> = { note: "Note", study: "Study note", investigation: "Investigation", glossary: "Glossary", command: "Command", resource: "Resource", template: "Template" };
export const kindOptions = KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));
/** Every note without its body: used for folder counts, titles and wiki links. */
export const useIndex = () => useGet<{ items: D[]; total: number }>("/kb/articles?limit=500", { staleTime: 30_000 });
export const useFolders = () => useGet<{ items: D[] }>("/kb/folders?limit=500", { staleTime: 30_000 });
/** Folders in tree order, with their depth. */
export function useTree() {
  const q = useFolders();
  return useMemo(() => {
    const all = q.data?.items ?? [], ids = new Set(all.map((f) => f.id)), out: (D & { depth: number; path: string })[] = [], seen = new Set<string>();
    const walk = (parent: string | null, depth: number, path: string) => all.filter((f) => (parent ? f.parent_id === parent : !f.parent_id || !ids.has(f.parent_id))).forEach((f) => { if (seen.has(f.id)) return; seen.add(f.id); const full = path ? `${path} / ${f.name}` : f.name; out.push({ ...f, depth, path: full } as any); walk(f.id, depth + 1, full); });
    walk(null, 0, ""); return out;
  }, [q.data]);
}
export const useTitles = () => { const { data } = useIndex(); return useMemo(() => { const m: Record<string, string> = Object.create(null); for (const a of [...(data?.items ?? [])].reverse()) m[String(a.title).trim().toLowerCase()] = a.id; return m; }, [data]); };
export const REFRESH = ["/kb/"];

/** Creates a note, optionally from a template. `from` is the text to copy when the note starts from another one. */
export function NewNote({ open, onClose, onCreated, title, folder, from }: { open: boolean; onClose: () => void; onCreated: (a: D) => void; title?: string; folder?: string; from?: D }) {
  const tree = useTree(), templates = useGet<{ items: D[] }>(open && !from ? "/kb/articles?kind=template&limit=200" : null), [body, setBody] = useState<{ id: string; text: string; tags: string[] } | null>(null), [error, setError] = useState("");
  const fields: F[] = [{ name: "title", label: "Title", required: true, default: title ?? "" }, { name: "kind", label: "Kind", type: "select", half: true, options: kindOptions, default: "note" }, { name: "folder_id", label: "Folder", type: "select", half: true, blank: "No folder", options: tree.map((f) => ({ value: f.id, label: f.path })), default: folder ?? from?.folder_id ?? "" }, { name: "tags", label: "Tags", type: "tags", help: "Separate tags with commas", default: from?.tags ?? [] }];
  const choose = async (id: string) => { setError(""); if (!id) { setBody(null); return; } try { const a = await api<D>(`/kb/articles/${id}`); setBody({ id, text: a.body, tags: a.tags }); } catch (e) { setError((e as ApiError).message); } };
  const extra: Record<string, ReactNode | string> = from ? { body: from.body } : body ? { body: body.text } : {};
  return (
    <RecordDialog open={open} onClose={() => { setBody(null); onClose(); }} title="New note" submit="Create note" path="/kb/articles" fields={fields} extra={extra} refresh={REFRESH} onSaved={onCreated} description={from ? `Starts with a copy of “${from.title}”.` : undefined}>
      {!!templates.data?.items.length && <div className="sm:col-span-2"><label className="mb-1.5 block text-label font-medium" htmlFor="kb-template">Start from a template <span className="font-normal text-ink-3">(optional)</span></label><Select id="kb-template" value={body?.id ?? ""} onChange={(e) => void choose(e.target.value)} blank="Blank note" options={templates.data.items.map((t) => ({ value: t.id, label: t.title }))} /></div>}
      {error && <div className="sm:col-span-2"><Notice tone="crit">{error}</Notice></div>}
    </RecordDialog>
  );
}
