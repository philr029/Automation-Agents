"use client";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, useGet, useRefresh } from "@/lib/api";
import { plural } from "@/lib/format";
import { useCan } from "@/lib/me";
import { DeleteDialog, RecordDialog, type F } from "../record-form";
import { Bar, Button, Empty, IconButton, Load, Menu, Region, Select, Status, useToast } from "../ui";
import { list, type Row } from "./fields";

type List = { items: Row[]; total: number };
const STATES = ["todo", "in_progress", "done", "not_applicable"], done = (c: Row) => c.status === "done" || c.status === "not_applicable";
export function Checklist({ id, q, methodology }: { id: string; q: { data?: List; error: Error | null; refetch: () => unknown }; methodology: string }) {
  const path = list(`/checklist?engagement_id=${id}`), templates = useGet<{ items: { key: string; name: string; items: number }[] }>("/checklist-templates", { staleTime: Infinity }), write = useCan(), remove = useCan("records.delete"), qc = useQueryClient(), refresh = useRefresh(), toast = useToast();
  const [chosen, choose] = useState<string | null>(null), [busy, setBusy] = useState(false), [edit, setEdit] = useState<Row | null>(null), [phase, setPhase] = useState<string | null>(null), [gone, setGone] = useState<Row | null>(null);
  const items = q.data?.items ?? [], phases = [...new Set(items.map((i) => i.phase as string))], template = chosen ?? (templates.data?.items.some((t) => t.key === methodology) ? methodology : templates.data?.items[0]?.key ?? "");
  async function add() {
    setBusy(true); const before = q.data?.total ?? 0;
    try {
      await api(`/engagements/${id}/checklist`, { method: "POST", body: { template } }); const now = await api<List>(path); qc.setQueryData([path], now);
      // The API reports the size of the template, not how many rows were new, so count them here.
      const n = now.total - before; toast(n ? `${plural(n, "item")} added` : "Every item in that checklist is already here", n ? "good" : "none");
    } catch (e) { toast((e as Error).message, "crit"); } finally { setBusy(false); }
  }
  async function set(item: Row, status: string) {
    await qc.cancelQueries({ queryKey: [path] }); qc.setQueryData<List>([path], (d) => d && { ...d, items: d.items.map((x) => (x.id === item.id ? { ...x, status } : x)) });
    try { await api(`/checklist/${item.id}`, { method: "PATCH", body: { status } }); } catch (e) { toast(`Not saved. ${(e as Error).message}`, "crit"); } finally { void refresh("/checklist?"); }
  }
  const fields: F[] = [{ name: "title", label: "Item", required: true }, { name: "phase", label: "Phase", required: true, default: phase ?? "" }, { name: "notes", label: "Notes", type: "textarea", help: "What was checked, or why it does not apply" }];
  const picker = write && !!templates.data && <div className="flex flex-wrap gap-2"><Select aria-label="Checklist template" className="w-full sm:w-64" value={template} onChange={(e) => choose(e.target.value)} options={templates.data.items.map((t) => ({ value: t.key, label: `${t.name} (${t.items})` }))} /><Button busy={busy} onClick={() => void add()}>Add checklist</Button></div>;
  return (
    <>
      <Load q={q}>{() => !items.length ? <Empty title="No checklist yet" action={<div className="flex flex-wrap items-center gap-2">{picker}{write && <Button kind="quiet" icon={Plus} onClick={() => setPhase("")}>Add your own item</Button>}</div>}>Start from a published methodology, then add or remove items to suit the work. It is a record of what was covered, not a script to run.</Empty> : <>
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5"><div className="w-full max-w-sm"><p className="mb-1.5 flex justify-between text-label"><span className="text-ink-2">Complete or not applicable</span><span className="tabular-nums">{items.filter(done).length} of {items.length}</span></p><Bar label="Checklist progress" value={items.filter(done).length} max={items.length} tone="good" /></div>{picker}</div>
        {phases.map((p) => { const rows = items.filter((i) => i.phase === p), n = rows.filter(done).length; return (
          <Region key={p} title={p} note={`${n} of ${rows.length} complete`} actions={write && <Button small kind="quiet" icon={Plus} aria-label={`Add item to ${p}`} onClick={() => setPhase(p)}>Add item</Button>}>
            <Bar label={`${p} progress`} value={n} max={rows.length} tone="good" />
            <ul className="mt-1">{rows.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line py-2 last:border-0"><div className="min-w-0 flex-1 basis-56"><p className="text-label">{c.title}</p>{c.notes && <p className="mt-0.5 whitespace-pre-wrap text-cap text-ink-3 [overflow-wrap:anywhere]">{c.notes}</p>}</div>
              {write ? <span className="flex items-center gap-1"><Status value={c.status}><span className="sr-only">Status</span></Status><Select aria-label={`Status of ${c.title}`} className="w-40" value={c.status} onChange={(e) => void set(c, e.target.value)} options={STATES} /><Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for ${c.title}`} />} items={[{ label: "Edit or add a note", icon: Pencil, onSelect: () => setEdit(c) }, remove && { label: "Delete", icon: Trash2, danger: true, onSelect: () => setGone(c) }]} /></span> : <Status value={c.status} />}</li>)}</ul>
          </Region>); })}
      </>}</Load>
      <RecordDialog open={!!edit || phase !== null} onClose={() => { setEdit(null); setPhase(null); }} title={edit ? "Edit checklist item" : "Add checklist item"} path="/checklist" record={edit} fields={fields} extra={edit ? undefined : { engagement_id: id, position: Math.max(0, ...items.map((i) => i.position)) + 1 }} refresh={["/checklist?"]} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/checklist/${gone.id}`} what="checklist item" refresh={["/checklist?"]}><p><strong className="text-ink">{gone.title}</strong></p><p>This can’t be undone. If it does not apply here, “Not applicable” keeps a record of that decision.</p></DeleteDialog>}
    </>
  );
}
