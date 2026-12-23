export interface Line { op: "same" | "add" | "del"; text: string; a?: number; b?: number }
/** Line diff (Myers). Very different texts fall back to "all removed, all added" so a huge note cannot freeze the page. */
export function diffLines(before: string, after: string, limit = 2000): Line[] {
  const A = before.split("\n"), B = after.split("\n"); let s = 0, e = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a = A.slice(s, A.length - e), b = B.slice(s, B.length - e), ops = middle(a, b, limit);
  let i = 1, j = 1; const number = (op: Line["op"], text: string): Line => (op === "same" ? { op, text, a: i++, b: j++ } : op === "del" ? { op, text, a: i++ } : { op, text, b: j++ });
  return [...A.slice(0, s).map((t) => ["same", t] as const), ...ops, ...A.slice(A.length - e).map((t) => ["same", t] as const)].map(([op, t]) => number(op, t));
}
function middle(a: string[], b: string[], limit: number): (readonly [Line["op"], string])[] {
  const n = a.length, m = b.length, whole = () => [...a.map((t) => ["del", t] as const), ...b.map((t) => ["add", t] as const)];
  if (!n || !m) return whole();
  const max = Math.min(n + m, limit), v = new Map<number, number>([[1, 0]]), trace: Map<number, number>[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1, y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v.set(k, x);
      if (x >= n && y >= m) {
        const out: (readonly [Line["op"], string])[] = []; x = n; y = m;
        for (let q = d; q >= 0; q--) {
          const w = trace[q], c = x - y, prev = c === -q || (c !== q && (w.get(c - 1) ?? -1) < (w.get(c + 1) ?? -1)) ? c + 1 : c - 1, px = q ? (w.get(prev) ?? 0) : 0, py = q ? px - prev : 0;
          while (x > px && y > py && x > 0 && y > 0 && a[x - 1] === b[y - 1]) { out.push(["same", a[--x]]); y--; }
          if (q) { if (x === px) out.push(["add", b[--y]]); else out.push(["del", a[--x]]); }
        }
        return out.reverse();
      }
    }
  }
  return whole();
}
/** Keeps a few lines around each change and folds the rest. */
export function hunks(lines: Line[], around = 3): (Line | { skip: number })[] {
  const keep = new Set<number>(); lines.forEach((l, i) => { if (l.op !== "same") for (let k = i - around; k <= i + around; k++) keep.add(k); });
  const out: (Line | { skip: number })[] = []; let skip = 0;
  lines.forEach((l, i) => { if (keep.has(i)) { if (skip) out.push({ skip }); skip = 0; out.push(l); } else skip++; }); if (skip) out.push({ skip }); return out;
}
