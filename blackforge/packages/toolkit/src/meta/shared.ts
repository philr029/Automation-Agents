import type { CategoryId, Field, ToolMeta } from "../types";
export const LOCAL = "Processed on this device, inside your browser. This tool makes no network requests.";
export const SECRET = "Processed on this device, inside your browser. This tool makes no network requests, and its input is treated as secret so it is not kept in history.";
const MB = 1024 * 1024;
export const area = (o: Partial<Extract<Field, { type: "textarea" }>> = {}): Field => ({ id: "input", label: "Input", type: "textarea", required: true, rows: 8, mono: true, maxLength: 2_000_000, ...o });
export const select = (id: string, label: string, options: [string, string][], def = options[0][0], o: Partial<Field> = {}): Field =>
  ({ id, label, type: "select", options: options.map(([value, l]) => ({ value, label: l })), default: def, ...o }) as Field;
export const toggle = (id: string, label: string, def = false, help?: string): Field => ({ id, label, type: "toggle", default: def, ...(help ? { help } : {}) });
export const file = (o: Partial<Extract<Field, { type: "file" }>> = {}, mb = 10): Field => ({ id: "file", label: "Or choose a file", type: "file", maxBytes: mb * MB, ...o });
type Rest = Omit<ToolMeta, "number" | "slug" | "name" | "category" | "summary" | "keywords" | "privacy" | "live"> & { live?: boolean; privacy?: string };
export const maker = (category: CategoryId) => (number: number, slug: string, name: string, summary: string, keywords: string, r: Rest): ToolMeta => ({
  slug, number, name, category, summary, keywords: keywords.split(" "), live: true, privacy: r.sensitive ? SECRET : LOCAL, ...r,
});
