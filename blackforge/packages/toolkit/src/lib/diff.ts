import { diffArrays } from "diff";
import { ToolInputError, type Block } from "../types";
import { notice } from "./util";
type Row = Extract<Block, { kind: "diff" }>["rows"][number];
export function diffRows(a: string[], b: string[], key: (s: string) => string = (s) => s): Row[] {
  const parts = diffArrays(a, b, { comparator: (x, y) => key(x) === key(y), timeout: 8000 });
  if (!parts) throw new ToolInputError("These texts are too different and too long to compare. Try smaller sections.");
  const rows: Row[] = []; let l = 0, r = 0;
  for (const p of parts) for (const t of p.value) rows.push(p.added ? { op: "add", right: ++r, text: t } : p.removed ? { op: "remove", left: ++l, text: t } : { op: "same", left: ++l, right: ++r, text: t });
  return rows;
}
export function diffBlocks(label: string, rows: Row[], contextOnly = false, cap = 5000): Block[] {
  let shown = rows;
  if (contextOnly) {
    const keep = new Set<number>();
    rows.forEach((r, i) => { if (r.op !== "same") for (let k = i - 3; k <= i + 3; k++) keep.add(k); });
    shown = rows.filter((_, i) => keep.has(i));
  }
  return [{ kind: "diff", label, rows: shown.slice(0, cap) }, ...(shown.length > cap ? [notice("info", `The comparison shows the first ${cap.toLocaleString("en-GB")} of ${shown.length.toLocaleString("en-GB")} lines`, "The totals cover everything.")] : [])];
}
export const tally = (rows: Row[]) => ({ add: rows.filter((r) => r.op === "add").length, remove: rows.filter((r) => r.op === "remove").length, same: rows.filter((r) => r.op === "same").length });
