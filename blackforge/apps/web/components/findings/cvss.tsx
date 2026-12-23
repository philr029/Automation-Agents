"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, useSend, type ApiError } from "@/lib/api";
import { cx, words } from "@/lib/format";
import { Button, CopyButton, Dialog, Field, Input, Notice, Status, Toggle, useToast } from "../ui";
import { METRICS, readVector, vectorOf, type Choice } from "./cvss-metrics";
import type { Row } from "./data";

export function CvssDialog({ finding, onClose }: { finding: Row; onClose: () => void }) {
  const start = finding.cvss_vector ? readVector(finding.cvss_vector) : null; const [choice, setChoice] = useState<Choice>(start?.choice ?? {}), [paste, setPaste] = useState(""), [match, setMatch] = useState(true); const toast = useToast();
  const vector = vectorOf(choice), left = METRICS.filter((m) => !choice[m.key]), read = paste.trim() ? readVector(paste) : null;
  const q = useQuery<{ score: number; severity: string }, ApiError>({ queryKey: ["cvss", vector], queryFn: () => api("/cvss", { method: "POST", body: { vector } }), enabled: !!vector, staleTime: Infinity });
  const save = useSend<Row, Record<string, unknown>>("PATCH", `/findings/${finding.id}`, { refresh: ["/findings", "/dashboard"], onSuccess: () => { toast("CVSS score saved"); onClose(); } });
  const differs = !!q.data && q.data.severity !== finding.severity;
  return (
    <Dialog open wide onClose={onClose} title="CVSS 3.1 base score" description="Judge the weakness itself, not how likely an attack is." footer={<>
      {finding.cvss_vector && <Button kind="quiet" className="mr-auto" busy={save.isPending} onClick={() => save.mutate({ cvss_vector: null })}>Remove score</Button>}
      <Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!vector || !q.data} busy={save.isPending} onClick={() => save.mutate({ cvss_vector: vector, ...(match && differs ? { severity: q.data!.severity } : {}) })}>Save score</Button></>}>
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 border-b border-line bg-surface px-5 py-3">
        <div role="status" className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1">{!vector ? <p className="text-ink-2">{left.length === METRICS.length ? "Choose one option in each group." : `Still to choose: ${left.map((m) => m.label.toLowerCase()).join(", ")}.`}</p> : q.data ? <><span className="figure">{Number(q.data.score).toFixed(1)}</span><Status value={q.data.severity} /></> : q.error ? <p className="text-crit">{q.error.message}</p> : <p className="text-ink-2">Working out the score…</p>}</div>
        {vector && <div className="flex flex-wrap items-center gap-2"><span className="data min-w-0 text-ink-2 [overflow-wrap:anywhere]">{vector}</span><CopyButton text={vector} /></div>}
      </div>
      {save.error && <Notice tone="crit">{save.error.message}</Notice>}
      <div className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2">{METRICS.map((m) => (
        <fieldset key={m.key} className="min-w-0"><legend className="mb-1 text-label font-semibold">{m.label}</legend>{m.options.map(([v, l, help]) => (
          <label key={v} className={cx("flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover pointer-coarse:min-h-11", choice[m.key] === v && "bg-raised")}><input type="radio" name={`cvss-${m.key}`} value={v} checked={choice[m.key] === v} onChange={() => setChoice((c) => ({ ...c, [m.key]: v }))} className="mt-0.5 size-4 shrink-0 accent-[var(--bf-cyan)]" /><span className="min-w-0"><span className="block text-label">{l}</span><span className="block text-cap text-ink-3">{help}</span></span></label>))}</fieldset>))}</div>
      <div className="mt-6 space-y-3 border-t border-line pt-4">
        {differs && <Toggle checked={match} onChange={setMatch} label={`Also change severity to ${words(q.data!.severity).toLowerCase()}`} help={`The finding is rated ${words(finding.severity).toLowerCase()}. Keep that if the context justifies it.`} />}
        <Field label="Start from a vector" help={read?.extra.length ? `Base metrics filled in. ${read.extra.join(", ")} left out: only the base score is recorded.` : "Paste a CVSS v3.0 or v3.1 vector to fill in the options above."} error={paste.trim() && !read ? "This is not a complete v3.0 or v3.1 vector." : undefined}>{(p) => <Input {...p} className="font-mono" value={paste} placeholder="CVSS:3.1/AV:N/AC:L/…" autoComplete="off" spellCheck={false} onChange={(e) => { setPaste(e.target.value); const r = readVector(e.target.value); if (r) setChoice(r.choice); }} />}</Field>
      </div>
    </Dialog>
  );
}
