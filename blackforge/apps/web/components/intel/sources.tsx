"use client";
import { Switch as S } from "radix-ui";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useGet, useRefresh, useSend } from "@/lib/api";
import { ago, num, time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Button, Facts, Load, Notice, Status, useToast } from "../ui";
import { ExternalAddress, feedState, useFeeds, type Feed } from "./shared";

const NOTES: Record<string, string> = {
  cisa_kev: "Vulnerabilities CISA has confirmed as exploited, with the date US federal agencies must fix them by.", nvd: "CVE records with CVSS scores. Updates cover recently changed records, not the whole database.",
  msrc: "The latest monthly Microsoft security release.", ncsc: "News and guidance from the UK’s national authority. Most items carry no score.", attack: "Tactics and techniques used by the coverage tab. The download is about 55 MB.",
};
export function Sources() {
  const feeds = useFeeds(), again = useRefresh(), [watching, setWatching] = useState(false);
  const jobs = useGet<{ items: any[] }>("/jobs", { refetchInterval: watching ? 3000 : false });
  const active = (jobs.data?.items ?? []).filter((j) => j.kind === "refresh_intel" && ["queued", "running"].includes(j.status)), busy = active.length > 0, was = useRef(false);
  useEffect(() => { if (busy) setWatching(true); else if (was.current) { setWatching(false); void again("/intel"); } was.current = busy; }, [busy, again]);
  // A failed try is queued again, so the error can be read before the last retry ends.
  const seen = active.map((j) => j.attempts + j.status + (j.error ?? "")).join(); useEffect(() => { if (seen) void again("/intel/feeds"); }, [seen]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <p className="max-w-[72ch] text-ink-2">Each source is a plain download by the BLACKFORGE server from the publisher. Nothing about you, your software or your watchlist is sent. Turning a source off stops updates and keeps what was already stored.</p>
      {busy && <Notice title="An update is waiting or running">{active[0].error ? <>The last try failed: {active[0].error} {active[0].status === "queued" && `Another try is due ${ago(active[0].run_at)}.`}</> : "Records appear here once the download finishes."}</Notice>}
      <Load q={feeds}>{(d) => <div className="mt-4">{d.items.map((f) => <Source key={f.source} f={f} onStart={() => setWatching(true)} />)}</div>}</Load>
    </>
  );
}
function Source({ f, onStart }: { f: Feed; onStart: () => void }) {
  const toast = useToast(), admin = useCan("org.admin"), automate = useCan("automation.manage"), s = feedState(f), fail = (e: Error) => toast(e.message, "crit");
  const set = useSend<any, { enabled: boolean }>("PUT", `/intel/feeds/${f.source}`, { refresh: ["/intel/feeds", "/jobs", "/schedules"], onSuccess: (_, b) => { if (b.enabled) onStart(); toast(b.enabled ? `${f.name} is on. First update requested, and daily updates are scheduled.` : `${f.name} is off`); } });
  const go = useSend<{ job_id: string | null }>("POST", `/intel/feeds/${f.source}/refresh`, { refresh: ["/intel/feeds", "/jobs"], onSuccess: (r) => { onStart(); toast(r.job_id ? "Update requested" : "An update is already waiting or running", "cyan"); } });
  return (
    <section aria-labelledby={`feed-${f.source}`} className="border-t border-line py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72"><h2 id={`feed-${f.source}`} className="text-head">{f.name}</h2><p className="mt-0.5 max-w-[68ch] text-label text-ink-2">{NOTES[f.source]}</p><p className="mt-2"><Status tone={s.tone}>{s.text}</Status></p></div>
        <div className="flex items-center gap-4">{automate && f.enabled && <Button small icon={RefreshCw} busy={go.isPending} onClick={() => go.mutate({}, { onError: fail })} aria-label={`Update now: ${f.name}`}>Update now</Button>}{admin ? <span className="flex items-center gap-3 text-label"><span aria-hidden>{f.enabled ? "On" : "Off"}</span><Switch label={f.name} checked={f.enabled} disabled={set.isPending} onChange={(enabled) => set.mutate({ enabled }, { onError: fail })} /></span> : <span className="text-label text-ink-3">{f.enabled ? "On" : "Off"}</span>}</div>
      </div>
      {f.last_error && <Notice tone={f.last_success_at ? "warn" : "crit"} title="The last update failed">{f.last_error}{f.last_success_at ? ` You are seeing data from ${time(f.last_success_at)}.` : " No data from this source has been stored."}</Notice>}
      <Facts className="mt-3 sm:grid-cols-2 xl:grid-cols-3" rows={[["Last successful update", f.last_success_at ? time(f.last_success_at) : "Never"], ["Last attempt", f.last_attempt_at ? time(f.last_attempt_at) : "Never"], ["Records stored", num(f.item_count)]]} />
      <p className="mt-3 text-cap text-ink-3">Licence and attribution: {f.attribution}</p>
      {f.origin && f.last_success_at && <p className="mt-1 text-cap text-ink-3">Last downloaded from: <span className="data [overflow-wrap:anywhere]">{f.origin}</span></p>}
      <ExternalAddress url={f.url} className="border-0 py-1" />
    </section>
  );
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <span className="inline-grid place-items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"><S.Root checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} className="relative h-6 w-10 shrink-0 rounded-full pointer-coarse:before:absolute pointer-coarse:before:-inset-x-0.5 pointer-coarse:before:-inset-y-2.5 border border-line-strong bg-canvas transition-colors data-[state=checked]:border-cyan data-[state=checked]:bg-cyan disabled:opacity-50"><S.Thumb className="block size-4 translate-x-1 rounded-full bg-ink-2 transition-transform data-[state=checked]:translate-x-[19px] data-[state=checked]:bg-on-accent" /></S.Root></span>;
}
