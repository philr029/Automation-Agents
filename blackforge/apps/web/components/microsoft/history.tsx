"use client";
import { useQueries } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { plural, time } from "@/lib/format";
import { TimeChart } from "../charts";
import { Demo, IconButton, Notice, Problem, Region, Select, Skeleton, Table } from "../ui";
import { known, originLabel, shortLabel, type Snapshot, type SnapshotRow } from "./shared";

const METRICS: { key: string; label: string; color: string; of: (s: Record<string, any>) => number | null | undefined }[] = [
  { key: "mfa", label: "MFA registered", color: "var(--bf-chart-1)", of: (s) => s.mfa?.registered_percent }, { key: "devices", label: "Compliant devices", color: "var(--bf-chart-3)", of: (s) => s.devices?.compliant_percent }, { key: "score", label: "Secure Score", color: "var(--bf-chart-2)", of: (s) => s.secure_score?.percent },
];
const MAX = 24;
export function History({ rows, open, remove }: { rows: SnapshotRow[]; open: (id: string) => void; remove?: (r: SnapshotRow) => void }) {
  const imports = rows.some((r) => r.origin === "import"), synthetic = rows.some((r) => r.origin === "synthetic"), [picked, setOrigin] = useState(imports ? "import" : "synthetic"), origin = rows.some((r) => r.origin === picked) ? picked : imports ? "import" : "synthetic";
  const use = rows.filter((r) => r.origin === origin).slice(0, MAX).reverse(), qs = useQueries({ queries: use.map((r) => ({ queryKey: [`/microsoft/snapshots/${r.id}`], queryFn: () => api<Snapshot>(`/microsoft/snapshots/${r.id}`), staleTime: Infinity })) });
  const loading = qs.some((q) => q.isPending), bad = qs.find((q) => q.error), data = qs.flatMap((q) => (q.data ? [{ at: q.data.created_at, total: q.data.data.findings.length, ...Object.fromEntries(METRICS.map((m) => [m.key, m.of(q.data!.data.summary) ?? null])) } as Record<string, any>] : []));
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">{imports && synthetic && <Select aria-label="Snapshots to compare" className="w-52" value={origin} onChange={(e) => setOrigin(e.target.value)} options={[{ value: "import", label: "Imported snapshots" }, { value: "synthetic", label: "Synthetic snapshots" }]} />}<p className="text-label text-ink-3">Imported and synthetic snapshots are never drawn together.</p></div>
      {origin === "synthetic" && <Notice title="These lines are for practice">Each synthetic snapshot is a different invented tenant, so a change between two of them means nothing.</Notice>}
      {bad?.error ? <Problem error={bad.error} retry={() => void bad.refetch()} /> : loading ? <Skeleton rows={6} /> : <div className="mt-4 grid gap-x-10 lg:grid-cols-2">{[...METRICS, { key: "total", label: "Recommendations", color: "var(--bf-chart-4)" }].map((m) => {
        // The chart draws a missing value as zero, so snapshots without this figure are left out.
        const points = data.filter((d) => d[m.key] != null), left = data.length - points.length;
        return <Region key={m.key} title={m.label} note={left ? `${plural(left, "snapshot")} without this figure left out` : undefined}>{points.length > 1 ? <TimeChart kind="line" height={180} title={`${m.label} across snapshots`} x="at" format={(v) => time(v)} unit={m.key === "total" ? "" : "%"} data={points} series={[m]} /> : <p className="text-ink-3">{points.length ? <>One snapshot has this figure: <span className="text-ink tabular-nums">{points[0][m.key]}{m.key === "total" ? "" : "%"}</span>. A trend needs two.</> : "No snapshot has this figure."}</p>}</Region>;
      })}</div>}
      <Region title="Snapshots" className="mt-4" flush><Table label="Snapshots" rows={rows} onRow={(r) => open(r.id)} cols={[
        { key: "label", label: "Snapshot", render: (r) => <span className="inline-flex flex-wrap items-center gap-2">{shortLabel(r)}{r.is_demo && <Demo />}</span> }, { key: "origin", label: "Origin", hide: "sm", render: originLabel }, { key: "created_at", label: "Added", className: "whitespace-nowrap", render: (r) => time(r.created_at) }, { key: "findings", label: "Recommendations", num: true, hide: "sm", render: (r) => known(r.findings) },
        { key: "x", label: "Actions", num: true, render: (r) => remove && <span className="relative z-10"><IconButton icon={Trash2} label={`Delete ${shortLabel(r)}, ${time(r.created_at)}`} onClick={() => remove(r)} /></span> },
      ]} /></Region>
    </>
  );
}
