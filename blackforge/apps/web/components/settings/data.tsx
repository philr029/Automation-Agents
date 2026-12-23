"use client";
import { Download, FlaskConical, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, saveAs, useGet, useSend } from "@/lib/api";
import { bytes, day, num, plural, today, words } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { Button, Confirm, Load, Notice, Region, Status, Table, useToast } from "../ui";
import { signOut } from "./security";

export function Data() { const admin = useCan("org.admin"); return <div className="max-w-4xl"><Export />{admin && <Demonstration />}<Retention /><Delete /></div>; }
function Export() {
  const toast = useToast(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [made, setMade] = useState<{ size: number; rows: number } | null>(null);
  async function go() {
    setBusy(true); setError(""); setMade(null);
    try { const d = await api<Record<string, unknown>>("/me/export"), text = JSON.stringify(d, null, 2), size = new Blob([text]).size; saveAs(text, `blackforge-export-${today()}.json`, "application/json"); setMade({ size, rows: Object.values(d).reduce<number>((a, v) => a + (Array.isArray(v) ? v.length : 0), 0) }); toast("Export downloaded"); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <Region title="Export"><p className="max-w-[72ch] text-ink-2">One JSON file with every record this account can read, plus your study progress and AI conversations. Uploaded files and generated reports are listed but not included, so download those separately. Each type stops at 50,000 records. The file is not encrypted, so store it carefully.</p>{error && <Notice tone="crit" title="Nothing was exported">{error}</Notice>}<div className="mt-4 flex flex-wrap items-center gap-4"><Button icon={Download} busy={busy} onClick={() => void go()}>Export my data</Button>{made && <p role="status" className="text-label text-ink-2">{plural(made.rows, "record")}, {bytes(made.size)}</p>}</div></Region>;
}
function Demonstration() {
  const toast = useToast(), q = useGet<{ total: number }>("/engagements?is_demo=true&limit=1"), [ask, setAsk] = useState<"add" | "remove" | null>(null), done = (t: string) => () => { setAsk(null); toast(t); };
  const add = useSend("POST", "/demo", { refresh: ["/"], onSuccess: done("Demonstration data added. Sample logs are being processed.") }), drop = useSend("DELETE", "/demo", { refresh: ["/"], onSuccess: done("Demonstration data removed") });
  return <Region title="Demonstration data"><Load q={q} rows={1}>{(d) => <><p className="mb-2"><Status tone={d.total ? "violet" : "none"}>{d.total ? "Demonstration engagements are loaded" : "No demonstration engagements"}</Status></p><p className="max-w-[72ch] text-ink-2">Records about a fictional organisation, marked Demo wherever they appear. Adding or removing them does not change records you made, but it affects everyone in the workspace.</p><div className="mt-4 flex flex-wrap gap-2">{!d.total && <Button icon={FlaskConical} onClick={() => { add.reset(); setAsk("add"); }}>Add demonstration data</Button>}<Button icon={Trash2} onClick={() => { drop.reset(); setAsk("remove"); }}>Remove demonstration data</Button></div></>}</Load>
    <Confirm open={ask === "add"} onClose={() => setAsk(null)} title="Add demonstration data?" action="Add demonstration data" busy={add.isPending} error={add.error} onConfirm={() => add.mutate({})}><p>Everyone in the workspace will see fictional engagements, findings, incidents, evidence and more, each marked Demo.</p></Confirm>
    <Confirm open={ask === "remove"} onClose={() => setAsk(null)} title="Remove demonstration data?" action="Remove demonstration data" busy={drop.isPending} error={drop.error} onConfirm={() => drop.mutate(undefined)}><p>Every record marked Demo will be deleted for everyone, including any you have edited and findings made from synthetic data. Your own records stay. You can add a fresh set later.</p></Confirm></Region>;
}
function Retention() {
  const q = useGet<{ items: any[]; total: number }>("/evidence?limit=500"), jobs = useGet<{ items: any[] }>("/schedules"), s = jobs.data?.items.find((x) => x.kind === "retention_review" && x.enabled), now = today();
  return <Region title="Retention"><p className="max-w-[72ch] text-ink-2">BLACKFORGE never deletes records because of their age. You set a retention date on each case or piece of evidence, and the retention review tells you when one has passed. Disposal is always your decision.</p>
    {jobs.data && <p className="mt-3 text-label">{s ? <Status tone="good">Retention review is on, next run {day(s.next_run_at)}</Status> : <Status tone="warn">Retention review is off</Status>} <Link href="/automation" className="ml-3 text-cyan underline">Open schedules</Link></p>}
    <Load q={q} rows={2}>{(d) => { const held = d.items.filter((e) => e.status !== "disposed"), late = held.filter((e) => !e.legal_hold && e.retention_until && e.retention_until < now), none = held.filter((e) => !e.retention_until).length; return <div className="mt-4">{held.length === 0 ? <p className="text-ink-3">No evidence is held.</p> : <><p className="text-label text-ink-2">{plural(held.length, "evidence item")} held{d.total > d.items.length && ` in the first ${num(d.items.length)}`}: {num(late.length)} past retention, {num(none)} with no date, {num(held.filter((e) => e.legal_hold).length)} on legal hold.</p>{late.length > 0 && <Table label="Evidence past retention" rows={late.slice(0, 20)} href={(e) => `/forensics/evidence/${e.id}`} cols={[{ key: "title", label: "Evidence", render: (e) => <>{e.title}<span className="data block font-normal text-ink-3">{e.reference}</span></> }, { key: "status", label: "Status", render: (e) => words(e.status) }, { key: "retention_until", label: "Keep until", render: (e) => <span className="text-warn">{day(e.retention_until)}</span> }]} />}</>}</div>; }}</Load></Region>;
}
function Delete() {
  const me = useMe(), q = useGet<{ items: { id: string; role: string }[] }>("/members"), [open, setOpen] = useState(false), m = useSend("POST", "/me/delete", { body: () => ({ confirm: me.email }), onSuccess: () => void signOut() });
  const people = q.data?.items ?? [], alone = people.length === 1, stuck = me.role === "owner" && !alone && people.filter((p) => p.role === "owner").length === 1;
  return <Region title="Delete account"><p className="max-w-[72ch] text-ink-2">{alone ? "You are the only member, so this also deletes the workspace: every record, uploaded file, report and audit entry." : "This deletes your sign-in, profile, study progress and AI conversations. Records you created stay with the workspace."} It can’t be undone. Backups made by your hosting provider may hold a copy until they expire.</p>{stuck && <Notice tone="warn" title="You are the only owner">Make someone else an owner in Members first.</Notice>}<div className="mt-4"><Button kind="danger" icon={Trash2} disabled={!q.data || stuck} onClick={() => { m.reset(); setOpen(true); }}>Delete my account</Button></div>
    {open && <Confirm open onClose={() => setOpen(false)} title="Delete your account?" action={alone ? "Delete account and workspace" : "Delete my account"} match={me.email} busy={m.isPending || m.isSuccess} error={m.error} onConfirm={() => m.mutate(undefined)}><p>{alone ? `“${me.organisation.name}” and everything in it will be deleted with your account.` : "You will be signed out everywhere and will not be able to get back in."}</p><p>Export your data first if you might need it.</p></Confirm>}</Region>;
}
