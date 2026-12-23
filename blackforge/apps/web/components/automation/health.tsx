"use client";
import { Activity } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useGet, useRefresh, useSend } from "@/lib/api";
import { ago, time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Button, Empty, Load, Notice, Status, Table, useToast } from "../ui";
import { going, type Job } from "./shared";

const NAMES: Record<string, [string, string]> = {
  database: ["Database", "Confirms that records can be read and saved."], storage: ["File storage", "Confirms the file store can be reached. It does not write a test file."], ai: ["AI provider", "Looks for a key. The provider is not called, because that costs money."], email: ["Email", "Looks for mail server settings. No message is sent."], microsoft_graph: ["Microsoft Graph", "Never connected. Imports and synthetic data only."],
  "feed:cisa_kev": ["CISA KEV source", "Result of the last download."], "feed:nvd": ["NVD source", "Result of the last download."], "feed:msrc": ["Microsoft MSRC source", "Result of the last download."], "feed:ncsc": ["UK NCSC source", "Result of the last download."], "feed:attack": ["MITRE ATT&CK source", "Result of the last download."],
};
interface Check { key: string; enabled: boolean; status: string; detail: string | null; last_checked_at: string | null; last_success_at: string | null }
export function Health() {
  const [wait, setWait] = useState<string | null>(null), can = useCan("automation.manage"), toast = useToast(), refresh = useRefresh(), done = useRef(new Set<string>());
  const q = useGet<{ items: Check[] }>("/integrations", { refetchInterval: 60_000 }), jobs = useGet<{ items: Job[] }>("/jobs", { refetchInterval: wait ? 1500 : 60_000 });
  const go = useSend<{ job_id: string | null }>("POST", "/integrations/check", { refresh: ["/jobs"], onSuccess: (r) => { const id = r.job_id ?? jobs.data?.items.find((j) => j.kind === "health_check" && going(j.status))?.id ?? null; setWait(id); if (!r.job_id) toast("A check is already waiting to run", "cyan"); } });
  const job = jobs.data?.items.find((j) => j.id === wait), last = jobs.data?.items.find((j) => j.finished_at && ["complete", "failed"].includes(j.status)), failed = job && (job.status === "failed" || (job.status === "queued" && job.error));
  useEffect(() => { if (job && !going(job.status) && !done.current.has(job.id)) { done.current.add(job.id); setWait(null); void refresh("/integrations", "/dashboard"); toast(job.status === "complete" ? "Checks finished" : "The checks did not finish", job.status === "complete" ? "good" : "crit"); } }, [job, refresh, toast]);
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><p className="max-w-[68ch] text-ink-2">Each result is from the last time the check ran, not from this moment. “Configured” means settings were found, not that the service was contacted.</p>{can && <Button kind="primary" icon={Activity} busy={go.isPending || !!wait} onClick={() => go.mutate({}, { onError: (e) => toast(e.message, "crit") })}>{wait ? "Checking" : "Run checks now"}</Button>}</div>
      {failed && <Notice tone="warn" title="The last try failed">{job.error}</Notice>}
      {jobs.data && <p className="mb-3 text-label"><Status tone={last ? "good" : "none"}>{last ? `Background worker last finished a job ${ago(last.finished_at)}` : "The background worker has not finished a job yet"}</Status></p>}
      <Load q={q}>{(d) => <Table label="Integration checks" rowKey="key" rows={[...d.items].sort((a, b) => Number(a.key.startsWith("feed:")) - Number(b.key.startsWith("feed:")))} cols={[
        { key: "key", label: "Service", render: (c) => <>{NAMES[c.key]?.[0] ?? c.key}<span className="block text-cap font-normal text-ink-3">{NAMES[c.key]?.[1]}</span></> },
        { key: "status", label: "Result", render: (c) => c.last_checked_at ? <Status value={c.status}>{c.status === "unknown" ? "No result" : undefined}</Status> : <Status tone="none">Not checked yet</Status> },
        { key: "detail", label: "Detail", hide: "sm", render: (c) => <span className="text-label text-ink-2 [overflow-wrap:anywhere]">{c.detail ?? "–"}{c.key.startsWith("feed:") && !c.enabled && <span className="block text-cap text-ink-3">Source is off</span>}</span> },
        { key: "last_checked_at", label: "Last checked", className: "sm:whitespace-nowrap", render: (c) => c.last_checked_at ? <><span className="text-label max-sm:hidden">{time(c.last_checked_at)}</span><span className="block text-cap text-ink-3">{ago(c.last_checked_at)}</span></> : <span className="text-label text-ink-3">Never</span> },
        { key: "last_success_at", label: "Last healthy", hide: "lg", className: "whitespace-nowrap", render: (c) => c.last_success_at ? time(c.last_success_at) : "Never" },
      ]} empty={<Empty title="No checks have run yet">Run the checks now, or wait for the health check schedule.</Empty>} />}</Load>
    </>
  );
}
