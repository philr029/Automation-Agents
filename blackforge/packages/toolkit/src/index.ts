import { toolMeta } from "./meta";
import { ToolInputError, type CategoryId, type FieldValue, type Tool, type ToolMeta, type Values } from "./types";
export * from "./types";
export { categories, getToolMeta, toolMeta } from "./meta";

type Runs = Record<string, Tool["run"]>;
const loaders: Record<CategoryId, () => Promise<{ runs: Runs }>> = {
  encoding: () => import("./tools/encoding"),
  developer: () => import("./tools/developer"),
  network: () => import("./tools/network"),
  security: () => import("./tools/security"),
  forensics: () => import("./tools/forensics"),
  additional: () => import("./tools/additional"),
};
/** Fills in defaults and enforces the limits declared on each field, so every tool can rely on its inputs. */
export function prepareValues(meta: ToolMeta, input: Values): Values {
  const out: Values = {};
  for (const f of meta.fields) { const x = input[f.id]; out[f.id] = x === undefined || (x === null && f.type !== "number") ? ("default" in f && f.default !== undefined ? f.default : null) : x; }
  for (const f of meta.fields) {
    const x: FieldValue = out[f.id], name = `"${f.label}"`;
    if (f.showWhen && !f.showWhen.in.includes(out[f.showWhen.field] as string | boolean)) continue;
    const files = f.type === "file" ? (Array.isArray(x) ? x : x instanceof Blob ? [x as File] : []) : [];
    const empty = f.type === "file" ? !files.length : x === null || (typeof x === "string" && !x.trim());
    if (f.required && empty) throw new ToolInputError(f.type === "file" ? `Choose a file for ${name}.` : `Fill in ${name}.`, f.id);
    if (empty) continue;
    if (f.type === "file") { const big = files.find((b) => b.size > f.maxBytes); if (big) throw new ToolInputError(`"${big.name}" is larger than the ${Math.round(f.maxBytes / 1048576)} MiB limit.`, f.id); }
    else if (f.type === "number") { if (typeof x !== "number" || !Number.isFinite(x)) throw new ToolInputError(`${name} must be a number.`, f.id); if ((f.min !== undefined && x < f.min) || (f.max !== undefined && x > f.max)) throw new ToolInputError(`${name} must be ${f.min !== undefined && f.max !== undefined ? `from ${f.min} to ${f.max}` : f.min !== undefined ? `${f.min} or more` : `${f.max} or less`}.`, f.id); if (f.step === 1 && !Number.isInteger(x)) throw new ToolInputError(`${name} must be a whole number.`, f.id); }
    else if (f.type === "select") { if (!f.options.some((o) => o.value === x)) throw new ToolInputError(`Choose one of the listed options for ${name}.`, f.id); }
    else if (f.type !== "toggle" && typeof x === "string" && f.maxLength && x.length > f.maxLength) throw new ToolInputError(`${name} is too long: ${x.length.toLocaleString("en-GB")} characters. The limit is ${f.maxLength.toLocaleString("en-GB")}.`, f.id);
  }
  return out;
}
export async function loadTool(slug: string): Promise<Tool["run"]> {
  const meta = toolMeta.find((t) => t.slug === slug);
  if (!meta) throw new Error(`Unknown tool: ${slug}`);
  const run = (await loaders[meta.category]()).runs[slug];
  if (!run) throw new Error(`No code for tool: ${slug}`);
  return async (values) => run(prepareValues(meta, values));
}
/** Turns a tool's serialisable example into real input values, including File objects. */
export function exampleValues(meta: ToolMeta): Values {
  type F = { name: string; type: string; base64: string };
  const file = (f: F) => new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type, lastModified: Date.UTC(2024, 2, 14, 9, 26, 53) });
  return Object.fromEntries(Object.entries(meta.example).map(([k, x]) => [k, Array.isArray(x) ? x.map(file) : typeof x === "object" ? file(x) : x]));
}
