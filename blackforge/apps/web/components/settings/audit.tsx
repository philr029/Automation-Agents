"use client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { num, time, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { Button, Dialog, Empty, Facts, Load, Notice, Select, Table } from "../ui";

interface Event { id: number; actor: string; action: string; entity_type: string | null; entity_id: string | null; detail: Record<string, unknown>; created_at: string }
const GROUPS: [string, string][] = [["ai.", "Forge AI settings"], ["alerts.", "Alerts"], ["cases.", "Cases"], ["data.", "Data exports"], ["demo.", "Demonstration data"], ["engagements.", "Engagements"], ["evidence", "Evidence"], ["feed.", "Intelligence sources"], ["file.", "Files"], ["findings.", "Findings"], ["incidents.", "Incidents"], ["invitation.", "Invitations"], ["job.", "Jobs"], ["kb", "Knowledge base"], ["member.", "Members and roles"], ["microsoft.", "Microsoft imports"], ["organisation.", "Workspace"], ["report.", "Reports"], ["schedule.", "Schedules"], ["session.", "Sessions"], ["tasks.", "Tasks"], ["workflow.", "Workflows"]];
const tidy = (s: string) => words(s.replace(/\./g, " ").replace(/kb[_ ]articles/, "articles").replace("msft_snapshots", "microsoft snapshot")).replace(/^Ai\b/, "AI");
export const actionName = tidy;
export function Audit() {
  const allowed = useCan("audit.read"), [action, setAction] = useParam("action"), [open, setOpen] = useState<Event | null>(null), [person, setPerson] = useState("");
  const q = useInfiniteQuery<{ items: Event[] }, ApiError>({ queryKey: ["/audit", action], initialPageParam: 0, enabled: allowed, queryFn: ({ pageParam, signal }) => { const p = new URLSearchParams(); if (action) p.set("action", action); if (pageParam) p.set("before", String(pageParam)); return api(`/audit?${p}`, { signal }); }, getNextPageParam: (l) => (l.items.length === 100 ? l.items.at(-1)!.id : undefined) });
  if (!allowed) return <Empty title="Your role can’t read the audit log">Ask an owner or administrator if you need something from it.</Empty>;
  const events = q.data?.pages.flatMap((p) => p.items) ?? [], people = [...new Set(events.map((e) => e.actor))].sort(), rows = events.filter((e) => !person || e.actor === person);
  return (
    <>
      <Verify />
      <div className="mb-2 mt-5 flex flex-wrap items-center gap-2"><Select aria-label="Type of event" blank="Every type of event" className="w-56" value={action} onChange={(e) => { setAction(e.target.value || null); setPerson(""); }} options={GROUPS.map(([value, label]) => ({ value, label }))} /><Select aria-label="Person" blank="Everyone" className="w-48" value={person} onChange={(e) => setPerson(e.target.value)} options={people.map((p) => ({ value: p, label: p }))} />{person && q.hasNextPage && <p className="text-cap text-ink-3">Searching the {num(events.length)} events loaded so far.</p>}</div>
      <Load q={{ data: q.data, error: q.error, refetch: q.refetch }}>{() => <><Table label="Audit log" rows={rows} onRow={setOpen} cols={[
        { key: "action", label: "Event", render: (e) => <>{actionName(e.action)}<span className="block text-cap font-normal text-ink-3 sm:hidden">{time(e.created_at)}</span></> }, { key: "actor", label: "Who" }, { key: "entity_type", label: "Record", hide: "md", render: (e) => e.entity_type ? <span className="text-label text-ink-2">{tidy(e.entity_type)}{e.entity_id && <span className="data ml-2 text-ink-3">{e.entity_id.slice(0, 8)}</span>}</span> : "–" },
        { key: "created_at", label: "When", hide: "sm", className: "whitespace-nowrap", render: (e) => <span title={utc(e.created_at)}>{time(e.created_at, true)}</span> }, { key: "id", label: "Number", num: true, hide: "md" },
      ]} empty={<Empty title="No events match">Choose another type of event{person ? " or person" : ""}.</Empty>} />{q.hasNextPage && <div className="py-4"><Button busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Load older events</Button></div>}</>}</Load>
      {open && <Dialog open onClose={() => setOpen(null)} title={actionName(open.action)}><Facts className="" rows={[["Who", open.actor], ["When", time(open.created_at, true)], ["UTC", <span key="u" className="data">{utc(open.created_at)}</span>], ["Event name", <span key="a" className="data">{open.action}</span>], ["Record", open.entity_type ? tidy(open.entity_type) : "–"], ["Record ID", open.entity_id ? <span key="e" className="data">{open.entity_id}</span> : "–"], ["Number", String(open.id)]]} />{Object.keys(open.detail).length > 0 && <><h3 className="mb-1.5 mt-5 text-label font-medium">Detail</h3><pre tabIndex={0} aria-label="Event detail" className="data overflow-x-auto whitespace-pre-wrap rounded-md border border-line bg-canvas p-3 [overflow-wrap:anywhere]">{JSON.stringify(open.detail, null, 2)}</pre></>}</Dialog>}
    </>
  );
}
function Verify() {
  const [r, set] = useState<{ intact: boolean; first_bad_id: number | null; events: number; at: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function go() { setBusy(true); setError(""); set(null); try { const v = await api<{ intact: boolean; first_bad_id: number | null; events: number }>("/audit/verify"); set({ ...v, at: new Date().toISOString() }); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
  return <div><div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-[68ch] text-ink-2">Every event includes a hash of the one before it. Verifying recalculates the whole chain, which shows if an entry was changed or removed from the middle.</p><Button kind="primary" icon={ShieldCheck} busy={busy} onClick={() => void go()}>Verify audit log</Button></div><div role="status">{error && <Notice tone="crit" title="The log was not verified">{error}</Notice>}{r && <Notice tone={r.intact ? "good" : "crit"} title={r.intact ? "The chain is intact" : `The chain breaks at event ${r.first_bad_id}`}>{r.intact ? `${num(r.events)} events checked at ${time(r.at, true)}. This cannot show whether the most recent events were removed.` : "That event does not follow from the one before it. An entry may have been changed or removed, or two events may have been recorded at the same instant and stored out of order. Compare the times around that number, and check who had access to the database."}</Notice>}</div></div>;
}
