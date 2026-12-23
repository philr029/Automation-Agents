"use client";
import { Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { DeleteDialog } from "@/components/record-form";
import { TimeChart } from "@/components/charts";
import { Bar, Button, Demo, Dialog, Empty, Field, IconButton, Input, LinkButton, Load, Notice, Region, Select, Status, Strip, Table, useToast } from "@/components/ui";
import { ApiError, api, upload, useGet, useRefresh, type Uploaded } from "@/lib/api";
import { ago, bytes, num, plural, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { EventDialog, Filters, SearchBox, TOUCHES, link, useUrl, type List, type LogEvent, type LogImport } from "./shared";

const FORMATS = [{ value: "auto", label: "Detect automatically" }, { value: "windows_evtx", label: "Windows Event Log (.evtx)" }, { value: "windows_xml", label: "Windows events as XML" }, { value: "entra_signin", label: "Entra sign-ins (JSON or CSV)" }, { value: "m365_audit", label: "Microsoft 365 audit (JSON or CSV)" }, { value: "firewall", label: "Firewall (syslog or CSV)" }, { value: "auth_log", label: "Linux authentication log" }, { value: "web_access", label: "Web server access log" }, { value: "endpoint", label: "Endpoint protection (JSON or CSV)" }, { value: "json", label: "Other JSON, one object per record" }, { value: "csv", label: "Other CSV" }, { value: "syslog", label: "Other syslog" }];
const formatName = (f?: string | null) => FORMATS.find((x) => x.value === f)?.label ?? words(f);
const busy = (i: LogImport) => i.status === "queued" || i.status === "running";
const PAGE = 100;

export function Logs() {
  const url = useUrl(), can = useCan(), del = useCan("records.delete"), refresh = useRefresh(), [all, setAll] = useState(false), [gone, setGone] = useState<LogImport | null>(null);
  const q = useGet<{ items: LogImport[] }>("/log-imports", { refetchInterval: (x) => (x.state.data?.items.some(busy) ? 2000 : false) });
  // When an import stops running, whatever it found needs to appear everywhere else.
  const was = useRef(0), now = q.data?.items.filter(busy).length ?? 0; useEffect(() => { if (now < was.current) void refresh(...TOUCHES, "/log-events", "/log-imports/"); was.current = now; }, [now, refresh]);
  const open = (id: string | null) => url.set({ import: id, q: null, user: null, ip: null, outcome: null, category: null });
  return (
    <>
      <Load q={q} rows={6}>{(d) => { const want = url.get("import"), current = want ? d.items.find((i) => i.id === want) : d.items[0], rows = all ? d.items : d.items.slice(0, 6); return d.items.length ? <>
        <Table label="Log imports" rows={rows} onRow={(i) => open(i.id)} cols={[
          { key: "name", label: "Import", render: (i) => <><span className={i.id === current?.id ? "text-cyan" : ""}>{i.name}</span>{i.id === current?.id && <span className="sr-only"> (open below)</span>}{i.is_demo && <span className="ml-2"><Demo /></span>}<span className="mt-1 block md:hidden"><Status value={i.status} /></span></> },
          { key: "status", label: "Status", hide: "md", render: (i) => <Status value={i.status} live={i.status === "queued"} /> }, { key: "format", label: "Format", hide: "lg", className: "text-label text-ink-2", render: (i) => (i.format ? formatName(i.format) : "–") },
          { key: "event_count", label: "Events", num: true, render: (i) => (i.status === "complete" ? num(i.event_count) : "–") }, { key: "alerts", label: "Alerts", num: true, render: (i) => (i.status === "complete" ? num(i.alerts) : "–") },
          { key: "created_at", label: "Imported", hide: "md", className: "whitespace-nowrap text-label text-ink-2", render: (i) => <span title={utc(i.created_at)}>{ago(i.created_at)}</span> },
          ...(can && del ? [{ key: "x", label: "Delete", className: "w-px", render: (i: LogImport) => <span className="relative z-[1]"><IconButton small icon={Trash2} label={`Delete ${i.name}`} disabled={busy(i)} onClick={() => setGone(i)} /></span> }] : []),
        ]} />
        {d.items.length > 6 && <Button small kind="quiet" className="mt-2" onClick={() => setAll(!all)}>{all ? "Show fewer imports" : `Show all ${d.items.length} imports`}</Button>}
        <div className="mt-8">{current ? <Import key={current.id} i={current} /> : <Notice tone="warn" title="That import can’t be found" action={<Button small onClick={() => open(null)}>Show the latest import</Button>}>It may have been deleted.</Notice>}</div>
      </> : <Empty title="No logs imported yet" action={can && <Button onClick={() => url.set({ new: "1" })}>Import logs</Button>}>Import an export from Windows, Entra ID, Microsoft 365, a firewall or a Linux server. Files are read once, in isolation, and checked against the detection rules. Nothing is collected automatically.</Empty>; }}</Load>
      {can && url.get("new") === "1" && <ImportDialog onClose={() => url.set({ new: null })} onDone={(id) => url.set({ new: null, import: id, q: null, user: null, ip: null, outcome: null, category: null })} />}
      <DeleteDialog open={!!gone} onClose={() => setGone(null)} path={`/log-imports/${gone?.id}`} what="log import" refresh={["/log-imports", "/log-events", ...TOUCHES]}><p>“{gone?.name}” and its {plural(gone?.event_count ?? 0, "event")} are deleted{gone?.alerts ? <>, along with <strong className="text-ink">{plural(gone.alerts, "alert")}</strong> raised from it, including any already triaged or escalated</> : ""}. Incidents are kept. This can’t be undone.</p></DeleteDialog>
    </>
  );
}

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const refresh = useRefresh(), toast = useToast(), [file, setFile] = useState<File | null>(null), [name, setName] = useState(""), [format, setFormat] = useState("auto"), [sent, setSent] = useState<number | null>(null), [error, setError] = useState<ApiError | null>(null);
  const kept = useRef<{ file: File; up: Uploaded } | null>(null);
  async function go() {
    if (!file) return; setError(null); setSent(0);
    try {
      const up = kept.current?.file === file ? kept.current.up : await upload(file, "log", undefined, setSent); kept.current = { file, up }; setSent(1);
      const row = await api<LogImport>("/log-imports", { method: "POST", body: { file_id: up.id, name: name.trim() || file.name, format } });
      await refresh("/log-imports"); toast("File uploaded. Reading it now.", "cyan"); onDone(row.id);
    } catch (e) { setError(e as ApiError); setSent(null); }
  }
  const working = sent !== null;
  return (
    <Dialog open onClose={() => !working && onClose()} title="Import logs" description="The file is read in isolation and checked against the detection rules. Up to 50,000 events are read from one file." footer={<><Button onClick={onClose} disabled={working}>Cancel</Button><Button kind="primary" type="submit" form="import-log" busy={working} disabled={!file}>{working ? (sent < 1 ? "Uploading" : "Starting") : "Import logs"}</Button></>}>
      <form id="import-log" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Log file" required help={file ? `${bytes(file.size)}. Only import logs you are allowed to hold.` : ".evtx, .xml, .json, .ndjson, .csv, .log or .txt"}>{(p) => <Input {...p} type="file" accept=".evtx,.xml,.json,.ndjson,.jsonl,.csv,.tsv,.log,.txt" disabled={working} className="py-1.5 file:mr-3 file:border-0 file:bg-transparent file:text-label file:font-medium file:text-ink" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setError(null); if (f && (!name || name === file?.name)) setName(f.name); }} />}</Field>
        <Field label="Name">{(p) => <Input {...p} value={name} maxLength={300} disabled={working} onChange={(e) => setName(e.target.value)} placeholder="Where the log came from" />}</Field>
        <Field label="Format" required help="Choose the format if automatic detection gets it wrong.">{(p) => <Select {...p} value={format} disabled={working} onChange={(e) => setFormat(e.target.value)} options={FORMATS} />}</Field>
        {working && <Bar label="Upload progress" value={Math.round(sent * 100)} />}
        {error && <Notice tone="crit" title="The import did not start">{error.message}</Notice>}
      </form>
    </Dialog>
  );
}

/** A long queue looks the same as a stopped worker, so say so instead of spinning for ever. */
function Waiting({ i }: { i: LogImport }) {
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const slow = Date.now() - +new Date(i.created_at) > 90_000;
  return <Notice tone={slow ? "warn" : "cyan"} title={i.status === "queued" ? "Waiting to be read" : "Reading the file"} action={slow && <LinkButton small href="/automation?tab=jobs">See background jobs</LinkButton>}>{slow ? "This is taking longer than usual. The background worker may be busy or stopped, or the job may be waiting to try again." : "Events and any alerts appear here when it finishes. You can leave this page."}</Notice>;
}
function Import({ i }: { i: LogImport }) {
  const s = i.stats ?? {}, can = useCan();
  if (busy(i)) return <Region title={i.name}><Waiting i={i} /></Region>;
  if (i.status === "failed") return <Region title={i.name}><Notice tone="crit" title="This file could not be imported">{i.error || "No reason was recorded."}</Notice><p className="max-w-[72ch] text-ink-2">No events were kept{i.requested_format === "auto" ? ", and the format was detected automatically. If you know the format, import the file again and choose it." : `. It was read as ${formatName(i.requested_format)}. If that is wrong, import the file again with another format.`}</p></Region>;
  return (
    <>
      <Region title={i.name} note={[i.file_name, i.size_bytes != null && bytes(i.size_bytes), formatName(i.format)].filter(Boolean).join(" · ")} actions={i.alerts > 0 && <LinkButton small href={`/soc?status=all&import=${i.id}`}>Show {plural(i.alerts, "alert")}</LinkButton>}>
        <Strip items={[{ label: "Events kept", value: num(i.event_count), note: `of ${plural(s.total_lines ?? i.event_count, "record")} seen` }, { label: "Not understood", value: num(s.skipped), note: s.skipped ? "Left out of the results" : "Every record was read", tone: s.skipped ? "warn" : undefined }, { label: "Failed outcomes", value: num(s.outcome?.failure), note: "As recorded in the log" }, { label: "Alerts", value: num(i.alerts), note: i.alerts ? "To check, not confirmed" : "No rule matched" }]} />
        {i.warnings?.length > 0 && <Notice tone="warn" title="Read this before relying on the results"><ul className="list-disc pl-4">{i.warnings.map((w) => <li key={w} className="[overflow-wrap:anywhere]">{w}</li>)}</ul></Notice>}
        {i.alerts === 0 && i.event_count > 0 && <p className="mt-3 max-w-[72ch] text-label text-ink-3">No alerts means none of the <Link href="/soc?tab=rules" className={link}>detection rules</Link> matched. It does not mean the log is clean.</p>}
      </Region>
      {i.event_count > 0 ? <Explorer i={i} can={can} /> : <Empty title="The file held no events" />}
    </>
  );
}

function useFilled(d?: { bucket_seconds: number; items: { at: string; failure: number; other: number }[] }) {
  // The API leaves out empty periods. Put them back, or gaps in the log would be invisible.
  return useMemo(() => {
    if (!d?.items.length) return []; const step = d.bucket_seconds * 1000, a = +new Date(d.items[0].at), b = +new Date(d.items.at(-1)!.at), n = (b - a) / step + 1;
    if (n > 800) return d.items; const by = new Map(d.items.map((x) => [+new Date(x.at), x]));
    return Array.from({ length: Math.round(n) }, (_, k) => by.get(a + k * step) ?? { at: new Date(a + k * step).toISOString(), failure: 0, other: 0 });
  }, [d]);
}
const span = (s: number) => (s < 3600 ? plural(s / 60, "minute") : s < 86400 ? plural(s / 3600, "hour") : plural(s / 86400, "day"));
function Explorer({ i }: { i: LogImport; can: boolean }) {
  const url = useUrl(), q = url.get("q"), user = url.get("user"), ip = url.get("ip"), outcome = url.get("outcome"), category = url.get("category"), [offset, setOffset] = useState(0), [at, setAt] = useState<number | null>(null), top = useRef<HTMLDivElement>(null);
  const line = useGet<{ bucket_seconds: number; items: { at: string; failure: number; other: number }[] }>(`/log-events/timeline?import_id=${i.id}`, { staleTime: 60_000 }), data = useFilled(line.data);
  const p = new URLSearchParams({ import_id: i.id, limit: String(PAGE), offset: String(offset) }); if (q) p.set("q", q); if (user) p.set("user", `%${user.replace(/[\\%_]/g, "\\$&")}%`); if (ip) p.set("ip", ip.trim()); if (outcome) p.set("outcome", outcome); if (category) p.set("category", category);
  const events = useGet<List<LogEvent>>(`/log-events?${p}`, { placeholderData: (x) => x }), rows = events.data?.items ?? [], total = events.data?.total ?? 0, filtered = !!(q || user || ip || outcome || category);
  const set = (x: Record<string, string | null>) => { setOffset(0); url.set(x); };
  const long = data.length > 1 && +new Date(data.at(-1)!.at) - +new Date(data[0].at) > 86_400_000 * 1.5, dated = data.reduce((a, d) => a + d.failure + d.other, 0);
  const cats = Object.keys(i.stats?.category ?? {}).filter((c) => c !== "none"), page = (o: number) => { setOffset(o); top.current?.scrollIntoView({ block: "start" }); };
  const accounts = Object.entries((i.stats?.user ?? {}) as Record<string, number>).filter(([k]) => k !== "none").sort((a, b) => b[1] - a[1]).slice(0, 5), sources = Object.entries((i.stats?.src_ip ?? {}) as Record<string, number>).filter(([k]) => k !== "none").sort((a, b) => b[1] - a[1]).slice(0, 5);
  const Common = ({ title, rows: r, k }: { title: string; rows: [string, number][]; k: string }) => r.length ? <div className="min-w-0"><h3 className="mb-1 text-cap font-medium text-ink-3">{title}</h3><ul>{r.map(([v, n]) => <li key={v}><button type="button" onClick={() => set({ [k]: v })} className="flex min-h-7 w-full items-center justify-between gap-4 rounded-sm text-left hover:bg-hover/60 pointer-coarse:min-h-11"><span className="data min-w-0 truncate">{v}</span><span className="text-label text-ink-3 tabular-nums">{num(n)}</span></button></li>)}</ul></div> : null;
  return (
    <>
      <Region title="Events over time" note={line.data?.items.length ? `Every dated event in this import, ${span(line.data.bucket_seconds)} per bar. Filters below don’t change this chart.${dated < i.event_count ? ` ${plural(i.event_count - dated, "event")} without a timestamp ${i.event_count - dated === 1 ? "is" : "are"} not shown.` : ""}` : undefined}>
        <Load q={line} rows={4}>{() => data.length ? <div className="grid gap-x-10 gap-y-5 xl:grid-cols-[minmax(0,1fr)_300px]"><TimeChart title="Events over time" height={200} data={data} x="at" format={(v) => new Date(v).toLocaleString("en-GB", long ? { day: "numeric", month: "short", ...(line.data!.bucket_seconds < 86400 ? { hour: "2-digit", minute: "2-digit" } : {}) } : { hour: "2-digit", minute: "2-digit" })} series={[{ key: "other", label: "Succeeded or not recorded", color: "var(--bf-chart-1)" }, { key: "failure", label: "Failed", color: "var(--bf-chart-5)" }]} /><div className="grid content-start gap-5 sm:grid-cols-2 xl:grid-cols-1"><Common title="Most frequent accounts" rows={accounts} k="user" /><Common title="Most frequent source addresses" rows={sources} k="ip" /></div></div> : <p className="text-label text-ink-3">None of these events has a timestamp, so they can’t be placed on a timeline.</p>}</Load>
      </Region>
      <div ref={top} className="scroll-mt-16" /><Region title="Events" note="Times are UTC.">
        <Filters>
          <SearchBox label="Search message or raw text" value={q} onChange={(v) => set({ q: v })} className="w-full sm:w-72" />
          <SearchBox label="Account contains" value={user} onChange={(v) => set({ user: v })} className="w-full sm:w-44" />
          <SearchBox label="Exact address" value={ip} onChange={(v) => set({ ip: v })} className="w-full sm:w-44" />
          <Select aria-label="Outcome" className="w-36 max-sm:flex-1" value={outcome} blank="Any outcome" onChange={(e) => set({ outcome: e.target.value })} options={["success", "failure", { value: "unknown", label: "Not recorded" }]} />
          {cats.length > 1 && <Select aria-label="Category" className="w-40 max-sm:flex-1" value={category} blank="Any category" onChange={(e) => set({ category: e.target.value })} options={cats} />}
          {filtered && <Button kind="quiet" icon={X} onClick={() => set({ q: null, user: null, ip: null, outcome: null, category: null })}>Clear filters</Button>}
        </Filters>
        <Load q={events} rows={8}>{() => <>
          <p className="mb-1 text-cap text-ink-3" aria-live="polite">{total ? `${num(offset + 1)} to ${num(offset + rows.length)} of ${plural(total, "event")}` : ""}</p>
          <Table label="Log events" rows={rows} onRow={(e) => setAt(rows.indexOf(e))} empty={<Empty title="No events match" action={filtered && <Button onClick={() => set({ q: null, user: null, ip: null, outcome: null, category: null })}>Clear filters</Button>} />} cols={[
            { key: "ts", label: "Time", className: "whitespace-nowrap", render: (e) => <span className="data font-normal">{e.ts ? utc(e.ts) : "No timestamp"}</span> },
            { key: "message", label: "Event", className: "max-w-[520px]", render: (e) => <span className="line-clamp-2 text-label [overflow-wrap:anywhere]">{e.message || words(e.action)}</span> },
            { key: "outcome", label: "Outcome", hide: "sm", render: (e) => e.outcome === "success" || e.outcome === "failure" ? <Status tone={e.outcome === "failure" ? "warn" : "good"}>{words(e.outcome)}</Status> : <span className="text-label text-ink-3">–</span> },
            { key: "username", label: "Account", hide: "md", className: "data max-w-56 [overflow-wrap:anywhere]" }, { key: "src_ip", label: "Source", hide: "lg", className: "data max-w-48 [overflow-wrap:anywhere]" }, { key: "host", label: "Host", hide: "lg", className: "data max-w-48 [overflow-wrap:anywhere]" },
          ]} />
          {total > PAGE && <nav aria-label="Event pages" className="flex items-center gap-2 pt-4"><Button small disabled={!offset} onClick={() => page(Math.max(0, offset - PAGE))}>Previous</Button><Button small disabled={offset + PAGE >= total} onClick={() => page(offset + PAGE)}>Next</Button><span className="text-label text-ink-3">Page {offset / PAGE + 1} of {Math.ceil(total / PAGE)}</span></nav>}
        </>}</Load>
      </Region>
      {at !== null && rows[at] && <EventDialog event={rows[at]} onClose={() => setAt(null)} footer={<><Button disabled={at === 0} onClick={() => setAt(at - 1)}>Previous event</Button><Button disabled={at >= rows.length - 1} onClick={() => setAt(at + 1)}>Next event</Button></>} />}
    </>
  );
}
