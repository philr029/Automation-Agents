"use client";
import { useState } from "react";
/** One line, one axis, with a hover readout and the same numbers as a table. */
export function Trend({ points, unit = "%", max = 100, label }: { points: { x: string; y: number; note?: string }[]; unit?: "%" | "£" | ""; max?: number; label: string }) {
  const [on, set] = useState<number | null>(null); if (points.length < 2) return <p className="text-muted">A trend appears after two results.</p>;
  const W = 520, H = 190, l = unit === "£" ? 52 : 40, r = 44, t = 14, b = 28, px = (i: number) => l + (i * (W - l - r)) / (points.length - 1), py = (v: number) => t + (1 - v / max) * (H - t - b), f = (n: number) => (unit === "£" ? `£${Math.round(n).toLocaleString("en-GB")}` : `${n}${unit}`), last = points.length - 1, h = on ?? last, p = points[h]!;
  const every = Math.ceil(points.length / 6);
  return <figure><svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${label}. ${points.map((x) => `${x.x}: ${f(x.y)}`).join(", ")}`} onPointerLeave={() => set(null)} onPointerMove={(e) => { const q = e.currentTarget.getBoundingClientRect(); set(Math.max(0, Math.min(last, Math.round((((e.clientX - q.left) / q.width) * W - l) / ((W - l - r) / last))))); }}>
    {[0, 0.5, 1].map((g) => <g key={g}><line x1={l} x2={W - r} y1={py(max * g)} y2={py(max * g)} stroke="var(--color-line)" /><text x={l - 8} y={py(max * g) + 4} textAnchor="end" fontSize="12" fill="var(--color-muted)">{f(max * g)}</text></g>)}
    {on !== null && <line x1={px(h)} x2={px(h)} y1={t} y2={H - b} stroke="var(--color-line-strong)" />}
    <polyline points={points.map((x, i) => `${px(i)},${py(x.y)}`).join(" ")} fill="none" stroke="light-dark(#2563eb,#6d9dff)" strokeWidth="2" strokeLinejoin="round" />
    <circle cx={px(h)} cy={py(p.y)} r="5" fill="light-dark(#2563eb,#6d9dff)" stroke="var(--color-surface)" strokeWidth="2" /><text x={Math.min(px(h) + 9, W - 38)} y={py(p.y) - 9} fontSize="13" fontWeight="600" fill="var(--color-ink)">{f(p.y)}</text>
    {points.map((x, i) => (i % every === 0 && last - i >= every * 0.7) || i === last ? <text key={i} x={px(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"} fontSize="12" fill="var(--color-muted)">{x.x}</text> : null)}
  </svg><figcaption className="small min-h-5">{p.x}: {f(p.y)}{p.note ? `, ${p.note}` : ""}</figcaption>
    <details className="mt-1"><summary className="link inline-flex min-h-6 items-center text-[0.86rem]">Show as a table</summary><table className="grid-table mt-2"><thead><tr><th scope="col">When</th><th scope="col">{label}</th></tr></thead><tbody>{points.map((x, i) => <tr key={i}><td>{x.x}</td><td>{f(x.y)}{x.note ? `, ${x.note}` : ""}</td></tr>)}</tbody></table></details></figure>;
}
