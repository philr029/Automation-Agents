"use client";
import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bar, Button, Demo, Dialog, Empty, Field, Input, Load, Notice, Page, Status, Table, Textarea, useToast } from "@/components/ui";
import { ApiError, api, upload, useGet, useRefresh, type Uploaded } from "@/lib/api";
import { ago, bytes, num, utc } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useNew, useParam } from "@/lib/params";
import type { Capture } from "./observations";

export const working = (c: Capture) => c.status === "queued" || c.status === "running";
export const duration = (s?: number) => (s == null ? "–" : s < 1 ? `${Math.round(s * 1000)} ms` : s < 120 ? `${Number(s.toFixed(1))} s` : s < 7200 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${(s / 3600).toFixed(1)} hours`);

export function Captures() {
  const can = useCan(), [open, setOpen] = useNew(), [q, setQ] = useParam("q"), [text, setText] = useState(q), router = useRouter();
  const set = useRef(setQ); set.current = setQ; const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } const t = setTimeout(() => set.current(text), 280); return () => clearTimeout(t); }, [text]);
  const query = useGet<{ items: Capture[]; total: number }>(`/captures?limit=200${q ? `&q=${encodeURIComponent(q)}` : ""}`, { placeholderData: (p) => p, refetchInterval: (x) => (x.state.data?.items.some(working) ? 2000 : false) });
  return (
    <Page title="Network analysis" sub="Summaries of packet captures you upload. Nothing is captured live, and packet contents are not kept." actions={can && <Button kind="primary" icon={Upload} onClick={() => setOpen(true)}>Upload capture</Button>}>
      <div className="mb-3" data-chrome><Input type="search" aria-label="Search captures" placeholder="Search captures" value={text} onChange={(e) => setText(e.target.value)} className="sm:max-w-64" /></div>
      <Load q={query} rows={5}>{(d) => <><Table label="Packet captures" rows={d.items} href={(c) => `/network/${c.id}`} empty={q ? <Empty title="No captures match that search" action={<Button onClick={() => { setText(""); setQ(null); }}>Clear search</Button>} /> : <Empty title="No captures yet" action={can && <Button onClick={() => setOpen(true)}>Upload a capture</Button>}>Upload a .pcap or .pcapng file from Wireshark, tcpdump or a switch mirror port to see who talked to whom, and when.</Empty>} cols={[
        { key: "name", label: "Capture", render: (c) => <>{c.name}{c.is_demo && <span className="ml-2"><Demo /></span>}{c.description && <span className="block max-w-[70ch] truncate text-label font-normal text-ink-3">{c.description}</span>}<span className="mt-1 block md:hidden"><Status value={c.status} /></span></> },
        { key: "status", label: "Status", hide: "md", render: (c) => <Status value={c.status} live={c.status === "queued"} /> }, { key: "packets", label: "Packets", num: true, render: (c) => (c.summary?.packets != null ? num(c.summary.packets) : "–") }, { key: "bytes", label: "On the wire", num: true, hide: "sm", render: (c) => bytes(c.summary?.bytes) },
        { key: "duration", label: "Length", num: true, hide: "md", className: "whitespace-nowrap", render: (c) => duration(c.summary?.duration_seconds) }, { key: "first", label: "First packet (UTC)", hide: "lg", className: "whitespace-nowrap", render: (c) => <span className="data">{utc(c.summary?.first)}</span> }, { key: "created_at", label: "Uploaded", hide: "md", className: "whitespace-nowrap text-label text-ink-2", render: (c) => ago(c.created_at) },
      ]} />{d.total > d.items.length && <p className="py-3 text-label text-ink-3">Showing the latest {d.items.length} of {num(d.total)} captures. Search to find older ones.</p>}</>}</Load>
      {can && open && <UploadDialog onClose={() => setOpen(false)} onDone={(id) => router.push(`/network/${id}`)} />}
    </Page>
  );
}
function UploadDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const refresh = useRefresh(), toast = useToast(), [file, setFile] = useState<File | null>(null), [name, setName] = useState(""), [about, setAbout] = useState(""), [sent, setSent] = useState<number | null>(null), [error, setError] = useState<ApiError | null>(null), kept = useRef<{ file: File; up: Uploaded } | null>(null);
  const wrong = !!file && !/\.(pcap|pcapng|cap)$/i.test(file.name), busy = sent !== null;
  async function go() {
    if (!file || wrong) return; setError(null); setSent(0);
    try { const up = kept.current?.file === file ? kept.current.up : await upload(file, "capture", undefined, setSent); kept.current = { file, up }; setSent(1); const c = await api<Capture>("/captures", { method: "POST", body: { file_id: up.id, name: (name.trim() || file.name).slice(0, 200), description: about.trim() || null } }); void refresh("/captures", "/dashboard"); toast("Capture uploaded. Reading it now.", "cyan"); onDone(c.id); }
    catch (e) { setError(e as ApiError); setSent(null); }
  }
  return (
    <Dialog open onClose={() => !busy && onClose()} title="Upload packet capture" description="The file is read in isolation. Addresses, ports, sizes, times and DNS names are kept. Packet contents are not." footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button kind="primary" type="submit" form="capture" busy={busy} disabled={!file || wrong}>{busy ? (sent < 1 ? "Uploading" : "Starting") : "Upload capture"}</Button></>}>
      <form id="capture" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Capture file" required error={wrong ? "Choose a .pcap, .pcapng or .cap file" : undefined} help={file ? `${bytes(file.size)}. Only upload traffic you were authorised to capture.` : ".pcap, .pcapng or .cap"}>{(p) => <Input {...p} type="file" accept=".pcap,.pcapng,.cap" disabled={busy} className="py-1.5 file:mr-3 file:border-0 file:bg-transparent file:text-label file:font-medium file:text-ink" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setError(null); if (f && (!name || name === file?.name)) setName(f.name); }} />}</Field>
        <Field label="Name">{(p) => <Input {...p} value={name} maxLength={200} disabled={busy} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Description">{(p) => <Textarea {...p} rows={3} value={about} disabled={busy} onChange={(e) => setAbout(e.target.value)} placeholder="Where it was captured, by whom and why" />}</Field>
        {busy && <Bar label="Upload progress" value={Math.round(sent * 100)} />}
        {error && <Notice tone="crit" title="The upload did not finish">{error.message}</Notice>}
      </form>
    </Dialog>
  );
}
