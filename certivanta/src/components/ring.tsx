import type { ReactNode } from "react";
import type { SegmentState } from "@/lib/scoring";
import { cx } from "./ui";

export const stateLabel: Record<SegmentState, string> = { met: "In place", partial: "Partly in place", gap: "Not in place", blocker: "Blocker", open: "Not answered" };
const order: SegmentState[] = ["met", "partial", "gap", "open", "blocker"];
const stroke: Record<SegmentState, string> = { met: "var(--color-success)", partial: "var(--color-warn)", gap: "var(--color-line-strong)", blocker: "var(--color-danger)", open: "var(--color-line)" };
/** One segment per requirement. Blockers stand proud of the ring, so a high average cannot hide them. */
export function Ring({ segments, size = 260, children, label, draw }: { segments: { id: string; state: SegmentState }[]; size?: number; children?: ReactNode; label: string; draw?: boolean }) {
  const s = [...segments].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)), n = Math.max(1, s.length), R = 100, step = 360 / n, gap = n > 1 ? Math.min(2.6, step * 0.28) : 0;
  const pt = (a: number, r: number) => { const t = ((a - 90) * Math.PI) / 180; return `${(120 + r * Math.cos(t)).toFixed(2)} ${(120 + r * Math.sin(t)).toFixed(2)}`; };
  return <div className="relative inline-grid place-items-center" style={{ width: size, maxWidth: "100%", aspectRatio: "1" }}>
    <svg viewBox="0 0 240 240" className={cx("h-full w-full", draw && "draw")} role="img" aria-label={label}>
      {s.map((x, i) => { const a = i * step + gap / 2, b = (i + 1) * step - gap / 2 - (n === 1 ? 0.01 : 0), r = x.state === "blocker" ? R + 5 : R; return <path key={x.id} className="seg" style={{ ["--i" as string]: i }} d={`M${pt(a, r)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${pt(b, r)}`} fill="none" stroke={stroke[x.state]} strokeWidth={x.state === "blocker" ? 26 : 16} strokeDasharray={x.state === "partial" ? "2.4 1.4" : undefined} />; })}
    </svg>
    <div className="absolute inset-0 grid place-items-center text-center"><div className="max-w-[68%]">{children}</div></div>
  </div>;
}
export function RingKey({ segments }: { segments: { state: SegmentState }[] }) {
  const c = order.map((s) => [s, segments.filter((x) => x.state === s).length] as const).filter(([, n]) => n);
  return <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.86rem]">{c.map(([s, n]) => <li key={s} className="inline-flex items-center gap-1.5"><span aria-hidden className={cx("inline-block rounded-[2px]", s === "blocker" ? "h-3.5 w-3" : "h-2 w-3")} style={{ background: s === "partial" ? `repeating-linear-gradient(90deg, ${stroke[s]} 0 3px, transparent 3px 5px)` : stroke[s], outline: s === "open" ? "1px solid var(--color-line-strong)" : undefined }} />{stateLabel[s]} <span className="tabular-nums text-muted">{n}</span></li>)}</ul>;
}
