"use client";
import { Pencil, Search, Trash2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DeleteDialog, RecordDialog, type F } from "@/components/record-form";
import { Markdown } from "@/components/markdown";
import { Button, Dialog, Facts, IconButton, Input, Load, Region, Status, CopyButton } from "@/components/ui";
import { useGet } from "@/lib/api";
import { ago, cx, time, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";

export interface Alert { id: string; import_id: string | null; incident_id: string | null; rule_id: string; title: string; severity: string; confidence: string; confidence_reason: string; summary: string; evidence: { index: number; line: number; ts: string | null; excerpt: string }[]; entities: Record<string, string[]>; mitre: string[]; first_seen: string | null; last_seen: string | null; status: string; triage_note: string | null; triaged_at: string | null; is_demo: boolean; created_at: string }
export interface Incident { id: string; reference: string; title: string; description: string | null; category: string; severity: string; priority: string; status: string; assignee_id: string | null; detected_at: string; resolved_at: string | null; resolution: string | null; review_what_happened: string | null; review_went_well: string | null; review_improve: string | null; review_completed_at: string | null; is_demo: boolean; created_at: string }
export interface Rule { id: string; title: string; description: string; rationale: string; severity: string; mitre: string[]; parameters: Record<string, unknown>; false_positives: string[]; recommended_steps: string[] }
export interface LogImport { id: string; name: string; requested_format: string; format: string | null; status: string; error: string | null; event_count: number; stats: Record<string, any>; warnings: string[]; file_name: string | null; size_bytes: number | null; alerts: number; is_demo: boolean; created_at: string; updated_at: string }
export interface LogEvent { id: number; idx: number; ts: string | null; source: string | null; category: string | null; action: string | null; outcome: string | null; username: string | null; src_ip: string | null; dst_ip: string | null; host: string | null; country: string | null; app: string | null; event_code: string | null; message: string | null; raw: string | null }
export type List<T> = { items: T[]; total: number };

export const SEVERITIES = ["critical", "high", "medium", "low", "info"];
export const INCIDENT_STATUSES = ["new", "investigating", "contained", "resolved", "closed"];
export const CATEGORIES = ["identity", "malware", "phishing", "network", "data", "policy", "availability", "other"];
export const PRIORITIES = ["p1", "p2", "p3", "p4"];
export const ENTITY: Record<string, string> = { users: "Account", source_ips: "Source address", hosts: "Host", countries: "Country", targets: "Target", alert: "Alert" };
/** Everything that shows a count or a list derived from alerts or incidents. */
export const TOUCHES = ["/alerts", "/incidents", "/incident-events", "/entity-map", "/dashboard"];
export const link = "text-cyan underline underline-offset-2";

/** Several URL parameters at once. `useParam` replaces one at a time, so two calls in a row lose the first. */
export function useUrl(): { get: (k: string, d?: string) => string; set: (patch: Record<string, string | null>) => void } {
  const p = useSearchParams(), path = usePathname(), router = useRouter();
  const set = useCallback((patch: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(patch)) if (v) n.set(k, v); else n.delete(k); const s = n.toString(); router.replace(s ? `${path}?${s}` : path, { scroll: false }); }, [path, router]);
  return { get: (k, d = "") => p.get(k) ?? d, set };
}
export function SearchBox({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  const [v, setV] = useState(value), sent = useRef(value), cb = useRef(onChange); cb.current = onChange;
  useEffect(() => { if (value !== sent.current) { sent.current = value; setV(value); } }, [value]);
  useEffect(() => { if (v === sent.current) return; const t = setTimeout(() => { sent.current = v; cb.current(v); }, 280); return () => clearTimeout(t); }, [v]);
  return <span className={cx("relative block", className ?? "w-full sm:w-64")}><Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" /><Input type="search" aria-label={label} placeholder={label} value={v} maxLength={200} onChange={(e) => setV(e.target.value)} className="pl-8" /></span>;
}
export const Filters = ({ children }: { children: ReactNode }) => <div role="group" aria-label="Filters" className="mb-3 flex flex-wrap items-center gap-2" data-chrome>{children}</div>;
export const Capped = ({ shown, total, what }: { shown: number; total: number; what: string }) => total > shown ? <p className="py-3 text-label text-ink-3">Showing the first {shown} of {total} {what}. Narrow the search or filters to see the rest.</p> : null;

export function useMembers() {
  const q = useGet<{ items: { id: string; display_name: string | null; email: string }[] }>("/members", { staleTime: 300_000 });
  const items = q.data?.items ?? [], name = (id?: string | null) => { if (!id) return "Unassigned"; const m = items.find((x) => x.id === id); return m ? m.display_name || m.email : q.data ? "Former member" : "…"; };
  return { options: items.map((m) => ({ value: m.id, label: m.display_name || m.email })), name };
}

/** One write per record, in order, reporting exactly what succeeded. */
export async function each<T>(items: T[], run: (t: T, i: number) => Promise<unknown>): Promise<{ done: T[]; failed: { item: T; message: string }[] }> {
  const done: T[] = [], failed: { item: T; message: string }[] = [];
  for (const [i, item] of items.entries()) { try { await run(item, i); done.push(item); } catch (e) { failed.push({ item, message: (e as Error).message }); } }
  return { done, failed };
}

export function Techniques({ ids }: { ids: string[] }) {
  const ok = ids.filter((t) => /^T\d{4}(\.\d{3})?$/.test(t)); if (!ok.length) return <>–</>;
  return <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">{ok.map((t) => <a key={t} href={`https://attack.mitre.org/techniques/${t.replace(".", "/")}/`} target="_blank" rel="noopener noreferrer" className={cx("data", link)}>{t}</a>)}</span>;
}

/** Full detail for one normalised log event. Everything here comes from the log, so it is shown as text only. */
export function EventDialog({ event: e, onClose, footer }: { event: LogEvent; onClose: () => void; footer?: ReactNode }) {
  const mono = (v: string | null) => (v ? <span className="data">{v}</span> : null);
  return (
    <Dialog open onClose={onClose} title={words(e.action) || "Log event"} description={e.ts ? `${utc(e.ts)} · event ${e.idx + 1} in the file` : `No timestamp recorded · event ${e.idx + 1} in the file`} wide footer={footer}>
      <Facts rows={[["Outcome", <Status key="o" tone={e.outcome === "failure" ? "warn" : e.outcome === "success" ? "good" : "none"}>{words(e.outcome) || "Not recorded"}</Status>], ["Category", words(e.category) || null], ["Account", mono(e.username)], ["Host", mono(e.host)], ["Source address", mono(e.src_ip)], ["Destination address", mono(e.dst_ip)], ["Application", e.app], ["Country, as logged", e.country], ["Event code", mono(e.event_code)], ["Local time", time(e.ts, true)]]} />
      {e.message && <><h3 className="mb-1 mt-5 text-head">Message</h3><p className="whitespace-pre-wrap text-label text-ink-2 [overflow-wrap:anywhere]">{e.message}</p></>}
      <div className="mb-1 mt-5 flex items-center justify-between"><h3 className="text-head">Original record</h3>{e.raw && <CopyButton text={e.raw} />}</div>
      {e.raw ? <pre tabIndex={0} className="data max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-canvas p-3 [overflow-wrap:anywhere]">{e.raw}</pre> : <p className="text-label text-ink-3">The parser did not keep an original record for this event.</p>}
    </Dialog>
  );
}

const NOTE: F[] = [{ name: "body", label: "Note", type: "textarea", required: true, rows: 8, help: "Markdown works here." }];
export function Notes({ type, id }: { type: "alert" | "incident"; id: string }) {
  const path = `/notes?entity_type=${type}&entity_id=${id}`, q = useGet<List<{ id: string; body: string; created_by: string; created_at: string; updated_at: string; is_demo: boolean }>>(path);
  const can = useCan(), del = useCan("records.delete"), who = useMembers(), [edit, setEdit] = useState<any>(null), [gone, setGone] = useState<string | null>(null);
  return (
    <Region title="Notes" actions={can && <Button small onClick={() => setEdit({})}>Add note</Button>}>
      <Load q={q} rows={2}>{(d) => d.items.length ? <ul>{d.items.map((n) => <li key={n.id} className="border-b border-line py-3 first:pt-0 last:border-0"><div className="mb-1 flex min-h-7 items-center gap-2 text-cap text-ink-3"><span className="font-medium text-ink-2">{who.name(n.created_by)}</span><time dateTime={n.created_at} title={utc(n.created_at)}>{ago(n.created_at)}</time>{n.updated_at !== n.created_at && <span>edited</span>}{can && <span className="ml-auto flex"><IconButton small icon={Pencil} label="Edit note" onClick={() => setEdit(n)} />{del && <IconButton small icon={Trash2} label="Delete note" onClick={() => setGone(n.id)} />}</span>}</div><Markdown source={n.body} /></li>)}</ul> : <p className="text-label text-ink-3">No notes yet.</p>}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit note" : "Add note"} path="/notes" fields={NOTE} record={edit?.id ? edit : null} extra={edit?.id ? {} : { entity_type: type, entity_id: id }} refresh={["/notes"]} />
      <DeleteDialog open={!!gone} onClose={() => setGone(null)} path={`/notes/${gone}`} what="note" refresh={["/notes"]} />
    </Region>
  );
}
