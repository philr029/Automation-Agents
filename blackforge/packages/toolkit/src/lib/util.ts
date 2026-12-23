import { ToolInputError, type Block, type Cell, type Tone, type Values } from "../types";
import { decodeTextBytes, readBytes } from "./bytes";

export const S = (v: Values, id: string): string => {
  const x = v[id];
  return typeof x === "string" ? x : typeof x === "number" ? String(x) : "";
};
export const B = (v: Values, id: string): boolean => v[id] === true;
export const N = (v: Values, id: string): number | null => (typeof v[id] === "number" ? (v[id] as number) : null);
export const FS = (v: Values, id: string): File[] => {
  const x = v[id];
  return Array.isArray(x) ? x : x instanceof Blob ? [x as File] : [];
};

type Opts<K extends Block["kind"]> = Partial<Extract<Block, { kind: K }>>;
export const text = (label: string, value: string, o: Opts<"text"> = {}): Block => ({ kind: "text", label, value, mono: true, ...o });
export const kv = (label: string, rows: [string, Cell, string?][]): Block => ({
  kind: "kv", label, rows: rows.map(([key, value, note]) => (note ? { key, value, note } : { key, value })),
});
export const notice = (tone: Tone, title: string, body?: string): Block => ({ kind: "notice", tone, title, ...(body ? { body } : {}) });
export type Check = { tone: Tone; title: string; detail: string; fix?: string };
export const check = (tone: Tone, title: string, detail: string, fix?: string): Check => ({ tone, title, detail, ...(fix ? { fix } : {}) });
const order: Record<Tone, number> = { critical: 0, warning: 1, info: 2, success: 3 };
export const checks = (label: string, items: Check[]): Block => ({ kind: "checks", label, items: [...items].sort((a, b) => order[a.tone] - order[b.tone]) });

/** A table that says so when rows are left out. */
export function table(label: string, columns: string[], rows: Cell[][], o: Opts<"table"> = {}, cap = 1000): Block[] {
  const out: Block[] = [{ kind: "table", label, columns, rows: rows.length > cap ? rows.slice(0, cap) : rows, ...o }];
  if (rows.length > cap) out.push(notice("info", `Showing the first ${cap.toLocaleString("en-GB")} of ${rows.length.toLocaleString("en-GB")} rows in "${label}"`));
  return out;
}
export const bars = (label: string, counts: Map<string, number>, limit = 15, unit?: string): Block => ({
  kind: "bars", label, ...(unit ? { unit } : {}),
  data: [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([name, value]) => ({ name, value })),
});
export const inc = <K>(m: Map<K, number>, k: K, by = 1) => void m.set(k, (m.get(k) ?? 0) + by);

/** Text from a file if one was chosen, otherwise from the text field. */
export async function textInput(v: Values, id: string, fileId: string): Promise<string> {
  const f = FS(v, fileId)[0];
  const t = f ? decodeTextBytes(await readBytes(f)) : S(v, id);
  if (!t.trim()) throw new ToolInputError(f ? `"${f.name}" contains no text. Choose a file with content.` : "Paste some text or choose a file.", f ? fileId : id);
  return t;
}
export const lines = (s: string) => s.split(/\r\n|\r|\n/);
export const clip = (s: string, n = 300) => (s.length > n ? s.slice(0, n) + "…" : s);
export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ["KiB", "MiB", "GiB", "TiB"];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(2)} ${u[i]}`;
}
export function parseJson(s: string, field = "input"): unknown {
  try { return JSON.parse(s.replace(/^\uFEFF/, "")); }
  catch { throw new ToolInputError("This is not valid JSON. Run it through the JSON formatter to find the line and column of the error.", field); }
}
export const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
export const asArr = (x: unknown): unknown[] => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
export const str = (x: unknown): string => (typeof x === "string" ? x : typeof x === "number" || typeof x === "boolean" ? String(x) : "");
export const cell = (x: unknown): Cell => (x === null || x === undefined ? null : typeof x === "string" || typeof x === "number" || typeof x === "boolean" ? x : JSON.stringify(x));
/** Plain duration from seconds. */
export function duration0(s: number): string {
  if (s < 1) return s < 0.001 ? "under 1 ms" : `${Math.round(s * 1000)} ms`;
  if (s < 60) return `${+s.toFixed(1)} s`;
  const r = Math.round(s), d = Math.floor(r / 86400), h = Math.floor((r % 86400) / 3600), m = Math.floor((r % 3600) / 60);
  return [d && `${d.toLocaleString("en-GB")} d`, h && `${h} h`, m && `${m} min`, !d && r % 60 && `${r % 60} s`].filter(Boolean).join(" ");
}
