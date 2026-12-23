"use client";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { api, useRefresh, type ApiError } from "@/lib/api";
import { bytes, cx, plural } from "@/lib/format";
import { Button, Dialog, Field, Notice, Select, Status } from "../ui";
import { KIND_LABEL, REFRESH, useTree } from "./common";
import { fromFile, type Draft } from "./files";

interface Row { file: string; size: number; draft?: Draft; problem?: string }
const LIMIT = 200, MAX = 500_000;
async function read(f: File): Promise<Row> {
  const row = { file: f.name, size: f.size };
  if (!/\.(md|markdown|txt)$/i.test(f.name)) return { ...row, problem: "Not a Markdown file" }; if (f.size > MAX * 4) return { ...row, problem: "Too large" };
  let text: string; try { text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer()); } catch { return { ...row, problem: "Not UTF-8 text" }; }
  if (text.includes("\0")) return { ...row, problem: "Not a text file" }; const draft = fromFile(f.name, text);
  return draft.body.length > MAX ? { ...row, problem: "Longer than 500,000 characters" } : { ...row, draft };
}
export function ImportNotes({ open, onClose, folder: start, titles }: { open: boolean; onClose: () => void; folder: string; titles: Set<string> }) { return open ? <Inner onClose={onClose} start={start} titles={titles} /> : null; }
function Inner({ onClose, start, titles }: { onClose: () => void; start: string; titles: Set<string> }) {
  const tree = useTree(), refresh = useRefresh(), pick = useRef<HTMLInputElement>(null), [rows, setRows] = useState<Row[]>([]), [folder, setFolder] = useState(start), [over, setOver] = useState(false), [busy, setBusy] = useState(false), [result, setResult] = useState<{ ok: number; failed: { title: string; why: string }[] } | null>(null);
  const add = async (files: FileList | null) => { if (!files?.length) return; const next = await Promise.all([...files].slice(0, LIMIT + 1).map(read)); setRows((r) => [...r, ...next]); setResult(null); if (pick.current) pick.current.value = ""; };
  const good = rows.filter((r) => r.draft).map((r) => r.draft!), many = good.length > LIMIT;
  const run = async () => {
    setBusy(true); let ok = 0; const failed: { title: string; why: string }[] = [], home = (d: Draft) => folder || tree.find((f) => f.name.toLowerCase() === d.folder?.toLowerCase())?.id || null;
    // The bulk endpoint takes a title and text only. Notes that carry a kind, tags or source are created one by one so nothing is dropped.
    const plain = good.filter((d) => !d.kind && !d.tags?.length && !d.source_url && home(d) === (folder || null)), rich = good.filter((d) => !plain.includes(d));
    if (plain.length) try { ok += (await api<{ imported: number }>("/kb/import", { method: "POST", body: { items: plain.map(({ title, body }) => ({ title, body })), folder_id: folder || null } })).imported; } catch (e) { plain.forEach((d) => failed.push({ title: d.title, why: (e as ApiError).message })); }
    for (const d of rich) try { await api("/kb/articles", { method: "POST", body: { title: d.title, body: d.body, folder_id: home(d), ...(d.kind && { kind: d.kind }), ...(d.tags?.length && { tags: d.tags }), ...(d.source_url && { source_url: d.source_url }) } }); ok++; } catch (e) { failed.push({ title: d.title, why: (e as ApiError).message }); }
    void refresh(...REFRESH); setResult({ ok, failed }); setRows([]); setBusy(false);
  };
  return (
    <Dialog open wide onClose={() => { if (!busy) onClose(); }} title="Import Markdown files" description="Files are read in your browser, then saved as new notes. Nothing already here is changed." footer={result && !rows.length ? <Button kind="primary" onClick={onClose}>Done</Button> : <><Button onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" busy={busy} disabled={!good.length || many} onClick={() => void run()}>{good.length ? `Import ${plural(good.length, "note")}` : "Import notes"}</Button></>}>
      {result && <Notice tone={result.failed.length ? "warn" : "good"} title={`${plural(result.ok, "note")} imported${result.failed.length ? `, ${result.failed.length} not imported` : ""}`}>{result.failed.length > 0 && <ul className="mt-1 list-disc pl-4">{result.failed.map((f, i) => <li key={i}>{f.title}: {f.why}</li>)}</ul>}</Notice>}
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }} className={cx("flex flex-col items-center gap-2 rounded-md border border-dashed px-4 py-7 text-center", over ? "border-cyan bg-hover" : "border-line-strong")}><p className="text-label text-ink-2"><span className="pointer-coarse:hidden">Drop .md files here, or </span>choose them from your device.</p><Button icon={Upload} onClick={() => pick.current?.click()}>Choose files</Button><input ref={pick} type="file" multiple accept=".md,.markdown,.txt,text/markdown,text/plain" className="sr-only" tabIndex={-1} aria-label="Markdown files" onChange={(e) => void add(e.target.files)} /></div>
      {rows.length > 0 && <><Field label="Folder" required className="mt-4 max-w-sm">{(p) => <Select {...p} value={folder} onChange={(e) => setFolder(e.target.value)} blank="No folder, or the one named in the file" options={tree.map((f) => ({ value: f.id, label: f.path }))} />}</Field>
        <ul className="mt-4 border-t border-line">{rows.map((r, i) => <li key={i} className="flex items-center justify-between gap-4 border-b border-line py-2 text-label"><div className="min-w-0"><p className="truncate font-medium">{r.draft?.title ?? r.file}</p><p className="truncate text-cap text-ink-3">{r.file} · {bytes(r.size)}{r.draft?.kind && ` · ${KIND_LABEL[r.draft.kind]}`}{!!r.draft?.tags?.length && ` · ${r.draft.tags.join(", ")}`}</p></div>{r.problem ? <Status tone="crit">{r.problem}</Status> : titles.has(r.draft!.title.toLowerCase()) ? <Status tone="warn">Title already used</Status> : <Status tone="good">Ready</Status>}</li>)}</ul>
        {many && <Notice tone="warn">Import up to {LIMIT} notes at a time.</Notice>}</>}
    </Dialog>
  );
}
