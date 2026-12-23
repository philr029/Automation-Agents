import { useGet } from "@/lib/api";
import { day, time, words } from "@/lib/format";
export type Row = Record<string, any>;
export interface Template { key: string; name: string; needs: "engagement" | "incident" | "case" | "snapshot" | null; description: string }
export const FORMATS = [
  { value: "pdf", label: "PDF", help: "Laid out with a cover and contents. Best for sending." }, { value: "docx", label: "Word", help: "Editable. Update the contents list when Word asks." },
  { value: "csv", label: "CSV", help: "Every table, count and description in one long sheet." }, { value: "json", label: "JSON", help: "Every field, for another tool to read." },
];
export const NOUN: Record<string, string> = { engagement: "Engagement", incident: "Incident", case: "Forensic case", snapshot: "Microsoft 365 report" };
export const noun = (n: string) => NOUN[n].replace(/^[EIF]/, (c) => c.toLowerCase());
export const aNoun = (n: string) => `${/^[aeiou]/.test(n) ? "an" : "a"} ${noun(n)}`;
const SOURCE: Record<string, string> = { engagement: "/engagements?limit=500", incident: "/incidents?limit=500", case: "/cases?limit=500", snapshot: "/microsoft/snapshots" };
export const useTemplates = () => useGet<{ items: Template[] }>("/reports/templates", { staleTime: Infinity });
export const useSubjects = (needs?: string | null) => useGet<{ items: Row[] }>(needs ? SOURCE[needs] : null);
export const subjectName = (s: Row): string => s.label ? `${s.label} (${words(s.origin)}, ${day(s.created_at)})` : [s.reference, s.title ?? s.name].filter(Boolean).join(" ") || time(s.created_at);
export const previewPath = (template: string, subject?: string | null) => `/reports/preview?${new URLSearchParams({ template, ...(subject ? { subject_id: subject } : {}) })}`;

export type Block =
  | { type: "text"; body: string } | { type: "facts"; rows: [string, unknown][] } | { type: "bars"; title: string; data: [string, number][]; unit: string }
  | { type: "table"; title: string; columns: string[]; rows: unknown[][]; widths: number[] | null } | { type: "item"; title: string; severity: string | null; facts: [string, unknown][]; sections: [string, string][] };
export interface Report { title: string; kind: string; organisation: string; author: string; generated_at: string; subtitle: string; summary: string; sections: { title: string; blocks: Block[] }[]; notice: string; contains_demo: boolean }
/** The same wording the generated files use for blanks, dates and yes or no. */
export function label(v: unknown, blank = "Not recorded"): string {
  if (v === null || v === undefined || v === "") return blank; if (typeof v === "boolean") return v ? "Yes" : "No"; const s = String(v);
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return day(s);
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(s)) return `${new Date(s).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).replace(",", "")} UTC`;
  return s;
}
