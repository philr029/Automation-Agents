"use client";
import { ExternalLink } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { ago, cx } from "@/lib/format";
import { CopyButton, Input, Select, Status, useToast } from "../ui";

export interface Feed { source: string; name: string; url: string; attribution: string; last_attempt_at: string | null; last_success_at: string | null; last_error: string | null; item_count: number; origin: string | null; enabled: boolean }
export interface Advisory { id: string; source: string; external_id: string; title: string; severity: string | null; cvss_score: number | string | null; vendor: string | null; products: string[]; published_at: string | null; known_exploited: boolean; due_on: string | null; url: string | null; saved_id: string | null; saved_status: string | null }

export const SOURCES: Record<string, string> = { cisa_kev: "CISA KEV", nvd: "NVD", msrc: "Microsoft MSRC", ncsc: "UK NCSC", attack: "MITRE ATT&CK" };
export const sourceName = (s: string) => SOURCES[s] ?? s;
export const REVIEW = [
  { value: "to_review", label: "To review" }, { value: "reviewing", label: "Reviewing" }, { value: "actioned", label: "Actioned" }, { value: "not_applicable", label: "Not applicable" },
];
export const SeverityMark = ({ value }: { value: string | null }) => (value ? <Status value={value} /> : <span className="whitespace-nowrap text-label text-ink-3">Not scored</span>);
export const useFeeds = () => useGet<{ items: Feed[] }>("/intel/feeds");
export const saveRefresh = ["/intel/advisories", "/saved-advisories"];
export function useSaveAdvisory() { const toast = useToast(); return useSend<any, { advisory_id: string }>("POST", "/saved-advisories", { refresh: saveRefresh, onSuccess: () => toast("Advisory saved for review") }); }

/** Several URL parameters changed together, so a new filter always returns to the first page. */
export function useFilters() {
  const p = useSearchParams(), path = usePathname(), router = useRouter();
  const set = useCallback((change: Record<string, string | null>) => {
    const n = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(change)) if (v) n.set(k, v); else n.delete(k);
    const s = n.toString(); router.replace(s ? `${path}?${s}` : path, { scroll: false });
  }, [path, router]);
  return [p, set] as const;
}
/** Typing stays local; the value is passed on after a short pause. */
export function SearchBox({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  const [text, setText] = useState(value), sent = useRef(value), send = useRef(onChange); send.current = onChange;
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => { if (text === sent.current) return; const t = setTimeout(() => { sent.current = text; send.current(text); }, 300); return () => clearTimeout(t); }, [text]);
  return <Input type="search" aria-label={label} placeholder={label} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} className={className} />;
}
/** An address from outside. It is shown in full, and nothing contacts it until someone chooses Open. */
export function ExternalAddress({ url, className }: { url: string; className?: string }) {
  let host = ""; try { const u = new URL(url); if (u.protocol === "https:" && !u.username) host = u.hostname; } catch { /* shown as text only */ }
  return <div className={cx("flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 last:border-0", className)}><span className="data min-w-0 flex-1 basis-60 text-ink-2 [overflow-wrap:anywhere]">{url}</span><span className="flex shrink-0 items-center gap-1"><CopyButton text={url} />{host ? <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${host} in a new tab`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-label font-medium text-cyan hover:bg-hover pointer-coarse:min-h-11"><ExternalLink size={15} aria-hidden />Open</a> : <span className="px-2.5 text-cap text-ink-3">Not an https address</span>}</span></div>;
}
export function ReviewSelect({ id, value, title }: { id: string; value: string; title: string }) {
  const toast = useToast(), m = useSend<any, { status: string }>("PATCH", `/saved-advisories/${id}`, { refresh: saveRefresh, onSuccess: () => toast("Review status updated") });
  return <span className="relative z-10 block w-40"><Select aria-label={`Review status of ${title}`} value={m.isPending ? m.variables.status : value} disabled={m.isPending} options={REVIEW} onChange={(e) => m.mutate({ status: e.target.value }, { onError: (x) => toast(x.message, "crit") })} /></span>;
}
/** The honest state of a feed: never described as current unless a download has succeeded. */
export function feedState(f: Feed, busy = false): { tone: "good" | "warn" | "crit" | "none" | "cyan"; text: string } {
  if (busy) return { tone: "cyan", text: "Updating" };
  if (f.last_error) return { tone: f.last_success_at ? "warn" : "crit", text: f.last_success_at ? "Last update failed" : "Never updated, last try failed" };
  if (!f.last_success_at) return { tone: "none", text: f.enabled ? "Waiting for first update" : "Off, never updated" };
  if (!f.enabled) return { tone: "none", text: "Off, showing older data" };
  return Date.now() - +new Date(f.last_success_at) > 3 * 86400_000 ? { tone: "warn", text: `Out of date, updated ${ago(f.last_success_at)}` } : { tone: "good", text: `Updated ${ago(f.last_success_at)}` };
}
