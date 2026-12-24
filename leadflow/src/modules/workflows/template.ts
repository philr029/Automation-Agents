/** Template rendering and condition evaluation. A tiny interpreter over data: no eval, no Function, no prototype access. */
import type { Condition } from "./types";

const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,60}$/;

/** Resolve "a.b.0.c" against plain data. Refuses anything that is not an own property. */
export function lookup(scope: unknown, path: string): unknown {
  let cur: unknown = scope;
  for (const seg of path.trim().split(".")) {
    if (!SAFE_SEGMENT.test(seg) || cur == null || typeof cur !== "object") return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, seg)) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

const show = (v: unknown) => v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

/** Replace {{path}} placeholders. Unknown paths render as empty text. */
export function render(tpl: unknown, scope: unknown): string {
  return String(tpl ?? "").replace(/\{\{\s*([^{}]{1,200}?)\s*\}\}/g, (_, p: string) => show(lookup(scope, p)));
}

/** A value that is exactly one placeholder keeps its type (number, boolean, object); otherwise it is text. */
export function resolve(value: unknown, scope: unknown): unknown {
  if (typeof value === "string") {
    const whole = value.match(/^\s*\{\{\s*([^{}]{1,200}?)\s*\}\}\s*$/);
    return whole ? lookup(scope, whole[1]) : render(value, scope);
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, scope));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, scope)]));
  return value;
}

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : NaN);
const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);

export function evaluate(cond: Condition, scope: unknown): { result: boolean; detail: string[] } {
  const detail: string[] = [];
  const results = cond.rules.map((r) => {
    const left = resolve(r.left.includes("{{") ? r.left : `{{${r.left}}}`, scope), right = resolve(r.right, scope);
    const ls = show(left).toLowerCase(), rs = show(right).toLowerCase();
    let ok: boolean;
    switch (r.op) {
      case "eq": ok = ls === rs; break;
      case "ne": ok = ls !== rs; break;
      case "gt": ok = num(left) > num(right); break;
      case "gte": ok = num(left) >= num(right); break;
      case "lt": ok = num(left) < num(right); break;
      case "lte": ok = num(left) <= num(right); break;
      case "contains": ok = Array.isArray(left) ? left.map((x) => show(x).toLowerCase()).includes(rs) : ls.includes(rs); break;
      case "not_contains": ok = Array.isArray(left) ? !left.map((x) => show(x).toLowerCase()).includes(rs) : !ls.includes(rs); break;
      case "in": ok = rs.split(",").map((s) => s.trim()).includes(ls); break;
      case "exists": ok = !empty(left); break;
      case "not_exists": ok = empty(left); break;
      case "is_true": ok = left === true || ls === "true"; break;
      case "is_false": ok = left === false || ls === "false" || empty(left); break;
      default: ok = false;
    }
    detail.push(`${r.left} ${r.op}${r.right ? ` ${r.right}` : ""} → ${ok} (value: ${show(left).slice(0, 80) || "empty"})`);
    return ok;
  });
  return { result: cond.match === "any" ? results.some(Boolean) : results.every(Boolean), detail };
}
