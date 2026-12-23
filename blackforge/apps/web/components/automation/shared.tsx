"use client";
import { Switch as S } from "radix-ui";
import { useGet } from "@/lib/api";
import { words } from "@/lib/format";

export interface Catalogue { jobs: { kind: string; name: string; schedulable: boolean; description: string }[]; triggers: Record<string, { name: string; fields: string[] }>; actions: Record<string, { name: string; params: string[] }> }
export interface Job { id: string; kind: string; status: string; attempts: number; max_attempts: number; run_at: string; started_at: string | null; finished_at: string | null; error: string | null; result: Record<string, unknown> | null; created_at: string }
export const useCatalogue = () => useGet<Catalogue>("/automation/catalogue", { staleTime: Infinity });
export const jobName = (c: Catalogue | undefined, kind: string) => c?.jobs.find((j) => j.kind === kind)?.name ?? words(kind);
export const going = (s?: string | null) => s === "queued" || s === "running";
/** A failed job that will be tried again goes back in the queue and keeps its error. */
export const jobState = (j: { status: string; error?: string | null }) => (j.status === "queued" && j.error ? "Waiting to retry" : words(j.status));
export function took(j: Job): string {
  if (!j.started_at || !j.finished_at || j.finished_at < j.started_at) return "–";
  const s = (+new Date(j.finished_at) - +new Date(j.started_at)) / 1000; return s < 1 ? `${Math.max(1, Math.round(s * 1000))} ms` : s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}
export const outcome = (r: Record<string, unknown> | null) => (r ? Object.entries(r).map(([k, v]) => `${words(k)}: ${v !== null && typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(", ") : "");
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <span className="inline-grid place-items-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"><S.Root checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} className="relative h-6 w-10 shrink-0 rounded-full pointer-coarse:before:absolute pointer-coarse:before:-inset-x-0.5 pointer-coarse:before:-inset-y-2.5 border border-line-strong bg-canvas transition-colors data-[state=checked]:border-cyan data-[state=checked]:bg-cyan disabled:opacity-50"><S.Thumb className="block size-4 translate-x-1 rounded-full bg-ink-2 transition-transform data-[state=checked]:translate-x-[19px] data-[state=checked]:bg-on-accent" /></S.Root></span>;
}
