"use client";
import { Download, Plus, Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { saveAs, useGet } from "@/lib/api";
import { day, num, plural, today, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useNew } from "@/lib/params";
import { RecordDialog } from "../record-form";
import { Button, Demo, Empty, Input, Load, Page, Select, Status, Table, useToast } from "../ui";
import { SEVERITIES, STATUSES, findingFields, late, list, named, toCsv, useEvery, useFilter, type Row } from "./data";

const only = (v: string, allowed: string[]) => v.split(",").filter((x) => allowed.includes(x)), PAGE = 100;
/** A URL may ask for several values at once. The combination is offered as one more choice, so nothing is hidden. */
const several = (v: string[]) => (v.length > 1 ? [{ value: v.join(","), label: v.map(words).join(", ") }] : []);
export function Findings() {
  const router = useRouter(), path = usePathname(), write = useCan(), toast = useToast(), saved = useRef<string | null>(null);
  const [status, setStatus] = useFilter("status"), [severity, setSeverity] = useFilter("severity"), [due, setDue] = useFilter("due"), [q, setQ] = useFilter("q"), [engagement, setEngagement] = useFilter("engagement"), [open, setOpen] = useNew();
  const [text, setText] = useState(q), [show, setShow] = useState(PAGE), typing = useRef(q);
  useEffect(() => { if (q !== typing.current) { typing.current = q; setText(q); } }, [q]);
  useEffect(() => { const v = text.trim(); if (v === typing.current) return; const t = setTimeout(() => { typing.current = v; setQ(v || null); }, 250); return () => clearTimeout(t); }, [text, setQ]);
  const st = only(status, STATUSES), sv = only(severity, SEVERITIES), key = [st.join(","), sv.join(","), due, q, engagement].join("|"); useEffect(() => setShow(PAGE), [key]);
  const query = new URLSearchParams({ ...(st.length && { status: st.join(",") }), ...(sv.length && { severity: sv.join(",") }), ...(q && { q: q.slice(0, 200) }), ...(engagement && { engagement_id: engagement }) }).toString();
  const data = useEvery(`/findings${query ? `?${query}` : ""}`), engagements = useGet<{ items: Row[] }>(list("/engagements")); const filtered = !!(st.length || sv.length || due || q || engagement);
  const close = () => { const id = saved.current; saved.current = null; if (!id) return setOpen(false); window.history.replaceState(null, "", path); router.push(`/findings/${id}`); };
  const rows = (data.data ?? []).filter((f) => due !== "overdue" || late(f));
  return (
    <Page title="Findings" sub="Every weakness recorded in this workspace, most severe first." actions={<><Button icon={Download} disabled={!rows.length || data.isPlaceholderData} onClick={() => { saveAs(toCsv(rows), `findings-${today()}.csv`, "text/csv;charset=utf-8"); toast(`${plural(rows.length, "finding")} exported`); }}>Export CSV</Button>{write && <Button kind="primary" icon={Plus} onClick={() => setOpen(true)}>New finding</Button>}</>}>
      <div className="mb-2 grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        <label className="relative max-lg:col-span-2 lg:w-64"><span className="sr-only">Search findings</span><Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" /><Input type="search" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Search title, detail, category" className="pl-8" /></label>
        <Select aria-label="Severity" className="lg:w-40" value={sv.join(",")} onChange={(e) => setSeverity(e.target.value || null)} blank="Any severity" options={[...SEVERITIES, ...several(sv)]} />
        <Select aria-label="Status" className="lg:w-44" value={st.join(",")} onChange={(e) => setStatus(e.target.value || null)} blank="Any status" options={[...STATUSES, ...several(st)]} />
        <Select aria-label="Due" className="lg:w-36" value={due === "overdue" ? due : ""} onChange={(e) => setDue(e.target.value || null)} blank="Any due date" options={[{ value: "overdue", label: "Overdue" }]} />
        <Select aria-label="Engagement" className="lg:w-60" value={engagement} onChange={(e) => setEngagement(e.target.value || null)} blank="Any engagement" options={named(engagements.data?.items)} />
        {filtered && <Button kind="quiet" className="max-lg:col-span-2" onClick={() => { typing.current = ""; setText(""); window.history.replaceState(null, "", path); }}>Clear filters</Button>}
      </div>
      <Load q={data}>{() => <div aria-busy={data.isPlaceholderData} className={data.isPlaceholderData ? "opacity-60" : undefined}>
        <p role="status" className="py-1 text-cap text-ink-3">{plural(rows.length, "finding")}</p>
        <Table label="Findings" rows={rows.slice(0, show)} href={(f) => `/findings/${f.id}`} empty={filtered ? <Empty title="No findings match">Change or clear the filters above.</Empty> : <Empty title="No findings yet">Record one here, or open an engagement and import them from an existing report.</Empty>} cols={[
          { key: "title", label: "Finding", render: (f) => <span className="inline-flex flex-wrap items-center gap-2">{f.title}{f.is_demo && <Demo />}</span> }, { key: "severity", label: "Severity", render: (f) => <Status value={f.severity} /> }, { key: "status", label: "Status", hide: "sm", render: (f) => <Status value={f.status} /> },
          { key: "cvss_score", label: "CVSS", num: true, hide: "md", render: (f) => (f.cvss_score == null ? "–" : Number(f.cvss_score).toFixed(1)) }, { key: "engagement_name", label: "Engagement", hide: "lg", className: "max-w-64" }, { key: "asset_name", label: "Asset", hide: "lg" },
          { key: "due_on", label: "Due", hide: "sm", render: (f) => <span className="whitespace-nowrap">{day(f.due_on)}{late(f) && <span className="block text-cap text-warn">Overdue</span>}</span> },
        ]} />
        {rows.length > show && <div className="flex items-center gap-4 py-4"><Button onClick={() => setShow(show + PAGE)}>Show more</Button><span className="text-label text-ink-3">{num(show)} of {num(rows.length)} shown. The export includes all of them.</span></div>}
      </div>}</Load>
      <RecordDialog open={open && write && (!engagement || !!engagements.data)} onClose={close} wide title="New finding" description="Record the essentials now. Scoring, evidence and retests come next." path="/findings" refresh={["/findings", "/dashboard"]} onSaved={(r) => { saved.current = r.id; }} submit="Create finding"
        fields={[...findingFields({ engagements: engagements.data?.items, engagement }).map((f) => (f.name === "found_on" ? { ...f, default: today() } : f)), { name: "description", label: "Description", type: "textarea", rows: 6 }, { name: "impact", label: "Impact", type: "textarea" }, { name: "recommendation", label: "Recommendation", type: "textarea" }]} />
    </Page>
  );
}
