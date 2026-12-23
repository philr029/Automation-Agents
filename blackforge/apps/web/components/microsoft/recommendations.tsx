"use client";
import { ShieldPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useSend } from "@/lib/api";
import { plural, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Button, Dialog, Empty, Notice, Select, Status } from "../ui";
import { reportName, type Snapshot, type TenantFinding } from "./shared";

export function Recommendations({ s }: { s: Snapshot }) {
  const [sev, setSev] = useState(""), [ask, setAsk] = useState<TenantFinding | null>(null), [made, setMade] = useState<Record<string, string>>({}), can = useCan(), list = s.data.findings.filter((f) => !sev || f.severity === sev);
  const m = useSend<{ id: string }, TenantFinding>("POST", `/microsoft/snapshots/${s.id}/findings`, { refresh: ["/findings", "/dashboard"], body: (f) => ({ finding: f.id }), onSuccess: (r, f) => { setMade((x) => ({ ...x, [f.id]: r.id })); setAsk(null); } });
  if (!s.data.findings.length) return <Empty title="No recommendations">None of the checks found a problem in the reports provided. Reports that were not included were not checked.</Empty>;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-4"><Select aria-label="Severity" blank="Any severity" className="w-44" value={sev} onChange={(e) => setSev(e.target.value)} options={["high", "medium", "low", { value: "informational", label: "Informational" }]} /><p role="status" className="text-label text-ink-3">{plural(list.length, "recommendation")}</p></div>
      <ul className="border-t border-line">{list.map((f) => (
        <li key={f.id} className="grid gap-x-8 gap-y-3 border-b border-line py-5 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-4 gap-y-1"><h2 className="text-head">{f.title}</h2><Status value={f.severity === "informational" ? "info" : f.severity}>{words(f.severity)}</Status></div>
            <p className="mt-1.5 max-w-[72ch] text-ink-2">{f.description}</p><p className="mt-1.5 max-w-[72ch]"><span className="font-medium">What to do: </span><span className="text-ink-2">{f.recommendation}</span></p>
            {f.affected_total > 0 && <details className="mt-2"><summary className="inline-flex min-h-8 items-center text-label text-cyan underline underline-offset-2 pointer-coarse:min-h-11">{plural(f.affected_total, "affected item")}</summary><ul className="data mt-1 max-h-60 columns-1 gap-8 overflow-y-auto text-ink-2 md:columns-2">{f.affected.map((a) => <li key={a} className="[overflow-wrap:anywhere]">{a}</li>)}</ul>{f.affected_total > f.affected.length && <p className="mt-1 text-cap text-ink-3">The snapshot keeps the first {f.affected.length}.</p>}</details>}
            <p className="mt-2 text-cap text-ink-3">From: {f.source_reports.map(reportName).join(", ")}</p></div>
          <div className="lg:text-right">{made[f.id] ? <Status tone="good"><Link href={`/findings/${made[f.id]}`} className="text-cyan underline">Finding created</Link></Status> : can && <Button small icon={ShieldPlus} aria-label={`Create finding: ${f.title}`} onClick={() => { m.reset(); setAsk(f); }}>Create finding</Button>}</div>
        </li>))}</ul>
      <Dialog open={!!ask} onClose={() => setAsk(null)} title="Create finding" footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button kind="primary" busy={m.isPending} onClick={() => ask && m.mutate(ask)}>Create finding</Button></>}>{ask && <div className="space-y-3 text-ink-2"><p>“{ask.title}” will be added to Findings with its description, recommendation{ask.affected_total ? ` and ${ask.affected_total > 50 ? "the first 50 affected items" : plural(ask.affected_total, "affected item")}` : ""}.</p>{s.is_demo && <p>It will be marked Demo, because this snapshot is synthetic.</p>}<p>If you have already created it, this makes a second copy.</p>{m.error && <Notice tone="crit">{m.error.message}</Notice>}</div>}</Dialog>
    </>
  );
}
