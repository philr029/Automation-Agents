"use client";
import { RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { ago, time, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { Button, Dialog, Empty, Facts, Load, Notice, Select, Status, Table, useToast } from "../ui";
import { going, jobName, jobState, outcome, took, useCatalogue, type Job } from "./shared";

const REFRESH = ["/jobs", "/schedules", "/dashboard", "/intel/feeds", "/reports", "/captures", "/log-imports"];
export function Jobs() {
  const [status, setStatus] = useParam("status"), [open, setOpen] = useState<string | null>(null), cat = useCatalogue(), can = useCan("automation.manage"), toast = useToast(), fail = (e: Error) => toast(e.message, "crit");
  const q = useGet<{ items: Job[] }>(`/jobs${status ? `?status=${encodeURIComponent(status)}` : ""}`, { placeholderData: (x: any) => x, refetchInterval: (x) => (x.state.data?.items.some((j) => going(j.status)) ? 2500 : 20_000) });
  const retry = useSend<any, Job>("POST", (j) => `/jobs/${j.id}/retry`, { refresh: REFRESH, body: () => ({}), onSuccess: () => toast("Job added back to the queue", "cyan") }), cancel = useSend<any, Job>("POST", (j) => `/jobs/${j.id}/cancel`, { refresh: REFRESH, body: () => ({}), onSuccess: () => toast("Job cancelled") });
  const job = q.data?.items.find((j) => j.id === open);
  const act = (j: Job) => can && (["failed", "cancelled"].includes(j.status) ? <Button small icon={RotateCcw} aria-label={`Retry ${jobName(cat.data, j.kind)}`} busy={retry.isPending && retry.variables.id === j.id} onClick={() => retry.mutate(j, { onError: fail })}>Retry</Button> : j.status === "queued" ? <Button small icon={X} aria-label={`Cancel ${jobName(cat.data, j.kind)}`} busy={cancel.isPending && cancel.variables.id === j.id} onClick={() => cancel.mutate(j, { onError: fail })}>Cancel</Button> : null);
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><Select aria-label="Job status" blank="Every status" className="w-44" value={status} onChange={(e) => setStatus(e.target.value || null)} options={["queued", "running", "complete", "failed", "cancelled"]} /><p className="text-label text-ink-3">The most recent 100 jobs. A failed job is tried up to three times before it stops.</p></div>
      <Load q={q}>{(d) => <Table label="Jobs" rows={d.items} onRow={(j) => setOpen(j.id)} cols={[
        { key: "kind", label: "Job", render: (j) => <>{jobName(cat.data, j.kind)}{j.error && <span className="mt-0.5 line-clamp-2 max-w-[60ch] text-cap font-normal text-crit">{j.error}</span>}</> },
        { key: "status", label: "Status", render: (j) => <Status value={j.status}>{jobState(j)}</Status> }, { key: "attempts", label: "Tries", hide: "md", render: (j) => `${j.attempts} of ${j.max_attempts}` },
        { key: "created_at", label: "Requested", hide: "sm", className: "whitespace-nowrap", render: (j) => <span title={utc(j.created_at)}>{time(j.created_at)}</span> }, { key: "took", label: "Took", hide: "md", render: took },
        { key: "act", label: "Actions", num: true, render: (j) => <span className="relative z-10">{act(j)}</span> },
      ]} empty={status ? <Empty title={`No ${words(status).toLowerCase()} jobs`}>Choose another status to see more.</Empty> : <Empty title="No jobs yet">Imports, reports and schedules appear here when they run.</Empty>} />}</Load>
      {job && <Dialog open onClose={() => setOpen(null)} title={jobName(cat.data, job.kind)} description={cat.data?.jobs.find((j) => j.kind === job.kind)?.description} footer={act(job) || undefined}>
        <Status value={job.status}>{jobState(job)}</Status>
        {job.error && <Notice tone={job.status === "queued" ? "warn" : "crit"} title={job.status === "queued" ? `Another try is due ${ago(job.run_at)}` : "This job failed"}>{job.error}</Notice>}
        <Facts className="mt-3" rows={[["Requested", time(job.created_at, true)], ["Started", time(job.started_at, true)], ["Finished", time(job.finished_at, true)], ["Took", took(job)], ["Tries", `${job.attempts} of ${job.max_attempts}`], ["Result", outcome(job.result) || "None recorded"], ["Job ID", <span key="i" className="data">{job.id}</span>]]} />
      </Dialog>}
    </>
  );
}
