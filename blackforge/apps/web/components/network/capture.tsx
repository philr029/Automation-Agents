"use client";
import { MoreHorizontal, Pencil, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Bars, TimeChart } from "@/components/charts";
import { DeleteDialog, RecordDialog } from "@/components/record-form";
import { Button, Demo, Dialog, Empty, Facts, Input, LinkButton, Load, Menu, Notice, Page, Region, Select, Strip, Tab, Table, Tabs } from "@/components/ui";
import { useGet, useRefresh } from "@/lib/api";
import { bytes, cx, day, num, plural, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { duration, working } from "./captures";
import { Notes } from "@/components/notes";
import { isPrivate, matches, observe, type Capture, type Conversation, type Observation, type Packet, type PacketFilter, type Summary } from "./observations";

const PAGE = 100, end = (h: string | null, p: number | null) => (h ? (p != null ? (h.includes(":") ? `[${h}]:${p}` : `${h}:${p}`) : h) : "–");
const clock = (t: string | null) => (t ? new Date(t).toISOString().slice(11, 23) : "–");

export function CaptureDetail({ id }: { id: string }) {
  const q = useGet<Capture>(`/captures/${id}`, { refetchInterval: (x) => (x.state.data && working(x.state.data) ? 2000 : false), staleTime: 60_000 });
  return q.data ? <Body c={q.data} /> : <Page title="Packet capture" back={{ href: "/network", label: "Captures" }}><Load q={q} rows={9}>{() => null}</Load></Page>;
}
function Body({ c }: { c: Capture }) {
  const can = useCan(), del = useCan("records.delete"), keep = useCan("evidence.manage"), router = useRouter(), refresh = useRefresh(), [edit, setEdit] = useState(false), [gone, setGone] = useState(false), [save, setSave] = useState(false);
  const held = useGet<{ items: { id: string; reference: string }[] }>(c.file_id ? `/evidence?file_id=${c.file_id}&limit=1` : null), ev = held.data?.items[0];
  const was = useRef(working(c)), now = working(c); useEffect(() => { if (was.current && !now) void refresh("/captures?", "/dashboard"); was.current = now; }, [now, refresh]);
  return (
    <Page back={{ href: "/network", label: "Captures" }} title={c.name} sub={<>{c.description && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{c.description}</p>}<p className="mt-1 flex flex-wrap items-center gap-x-3 text-label text-ink-3">Uploaded {day(c.created_at)}{c.is_demo && <Demo />}</p></>}
      actions={<>{can && <Button icon={Pencil} onClick={() => setEdit(true)}>Edit details</Button>}{ev ? <LinkButton href={`/forensics/evidence/${ev.id}`}>Held as evidence {ev.reference}</LinkButton> : keep && c.file_id && held.data && <Button kind="primary" onClick={() => setSave(true)}>Save as evidence</Button>}{can && del && <Menu trigger={<Button aria-label="More actions"><MoreHorizontal size={16} aria-hidden /></Button>} items={[{ label: "Delete capture", icon: Trash2, danger: true, disabled: now, onSelect: () => setGone(true) }]} />}</>}>
      {now ? <Waiting c={c} /> : c.status === "failed" ? <><Notice tone="crit" title="This capture could not be read">{c.error || "No reason was recorded."}</Notice><p className="max-w-[72ch] text-ink-2">Nothing was analysed. Open the file in Wireshark, save it again as .pcapng and upload the new copy. The original upload has not been changed.</p><Notes type="capture" id={c.id} /></> : <Analysis c={c} s={c.summary as Summary} />}
      <RecordDialog open={edit} onClose={() => setEdit(false)} title="Edit capture" path="/captures" record={c} fields={[{ name: "name", label: "Name", required: true }, { name: "description", label: "Description", type: "textarea" }]} refresh={["/captures"]} />
      {save && <Save c={c} onClose={() => setSave(false)} />}
      <DeleteDialog open={gone} onClose={() => setGone(false)} path={`/captures/${c.id}`} what="capture" refresh={[]} onDeleted={() => { router.push("/network"); void refresh("/captures?", "/dashboard"); }}><p>The analysis of “{c.name}” is deleted.{ev ? ` The file stays in the evidence store as ${ev.reference}.` : ""} This can’t be undone.</p></DeleteDialog>
    </Page>
  );
}
function Waiting({ c }: { c: Capture }) {
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const slow = Date.now() - +new Date(c.created_at) > 90_000;
  return <Notice tone={slow ? "warn" : "cyan"} title={c.status === "queued" ? "Waiting to be read" : "Reading the capture"} action={slow && <LinkButton small href="/automation?tab=jobs">See background jobs</LinkButton>}>{slow ? "This is taking longer than usual. The background worker may be busy or stopped, or the job may be waiting to try again." : "The summary appears here when it finishes. You can leave this page."}</Notice>;
}
function Save({ c, onClose }: { c: Capture; onClose: () => void }) {
  const cases = useGet<{ items: any[] }>("/cases?status=open,on_hold&limit=200"), incidents = useGet<{ items: any[] }>("/incidents?status=new,investigating,contained&limit=200"), pick = (q: typeof cases) => (q.data?.items ?? []).map((x) => ({ value: x.id, label: `${x.reference} ${x.title}` }));
  return <RecordDialog open onClose={onClose} title="New evidence record" description="Registers the original uploaded file with its SHA-256 and starts its chain of custody. Evidence can’t be deleted afterwards, only disposed of." path={`/captures/${c.id}/evidence`} submit="Save as evidence" refresh={["/evidence", "/dashboard"]} wide fields={[
    { name: "title", label: "Title", required: true, default: c.name }, { name: "description", label: "Description", type: "textarea", rows: 3, default: c.description },
    { name: "case_id", label: "Case", type: "select", options: pick(cases), blank: "No case", half: true }, { name: "incident_id", label: "Incident", type: "select", options: pick(incidents), blank: "No incident", half: true },
    { name: "collected_by", label: "Collected by", half: true, placeholder: "Who made the capture" }, { name: "source_location", label: "Collected from", half: true, placeholder: "Device, interface or site" }, { name: "collected_at", label: "Collected", type: "datetime", half: true, default: c.summary?.last ?? undefined, help: c.summary?.last ? "Filled in from the last packet, in your local time." : "In your local time. Left empty, now is used." },
  ]} />;
}

function Analysis({ c, s }: { c: Capture; s: Summary }) {
  const [tab, setTab] = useParam("tab", "overview"), [filter, setFilter] = useState<PacketFilter>({}), packets = c.packets ?? [], seen = useMemo(() => observe(s, packets), [s, packets]);
  const show = (f: PacketFilter) => { setFilter(f); setTab("packets"); }, partial = packets.length < s.packets;
  return (
    <>
      <Strip items={[{ label: "Packets", value: num(s.packets), note: s.malformed ? `${num(s.malformed)} could not be decoded` : "All decoded" }, { label: "On the wire", value: bytes(s.bytes), note: `${s.format} · ${s.link_types.join(", ")}` }, { label: "Length", value: duration(s.duration_seconds), note: s.first ? `From ${utc(s.first)}` : "No timestamps" }, { label: "Conversations", value: num(s.conversation_total), note: `${num(s.dns_queries.length)}${s.dns_queries.length >= 500 ? " or more" : ""} different DNS lookups` }]} />
      {s.warnings?.length > 0 && <Notice tone="warn" title="Read this before relying on the results"><ul className="list-disc pl-4">{s.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>}
      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview" }, { id: "conversations", label: "Conversations", count: s.conversation_total }, { id: "dns", label: "DNS and names", count: s.dns_queries.length }, { id: "packets", label: "Packets", count: packets.length }, { id: "notes", label: "Notes" }]}>
        <Tab id="overview"><Overview s={s} seen={seen} partial={partial} show={show} /></Tab>
        <Tab id="conversations"><Conversations s={s} show={show} /></Tab>
        <Tab id="dns"><Names s={s} show={show} /></Tab>
        <Tab id="packets"><Packets packets={packets} total={s.packets} filter={filter} setFilter={setFilter} /></Tab>
        <Tab id="notes"><Notes type="capture" id={c.id} /></Tab>
      </Tabs></div>
    </>
  );
}

function Observed({ o, show }: { o: Observation; show: (f: PacketFilter) => void }) {
  return <li className="border-b border-line py-4 first:pt-1 last:border-0"><div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"><h3 className="min-w-0 max-w-[72ch] flex-1 basis-72 text-[15px] font-medium leading-[21px] [overflow-wrap:anywhere]">{o.title}</h3>{o.filter && <Button small onClick={() => show(o.filter!)}>Show packets</Button>}</div><p className="mt-1 max-w-[80ch] text-ink-2 [overflow-wrap:anywhere]">{o.detail}</p><p className="mt-2 max-w-[80ch] text-label text-ink-2"><span className="font-medium text-ink">{words(o.confidence)} confidence.</span> {o.reason}</p><p className="mt-1 max-w-[80ch] text-label text-ink-3">Ordinary explanations: {o.benign.join("; ")}.</p></li>;
}
function Overview({ s, seen, partial, show }: { s: Summary; seen: Observation[]; partial: boolean; show: (f: PacketFilter) => void }) {
  const [by, setBy] = useState<"bytes" | "packets">("bytes"), long = s.duration_seconds > 86_400, ends = (list: Summary["top_sources"]) => list.slice(0, 8).map((x) => ({ name: x.name, value: x[by], label: <span className="data">{x.name}</span> }));
  const size = (n: number) => (by === "bytes" ? bytes(n) : num(n));
  return (
    <>
      <Region className="border-t-0" title="Traffic over time" note={s.timeline.length ? `${by === "bytes" ? "Bytes" : "Packets"} in each ${duration(s.bucket_seconds)}, UTC` : undefined} actions={<Select aria-label="Measure" value={by} onChange={(e) => setBy(e.target.value as "bytes")} options={["bytes", "packets"]} className="w-32" />}>
        {s.timeline.length ? <TimeChart kind={s.timeline.length < 3 ? "bar" : "area"} height={210} title={`Traffic over time, in ${by}`} data={s.timeline} x="start" format={(v) => { const t = new Date(v).toISOString(); return long ? `${t.slice(5, 10)} ${t.slice(11, 16)}` : t.slice(11, 19); }} series={[{ key: by, label: words(by), color: "var(--bf-chart-1)" }]} unit={` ${by}`} /> : <p className="text-label text-ink-3">No packet has a usable timestamp, so there is no timeline.</p>}
      </Region>
      <Region title="Observations" note="Worked out from the counts in this capture by fixed rules. They describe patterns, not intent, and none confirms an attack.">
        {seen.length ? <ul>{seen.map((o) => <Observed key={o.id} o={o} show={show} />)}</ul> : <p className="max-w-[72ch] text-ink-2">None of the patterns this page looks for was found: port or address sweeps, many generated DNS names, evenly timed connections, or two-way traffic on unencrypted ports. That does not mean the traffic is safe.</p>}
        {partial && <p className="mt-2 text-label text-ink-3">Timing patterns were looked for only in the first {num(5000)} packets.</p>}
      </Region>
      <div className="grid gap-x-10 lg:grid-cols-3">
        <Region title="Protocols"><Bars data={s.protocols.slice(0, 8).map((p) => ({ name: p.name, value: p[by], label: p.name }))} format={size} onPick={(n) => show({ proto: n })} /></Region>
        <Region title="Busiest senders"><Bars data={ends(s.top_sources)} format={size} onPick={(n) => show({ host: n })} /></Region>
        <Region title="Busiest receivers"><Bars data={ends(s.top_destinations)} format={size} onPick={(n) => show({ host: n })} /></Region>
      </div>
      <Region title="Service ports" note="Counted by the lower port of each packet, which is usually the service. Names are the usual use of a port, not what was detected.">{s.ports.length ? <Table label="Service ports" rows={s.ports.slice(0, 15).map((p) => ({ ...p, id: `${p.port}${p.protocol}` }))} onRow={(p) => show({ port: String(p.port), proto: p.protocol })} cols={[{ key: "port", label: "Port", render: (p) => <span className="data">{p.port}/{p.protocol}</span> }, { key: "service", label: "Usual service", className: "text-label text-ink-2", render: (p) => p.service ?? "Not a well-known port" }, { key: "packets", label: "Packets", num: true, render: (p) => num(p.packets) }]} /> : <p className="text-label text-ink-3">No TCP or UDP traffic.</p>}</Region>
    </>
  );
}

type Sort = "bytes" | "packets" | "first";
function Conversations({ s, show }: { s: Summary; show: (f: PacketFilter) => void }) {
  const [q, setQ] = useState(""), [sort, setSort] = useState<Sort>("bytes"), [scope, setScope] = useState(""), [limit, setLimit] = useState(50), find = useDeferredValue(q.trim().toLowerCase());
  const rows = useMemo(() => s.conversations.map((c, i) => ({ ...c, id: String(i) })).filter((c) => (!find || `${end(c.a, c.a_port)} ${end(c.b, c.b_port)} ${c.protocol}`.toLowerCase().includes(find)) && (!scope || (scope === "public" ? !isPrivate(c.a) || !isPrivate(c.b) : isPrivate(c.a) && isPrivate(c.b)))).sort((x, y) => sort === "first" ? (x.first ?? "~").localeCompare(y.first ?? "~") : y[sort] - x[sort]), [s, find, sort, scope]);
  return (
    <>
      <div role="group" aria-label="Filters" className="mb-3 flex flex-wrap items-center gap-2"><Input type="search" aria-label="Search address, port or protocol" placeholder="Search address, port or protocol" value={q} onChange={(e) => { setQ(e.target.value); setLimit(50); }} className="sm:max-w-72" /><Select aria-label="Scope" className="w-52 max-sm:flex-1" value={scope} blank="All addresses" onChange={(e) => { setScope(e.target.value); setLimit(50); }} options={[{ value: "private", label: "Private to private only" }, { value: "public", label: "Involves a public address" }]} /><Select aria-label="Sort by" className="w-40 max-sm:flex-1" value={sort} onChange={(e) => setSort(e.target.value as Sort)} options={[{ value: "bytes", label: "Most bytes" }, { value: "packets", label: "Most packets" }, { value: "first", label: "Earliest first" }]} /></div>
      <p className="mb-1 text-cap text-ink-3" aria-live="polite">{plural(rows.length, "conversation")}{s.conversation_total > s.conversations.length && ` of the ${num(s.conversations.length)} largest`}. “From” is the side that sent the first packet in the capture.</p>
      <Table<Conversation & { id: string }> label="Conversations" rows={rows.slice(0, limit)} onRow={(c) => show({ host: c.a, peer: c.b, proto: c.protocol, ...(c.a_port ? { port: String(c.a_port) } : {}) })} empty={<Empty title="No conversations match" />} cols={[
        { key: "a", label: "From", render: (c) => <><span className="data font-normal">{end(c.a, c.a_port)}</span><span className="data block font-normal text-ink-3 sm:hidden">to {end(c.b, c.b_port)}</span></> }, { key: "b", label: "To", hide: "sm", render: (c) => <span className="data [overflow-wrap:anywhere]">{end(c.b, c.b_port)}</span> }, { key: "protocol", label: "Protocol", hide: "sm", className: "text-label" },
        { key: "packets", label: "Packets", num: true, render: (c) => num(c.packets) }, { key: "sent", label: "Sent", num: true, hide: "md", className: "whitespace-nowrap", render: (c) => bytes(c.bytes_a_to_b) }, { key: "back", label: "Returned", num: true, hide: "md", className: "whitespace-nowrap", render: (c) => bytes(c.bytes - c.bytes_a_to_b) }, { key: "first", label: "Started (UTC)", hide: "lg", render: (c) => <span className="data">{clock(c.first)}</span> }, { key: "last", label: "Lasted", num: true, hide: "lg", className: "whitespace-nowrap", render: (c) => (c.first && c.last ? duration((+new Date(c.last) - +new Date(c.first)) / 1000) : "–") },
      ]} />
      {rows.length > limit && <Button className="mt-4" onClick={() => setLimit(limit + 50)}>Show {Math.min(50, rows.length - limit)} more</Button>}
    </>
  );
}
function Names({ s, show }: { s: Summary; show: (f: PacketFilter) => void }) {
  const [q, setQ] = useState(""), [limit, setLimit] = useState(50), rows = s.dns_queries.map((d) => ({ ...d, id: `${d.name} ${d.type}` })).filter((d) => !q || `${d.name} ${d.type} ${d.clients.join(" ")}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <Region className="border-t-0" title="DNS lookups" note="Names that were asked for. Answers are not analysed. Names are shown as text and are never opened.">
        <Input type="search" aria-label="Search name, type or client" placeholder="Search name, type or client" value={q} onChange={(e) => { setQ(e.target.value); setLimit(50); }} className="mb-2 sm:max-w-72" />
        <Table label="DNS lookups" rows={rows.slice(0, limit)} onRow={(d) => show({ q: d.name })} empty={<p className="py-4 text-label text-ink-3">{q ? "No lookups match that search." : "No unencrypted DNS lookups were seen. Clients may use DNS over HTTPS or TLS, or have cached the answers."}</p>} cols={[{ key: "name", label: "Name", render: (d) => <span className="data font-normal">{d.name}</span> }, { key: "type", label: "Type", className: "data" }, { key: "count", label: "Lookups", num: true, render: (d) => num(d.count) }, { key: "clients", label: "Asked by", hide: "sm", className: "data [overflow-wrap:anywhere]", render: (d) => <>{d.clients.slice(0, 3).join(", ")}{d.clients.length > 3 && ` and ${d.clients.length - 3} more`}</> }]} />
        {rows.length > limit && <Button className="mt-4" onClick={() => setLimit(limit + 50)}>Show {Math.min(50, rows.length - limit)} more</Button>}
      </Region>
      <Region title="TLS server names and HTTP requests"><p className="max-w-[72ch] text-ink-2">This analysis doesn’t extract TLS server names (SNI) or HTTP hosts and headers. To see them, open the original capture in Wireshark and use the filters <code className="data">tls.handshake.extensions_server_name</code> and <code className="data">http.request</code>.</p></Region>
    </>
  );
}

function Packets({ packets, total, filter: f, setFilter }: { packets: Packet[]; total: number; filter: PacketFilter; setFilter: (f: PacketFilter) => void }) {
  const [page, setPage] = useState(0), [at, setAt] = useState<number | null>(null), top = useRef<HTMLDivElement>(null), wanted = useDeferredValue(f), protos = useMemo(() => [...new Set(packets.map((p) => p.proto))].sort(), [packets]);
  const clean = Object.fromEntries(Object.entries(wanted).map(([k, v]) => [k, v?.trim()]).filter(([, v]) => v)) as PacketFilter, sig = JSON.stringify(clean), rows = useMemo(() => packets.filter((p) => matches(p, JSON.parse(sig))), [packets, sig]);
  useEffect(() => setPage(0), [sig]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)), from = page * PAGE, shown = rows.slice(from, from + PAGE), p = at !== null ? rows[at] : undefined, any = Object.values(f).some(Boolean);
  const turn = (n: number) => { setPage(n); top.current?.scrollIntoView({ block: "start" }); }, step = (n: number) => { setAt(n); setPage(Math.floor(n / PAGE)); };
  const box = (k: "q" | "host" | "peer" | "port", label: string, w: string) => <Input type="search" aria-label={label} placeholder={label} value={f[k] ?? ""} onChange={(e) => setFilter({ ...f, [k]: e.target.value })} className={w} />;
  if (!packets.length) return <Empty title="No packet list was kept for this capture" />;
  return (
    <>
      <div ref={top} className="scroll-mt-16" />
      <div role="group" aria-label="Packet filters" className="mb-3 flex flex-wrap items-center gap-2">{box("q", "Search packets", "sm:!w-56")}{box("host", "Exact address", "max-sm:!w-[calc(50%-4px)] sm:!w-44")}{box("peer", "And address", "max-sm:!w-[calc(50%-4px)] sm:!w-44")}{box("port", "Port", "max-sm:flex-1 max-sm:!w-0 sm:!w-24")}<Select aria-label="Protocol" className="w-36 max-sm:flex-1" value={f.proto ?? ""} blank="Any protocol" onChange={(e) => setFilter({ ...f, proto: e.target.value })} options={protos.map((x) => ({ value: x, label: x }))} />{any && <Button kind="quiet" icon={X} onClick={() => setFilter({})}>Clear filters</Button>}</div>
      <p className="mb-1 text-cap text-ink-3" aria-live="polite">{any ? `${num(rows.length)} of ${plural(packets.length, "listed packet")} match.` : `${plural(packets.length, "packet")}.`}{total > packets.length && ` Only the first ${num(packets.length)} of ${num(total)} are listed, so later packets can’t be found here.`} Times are UTC.</p>
      <Table label="Packets" rowKey="n" rows={shown} onRow={(r) => setAt(from + shown.indexOf(r))} empty={<Empty title="No packets match" action={<Button onClick={() => setFilter({})}>Clear filters</Button>} />} cols={[
        { key: "n", label: "No.", className: "!min-w-0 !py-1.5", render: (r) => <span className="data font-normal tabular-nums"><span className="sr-only">Packet </span>{r.n}</span> }, { key: "ts", label: "Time", className: "whitespace-nowrap !py-1.5", hide: "sm", render: (r) => <span className="data">{clock(r.ts)}</span> },
        { key: "src", label: "From", className: "!py-1.5", render: (r) => <><span className="data [overflow-wrap:anywhere]">{end(r.src, r.sport)}</span><span className="data block text-ink-3 [overflow-wrap:anywhere] sm:hidden">to {end(r.dst, r.dport)}</span></> }, { key: "dst", label: "To", hide: "sm", className: "!py-1.5", render: (r) => <span className="data [overflow-wrap:anywhere]">{end(r.dst, r.dport)}</span> },
        { key: "proto", label: "Protocol", className: cx("text-label !py-1.5") }, { key: "len", label: "Bytes", num: true, hide: "sm", className: "!py-1.5", render: (r) => num(r.len) }, { key: "info", label: "Detail", hide: "md", className: "data !py-1.5 text-ink-2 [overflow-wrap:anywhere]" },
      ]} />
      {pages > 1 && <nav aria-label="Packet pages" className="flex items-center gap-2 pt-4"><Button small disabled={!page} onClick={() => turn(page - 1)}>Previous</Button><Button small disabled={page >= pages - 1} onClick={() => turn(page + 1)}>Next</Button><span className="text-label text-ink-3">Page {page + 1} of {pages}</span></nav>}
      {p && <Dialog open onClose={() => setAt(null)} title={`Packet ${num(p.n)}`} description={p.ts ? `${p.ts.replace("T", " ").replace(/Z$|\+00:00$/, "")} UTC` : "No usable timestamp"} wide footer={<><Button disabled={!at} onClick={() => step(at! - 1)}>Previous packet</Button><Button disabled={at! >= rows.length - 1} onClick={() => step(at! + 1)}>Next packet</Button></>}>
        <Facts rows={[["From", <span key="a" className="data">{p.src ?? "–"}</span>], ["To", <span key="b" className="data">{p.dst ?? "–"}</span>], ["Source port", p.sport ?? "–"], ["Destination port", p.dport ?? "–"], ["Protocol", p.proto], ["Bytes on the wire", num(p.len)]]} />
        <h3 className="mb-1 mt-5 text-head">Detail</h3><p className="data [overflow-wrap:anywhere]">{p.info || "None recorded."}</p>
        <p className="mt-4 text-label text-ink-3">Packet contents are not stored here. Use the original file in Wireshark to see them, with the packet number above.</p>
        {p.src && p.dst && <Button small className="mt-4" onClick={() => { setAt(null); setFilter({ host: p.src!, peer: p.dst!, proto: p.proto, ...(p.sport ? { port: String(Math.max(p.sport, p.dport ?? 0)) } : {}) }); }}>Show this conversation</Button>}
      </Dialog>}
    </>
  );
}
