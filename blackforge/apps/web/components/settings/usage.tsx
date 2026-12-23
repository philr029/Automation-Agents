"use client";
import { useGet } from "@/lib/api";
import { bytes, num, plural, time } from "@/lib/format";
import { Bars } from "../charts";
import { Bar, Load, Notice, Region, Strip } from "../ui";

const PURPOSE: Record<string, string> = { attachment: "Attachments", evidence: "Evidence", log: "Logs", capture: "Packet captures", authorisation: "Authorisations", import: "Imports", report: "Reports" };
export function Usage() {
  const q = useGet<any>("/usage"), files = useGet<{ items: { purpose: string; size_bytes: number }[]; total: number }>("/files"), jobs = useGet<{ items: { status: string }[] }>("/jobs");
  return <Load q={q}>{(u) => { const pct = u.storage_quota_bytes ? (u.storage_bytes / u.storage_quota_bytes) * 100 : 0, by = new Map<string, number>(); for (const f of files.data?.items ?? []) by.set(f.purpose, (by.get(f.purpose) ?? 0) + Number(f.size_bytes)); const failed = jobs.data?.items.filter((j) => j.status === "failed").length; return (
    <>
      <Strip items={[{ label: "File storage", value: bytes(u.storage_bytes), note: plural(u.storage_files, "file") }, { label: "Jobs this month", value: num(u.jobs_this_month), note: failed === undefined ? undefined : failed ? `${failed} of the last ${jobs.data!.items.length} failed` : `None of the last ${jobs.data!.items.length} failed` }, { label: "Database", value: bytes(u.database_bytes), note: "The whole database, not only this workspace" }]} />
      <div className="mt-6 grid gap-x-10 lg:grid-cols-2">
        <Region title="Storage"><p className="mb-1.5 flex justify-between gap-4 text-label"><span className="text-ink-2">Used</span><span className="tabular-nums">{bytes(u.storage_bytes)} <span className="text-ink-3">of {bytes(u.storage_quota_bytes)}</span></span></p><Bar label="Storage used" value={pct} tone={pct > 85 ? "warn" : "cyan"} />{pct > 85 && <Notice tone="warn" title="Storage is nearly full">Uploads are refused once the limit is reached. Delete files you no longer need.</Notice>}
          {by.size > 0 && <div className="mt-6"><h3 className="mb-3 text-label font-medium">By type{files.data!.total >= 500 && <span className="font-normal text-ink-3">, latest 500 files</span>}</h3><Bars data={[...by].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value, label: PURPOSE[name] }))} format={bytes} /></div>}</Region>
        <Region title="Backups"><Notice tone="warn" title="Backups are not monitored here">{u.backup.detail}</Notice><p className="mt-3 text-ink-2">BLACKFORGE cannot tell you when the last backup ran or whether it can be restored. Uploaded files are stored separately from the database, so check that both are covered, and test a restore.</p></Region>
      </div>
      <p className="mt-4 text-cap text-ink-3">Measured {time(new Date(q.dataUpdatedAt).toISOString())}</p>
    </>); }}</Load>;
}
