"use client";
import { ExternalLink } from "lucide-react";
import { useGet } from "@/lib/api";
import { CopyButton, Load, Notice, Region, Status } from "../ui";
import { reportName } from "./shared";

interface Need { dashboard: string; endpoint: string; permissions: string[]; optional_permissions: Record<string, string>; licensing: string; limits: string; docs: string }
export function Permissions() {
  const q = useGet<{ items: Need[]; connected: boolean }>("/microsoft/permissions");
  return <Load q={q} rows={8}>{(d) => { const all = [...new Set(d.items.flatMap((i) => i.permissions))].sort(); return (
    <>
      <p className="mb-2"><Status tone={d.connected ? "good" : "none"}>{d.connected ? "Connected" : "Not connected"}</Status></p>
      <p className="max-w-[72ch] text-ink-2">BLACKFORGE has no feature that connects to a tenant today. If one is added and you approve it, this is the least it would need. Every permission is read-only, applies to the application rather than to a signed-in person, and needs consent from a tenant administrator.</p>
      <Notice title={`${all.length} read-only permissions in total`} action={<CopyButton text={all.join("\n")} label="Copy list" />}><span className="data">{all.join(", ")}</span></Notice>
      <Region title="What each part would read" flush><ul>{d.items.map((i) => (
        <li key={i.dashboard} className="grid gap-x-8 gap-y-2 border-t border-line py-4 lg:grid-cols-[180px_minmax(0,1fr)_minmax(0,1.2fr)]">
          <div><h3 className="text-head">{reportName(i.dashboard)}</h3></div>
          <div className="min-w-0 space-y-2"><div><p className="text-cap text-ink-3">Required</p>{i.permissions.map((p) => <p key={p} className="data">{p}</p>)}</div>{Object.entries(i.optional_permissions).map(([p, why]) => <div key={p}><p className="text-cap text-ink-3">Optional</p><p className="data">{p}</p><p className="text-cap text-ink-2">{why}</p></div>)}<div><p className="text-cap text-ink-3">Request</p><p className="data text-ink-2 [overflow-wrap:anywhere]">{i.endpoint}</p></div></div>
          <div className="min-w-0 space-y-2 text-label text-ink-2"><p><span className="font-medium text-ink">Licence: </span>{i.licensing}</p><p><span className="font-medium text-ink">Limits: </span>{i.limits}</p><p className="data text-ink-3 [overflow-wrap:anywhere]">{i.docs}</p>{i.docs.startsWith("https://learn.microsoft.com/") && <a href={i.docs} target="_blank" rel="noopener noreferrer" aria-label={`Open documentation for ${reportName(i.dashboard)} in a new tab`} className="inline-flex min-h-8 items-center gap-1.5 font-medium text-cyan underline underline-offset-2 pointer-coarse:min-h-11"><ExternalLink size={14} aria-hidden />Open documentation</a>}</div>
        </li>))}</ul></Region>
    </>); }}</Load>;
}
