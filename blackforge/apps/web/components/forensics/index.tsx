"use client";
import { Plus, Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useGet } from "@/lib/api";
import { day, num, today, utc, words } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { useNew, useParam } from "@/lib/params";
import { RecordDialog } from "../record-form";
import { Button, Demo, Empty, Input, Load, Page, Select, Status, Tab, Table, Tabs } from "../ui";
import { Integrity, Limits, caseFields, list, useFilter, type List, type Row } from "./data";
import { Register } from "./register";

export function Forensics() {
  const router = useRouter(), path = usePathname(), me = useMe(), manage = useCan("evidence.manage"), saved = useRef<string | null>(null); const [raw, setTab] = useParam("tab", "cases"), tab = raw === "evidence" ? raw : "cases"; const [open, setOpen] = useNew();
  const go = (to: string) => { window.history.replaceState(null, "", tab === "evidence" ? `${path}?tab=evidence` : path); router.push(to); };
  return (
    <Page title="Forensics" sub="Cases, the evidence in them, and who has handled it." actions={manage && <Button kind="primary" icon={Plus} onClick={() => setOpen(true)}>{tab === "evidence" ? "Register evidence" : "New case"}</Button>}>
      <Limits />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "cases", label: "Cases" }, { id: "evidence", label: "Evidence" }]}>
        <Tab id="cases"><Cases /></Tab><Tab id="evidence"><EvidenceRegister /></Tab>
      </Tabs>
      <RecordDialog open={open && manage && tab === "cases"} onClose={() => { const id = saved.current; saved.current = null; if (id) go(`/forensics/${id}`); else setOpen(false); }} title="New case" path="/cases" refresh={["/cases"]} onSaved={(r) => { saved.current = r.id; }} submit="Open case" fields={caseFields.filter((f) => f.name !== "status").map((f) => (f.name === "opened_on" ? { ...f, default: today() } : f.name === "lead_name" ? { ...f, default: me.display_name } : f))} />
      {open && manage && tab === "evidence" && <Register onClose={() => setOpen(false)} onDone={(e) => go(`/forensics/evidence/${e.id}`)} />}
    </Page>
  );
}
const Find = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <label className="relative sm:w-72"><span className="sr-only">{label}</span><Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" /><Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} className="pl-8" /></label>;
const has = (q: string, ...s: (string | null | undefined)[]) => { const t = s.filter(Boolean).join(" ").toLowerCase(); return q.trim().toLowerCase().split(/\s+/).every((w) => t.includes(w)); };
function Cases() {
  const q = useGet<List>(list("/cases")); const [text, setText] = useState(""), [status, setStatus] = useFilter("status"), wanted = status.split(",").filter(Boolean);
  return <><div className="mb-2 grid gap-2 sm:flex"><Find label="Search cases" value={text} onChange={setText} /><Select aria-label="Status" className="sm:w-40" value={wanted.length === 1 ? status : ""} onChange={(e) => setStatus(e.target.value || null)} blank="Any status" options={["open", "on_hold", "closed"]} /></div>
    <Load q={q}>{({ items, total }) => <><Table label="Cases" rows={items.filter((k) => (!wanted.length || wanted.includes(k.status)) && has(text, k.reference, k.title, k.lead_name))} href={(k) => `/forensics/${k.id}`} empty={items.length ? <Empty title="No cases match">Change or clear the filters above.</Empty> : <Empty title="No cases yet">Open a case to keep related evidence, its custody and your notes together.</Empty>} cols={[
      { key: "title", label: "Case", render: (k) => <span className="inline-flex flex-wrap items-center gap-2"><span className="data text-ink-3">{k.reference}</span>{k.title}{k.is_demo && <Demo />}</span> }, { key: "status", label: "Status", render: (k) => <Status value={k.status} tone={k.status === "open" ? "cyan" : undefined} /> }, { key: "legal_hold", label: "Legal hold", hide: "sm", render: (k) => (k.legal_hold ? <Status tone="warn">On hold</Status> : "None") }, { key: "lead_name", label: "Lead", hide: "md" }, { key: "opened_on", label: "Opened", hide: "md", render: (k) => <span className="whitespace-nowrap">{day(k.opened_on)}</span> }, { key: "retention_until", label: "Keep until", hide: "lg", render: (k) => <span className="whitespace-nowrap">{day(k.retention_until)}</span> }]} />
      {total > items.length && <p className="py-3 text-label text-ink-3">Showing the newest {num(items.length)} of {num(total)}.</p>}</>}</Load></>;
}
function EvidenceRegister() {
  const q = useGet<List>(list("/evidence")); const [text, setText] = useState(""), [status, setStatus] = useFilter("status"), [check, setCheck] = useFilter("integrity");
  const checks: Record<string, (e: Row) => boolean> = { failed: (e) => e.last_verified_ok === false, unverified: (e) => !!e.file_id && e.last_verified_ok == null, matched: (e) => e.last_verified_ok === true };
  return <><div className="mb-2 grid gap-2 sm:flex sm:flex-wrap"><Find label="Search reference, title or hash" value={text} onChange={setText} /><Select aria-label="Status" className="sm:w-40" value={status} onChange={(e) => setStatus(e.target.value || null)} blank="Any status" options={["registered", "in_review", "reviewed", "disposed"]} /><Select aria-label="Integrity" className="sm:w-48" value={check in checks ? check : ""} onChange={(e) => setCheck(e.target.value || null)} blank="Any integrity result" options={[{ value: "failed", label: "Hash does not match" }, { value: "unverified", label: "Not verified yet" }, { value: "matched", label: "Hash matched" }]} /></div>
    <Load q={q}>{({ items, total }) => <><Table label="Evidence register" rows={items.filter((e) => (!status || e.status === status) && (!checks[check] || checks[check](e)) && has(text, e.reference, e.title, e.sha256, e.file_name, e.case_reference))} href={(e) => `/forensics/evidence/${e.id}`} empty={items.length ? <Empty title="No evidence matches">Change or clear the filters above.</Empty> : <Empty title="No evidence registered">Register a file or a physical item. Its hash and chain of custody start at that moment.</Empty>} cols={[
      { key: "title", label: "Item", render: (e) => <span className="inline-flex flex-wrap items-center gap-2"><span className="data text-ink-3">{e.reference}</span>{e.title}{e.is_demo && <Demo />}</span> }, { key: "status", label: "Status", hide: "sm", render: (e) => <Status value={e.status} /> }, { key: "last_verified_ok", label: "Integrity", render: (e) => <Integrity e={e} /> }, { key: "case_reference", label: "Case", hide: "md", render: (e) => <span className="data">{e.case_reference ?? "–"}</span> }, { key: "kind", label: "Kind", hide: "lg", render: (e) => (e.kind === "derived" ? "Working copy" : words(e.kind)) }, { key: "collected_at", label: "Collected (UTC)", hide: "lg", render: (e) => <span className="data whitespace-nowrap">{utc(e.collected_at)}</span> }, { key: "legal_hold", label: "Legal hold", hide: "lg", render: (e) => (e.legal_hold ? <Status tone="warn">On hold</Status> : "None") }]} />
      {total > items.length && <p className="py-3 text-label text-ink-3">Showing the newest {num(items.length)} of {num(total)}. Search in the header finds older items.</p>}</>}</Load></>;
}
