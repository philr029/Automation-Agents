"use client";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { api, useGet, type ApiError } from "@/lib/api";
import { today } from "@/lib/format";
import type { F } from "../record-form";
import { Notice, Status } from "../ui";
export type Row = Record<string, any>;
export type List = { items: Row[]; total: number };
export const list = (path: string) => `${path}${path.includes("?") ? "&" : "?"}limit=500`;

/** Said on every page here. Nothing in the product may suggest more than this. */
export const Limits = () => <Notice tone="none"><p>BLACKFORGE supports good record keeping. It is not a certification of forensic soundness or legal admissibility, and it cannot vouch for anything that happened before an item was registered.</p></Notice>;
export function Integrity({ e }: { e: Row }) {
  if (!e.sha256) return <Status tone="none">No stored file</Status>; if (e.status === "disposed") return <Status tone="none">File disposed of</Status>;
  return e.last_verified_ok === true ? <Status tone="good">Hash matched</Status> : e.last_verified_ok === false ? <Status tone="crit">Hash does not match</Status> : <Status tone="none">Not verified yet</Status>;
}
/** Why an item cannot be disposed of today. The API and the database apply the same rules. */
export function holds(e: Row, k?: Row | null): string[] {
  return [e.legal_hold && "The item is under legal hold.", k?.legal_hold && `${k.reference} is under legal hold.`, e.retention_until > today() && "The retention period has not ended."].filter((x): x is string => !!x);
}
export const caseFields: F[] = [
  { name: "title", label: "Title", required: true }, { name: "description", label: "Description", type: "textarea", help: "What happened, who asked for the work and what it covers" }, { name: "lead_name", label: "Lead", half: true }, { name: "status", label: "Status", type: "select", options: ["open", "on_hold", "closed"], half: true },
  { name: "opened_on", label: "Opened on", type: "date", half: true, required: true }, { name: "retention_until", label: "Keep until", type: "date", half: true, help: "Suggested for new evidence in this case" },
];

export interface Event { id: string; at: string; source: "Case" | "Custody" | "Incident" | "Notes"; title: string; detail?: string | null; href?: string; who?: string | null }
/** Custody, notes, case milestones and events of linked incidents, oldest first. */
export function useTimeline(k: Row, evidence?: Row[]) {
  const ids = (evidence ?? []).map((e) => e.id).join(",");
  return useQuery<Event[], ApiError>({ queryKey: [`/evidence/timeline/${k.id}`, ids, k.updated_at], enabled: !!evidence, queryFn: async ({ signal }) => {
    const get = (p: string) => api<{ items: Row[] }>(p, { signal }).then((r) => r.items), out: Event[] = [];
    out.push({ id: "opened", at: `${k.opened_on}T00:00:00Z`, source: "Case", title: "Case opened", who: k.lead_name });
    if (k.closed_on) out.push({ id: "closed", at: `${k.closed_on}T00:00:00Z`, source: "Case", title: "Case closed" });
    const notes = await get(`/notes?entity_type=case&entity_id=${k.id}&limit=500`); for (const n of notes) out.push({ id: n.id, at: n.created_at, source: "Notes", title: "Case note", detail: n.body, href: `/forensics/${k.id}?tab=notes` });
    // A few at a time: a large case should not use up the request allowance in one burst.
    const all = evidence!; for (let i = 0; i < all.length; i += 6) await Promise.all(all.slice(i, i + 6).map(async (e) => {
      const [custody, own] = await Promise.all([get(`/evidence/${e.id}/custody`), get(`/notes?entity_type=evidence&entity_id=${e.id}&limit=500`)]), href = `/forensics/evidence/${e.id}`;
      for (const c of custody) out.push({ id: `c${c.id}`, at: c.occurred_at, source: "Custody", title: `${e.reference} ${c.action}`, detail: [party(c), c.reason].filter(Boolean).join(". "), who: c.actor ?? "Automatic check", href });
      for (const n of own) out.push({ id: n.id, at: n.created_at, source: "Notes", title: `Note on ${e.reference}`, detail: n.body, href: `${href}?tab=notes` });
    }));
    for (const id of new Set(all.map((e) => e.incident_id).filter(Boolean))) for (const x of await get(`/incident-events?incident_id=${id}&limit=500`)) out.push({ id: x.id, at: x.occurred_at, source: "Incident", title: x.title, detail: x.detail, who: x.source, href: `/soc/incidents/${id}` });
    return out.sort((a, b) => +new Date(a.at) - +new Date(b.at));
  } });
}
export const party = (c: Row) => (c.from_party && c.to_party ? `${c.from_party} to ${c.to_party}` : c.to_party ? `To ${c.to_party}` : c.from_party ? `From ${c.from_party}` : "");
export const useCase = (id?: string | null) => useGet<Row>(id ? `/cases/${id}` : null);
export { useParam as useFilter } from "@/lib/params";
