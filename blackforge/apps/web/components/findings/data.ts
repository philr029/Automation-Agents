import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { api, useGet } from "@/lib/api";
import { overdue } from "@/lib/format";
import type { F } from "../record-form";
export type Row = Record<string, any>;
export const SEVERITIES = ["critical", "high", "medium", "low", "info"], STATUSES = ["open", "in_progress", "remediated", "accepted", "closed", "false_positive"], OUTSTANDING = ["open", "in_progress"];
export const late = (f: Row) => OUTSTANDING.includes(f.status) && overdue(f.due_on);
export const list = (path: string) => `${path}${path.includes("?") ? "&" : "?"}limit=500`;
export const named = (rows?: Row[]) => (rows ?? []).map((r) => ({ value: r.id as string, label: r.name as string }));

/** Every page of a list, so that client-side filters and exports never work from a part of it. */
export function useEvery(path: string) {
  return useGet<Row[]>(path, { queryKey: [path, "every"], placeholderData: (p) => p, queryFn: async ({ signal }) => {
    const out: Row[] = [], seen = new Set<string>();
    for (;;) { const { items, total } = await api<{ items: Row[]; total: number }>(`${list(path)}&offset=${out.length}`, { signal }); for (const r of items) if (!seen.has(r.id)) { seen.add(r.id); out.push(r); } if (!items.length || items.length < 500 || out.length >= total) return out; }
  } });
}
export const findingFields = (o: { engagements?: Row[]; assets?: Row[]; engagement?: string }): F[] => [
  { name: "title", label: "Title", required: true, placeholder: "What is wrong, in one line" },
  { name: "engagement_id", label: "Engagement", type: "select", options: named(o.engagements), blank: "No engagement", default: o.engagement || undefined, half: true }, ...(o.assets ? [{ name: "asset_id", label: "Asset", type: "select", options: named(o.assets), blank: "No asset", half: true } as F] : []),
  { name: "severity", label: "Severity", type: "select", options: SEVERITIES, default: "medium", half: true }, { name: "category", label: "Category", half: true, placeholder: "Identity, patching, network" },
  { name: "found_on", label: "Found on", type: "date", half: true, required: true }, { name: "due_on", label: "Fix due by", type: "date", half: true },
];
const cell = (v: unknown) => { let s = v == null ? "" : String(v); if (/^[\s]*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
const COLUMNS: [string, string][] = [["title", "Title"], ["severity", "Severity"], ["cvss_score", "CVSS score"], ["cvss_vector", "CVSS vector"], ["status", "Status"], ["engagement_name", "Engagement"], ["asset_name", "Asset"], ["category", "Category"], ["found_on", "Found on"], ["due_on", "Due on"], ["remediated_on", "Remediated on"], ["description", "Description"], ["impact", "Impact"], ["recommendation", "Recommendation"], ["reference_links", "References"], ["id", "ID"]];
/** Values a spreadsheet would run as a formula get a leading apostrophe. The byte order mark makes Excel read UTF-8. */
export const toCsv = (rows: Row[]) => `\uFEFF${[COLUMNS.map(([, l]) => cell(l)), ...rows.map((r) => COLUMNS.map(([k]) => cell(r[k])))].map((r) => r.join(",")).join("\r\n")}\r\n`;
export { useParam as useFilter } from "@/lib/params";
