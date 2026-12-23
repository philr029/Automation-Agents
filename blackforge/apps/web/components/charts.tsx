"use client";
import { useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cx, num, words } from "@/lib/format";

export interface Series { key: string; label: string; color: string }
export const SEVERITY: Series[] = [
  { key: "critical", label: "Critical", color: "var(--bf-chart-5)" }, { key: "high", label: "High", color: "var(--bf-chart-4)" },
  { key: "medium", label: "Medium", color: "var(--bf-chart-2)" }, { key: "low", label: "Low or informational", color: "var(--bf-chart-1)" },
];
const still = () => typeof window !== "undefined" && (matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off");
const axis = { stroke: "var(--bf-line)", tick: { fill: "var(--bf-text-3)", fontSize: 12 }, tickLine: false } as const;

function Tooltipped({ active, payload, label, series, format, unit }: any) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-md border border-line-strong bg-raised px-3 py-2 text-label"><p className="mb-1 text-ink-3">{format ? format(label) : label}</p>{[...payload].reverse().map((p: any) => { const s = series.find((x: Series) => x.key === p.dataKey); return <p key={p.dataKey} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-3" style={{ background: s?.color }} /><span className="font-semibold tabular-nums">{p.value == null ? "No data" : `${num(p.value)}${unit}`}</span><span className="text-ink-2">{s?.label}</span></p>; })}</div>;
}
/** Time chart with a legend, a shared tooltip and a table for people who prefer numbers. */
export function TimeChart({ data, x, series, format, height = 220, kind = "bar", title, unit = "" }: { data: Record<string, any>[]; x: string; series: Series[]; format?: (v: any) => string; height?: number; kind?: "bar" | "line" | "area"; title: string; unit?: string }) {
  const [table, set] = useState(false); const anim = !still(); const rows = data.map((d) => ({ ...d, ...Object.fromEntries(series.map((s) => [s.key, d[s.key] == null ? null : Number(d[s.key])])) }));
  const common = { data: rows, margin: { top: 8, right: 4, left: 0, bottom: 0 }, accessibilityLayer: true } as const;
  const inner = <><CartesianGrid vertical={false} stroke="var(--bf-line)" /><XAxis dataKey={x} {...axis} tickFormatter={format} minTickGap={36} /><YAxis {...axis} axisLine={false} allowDecimals={false} width="auto" /><Tooltip content={<Tooltipped series={series} format={format} unit={unit} />} cursor={kind === "bar" ? { fill: "var(--bf-hover)", opacity: 0.6 } : { stroke: "var(--bf-line-strong)" }} /></>;
  return (
    <figure aria-label={title}>
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2">{series.length > 1 ? <Legend series={series} line={kind !== "bar"} /> : <span />}<button type="button" onClick={() => set(!table)} data-chrome className="min-h-6 text-cap text-ink-3 underline underline-offset-2 hover:text-ink">{table ? "Show chart" : "Show table"}</button></figcaption>
      {table ? <Numbers rows={rows} x={x} series={series} format={format} /> : (
        <div style={{ height }}><ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 480, height }}>
          {kind === "bar" ? <BarChart {...common} barCategoryGap="28%">{inner}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} stroke="var(--bf-canvas)" strokeWidth={1} maxBarSize={26} radius={i === series.length - 1 ? [3, 3, 0, 0] : 0} isAnimationActive={anim} animationDuration={500} />)}</BarChart>
            : kind === "line" ? <LineChart {...common}>{inner}{series.map((s) => <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--bf-canvas)", strokeWidth: 2 }} isAnimationActive={anim} animationDuration={600} />)}</LineChart>
              : <AreaChart {...common}>{inner}{series.map((s) => <Area key={s.key} dataKey={s.key} stackId="a" stroke={s.color} strokeWidth={2} fill={s.color} fillOpacity={0.16} isAnimationActive={anim} animationDuration={600} />)}</AreaChart>}
        </ResponsiveContainer></div>)}
    </figure>
  );
}
function Legend({ series, line }: { series: Series[]; line?: boolean }) { return <ul className="flex flex-wrap gap-x-4 gap-y-1">{series.map((s) => <li key={s.key} className="flex items-center gap-1.5 text-cap text-ink-2"><span aria-hidden className={line ? "h-0.5 w-3.5" : "size-2.5 rounded-[2px]"} style={{ background: s.color }} />{s.label}</li>)}</ul>; }
function Numbers({ rows, x, series, format }: { rows: Record<string, any>[]; x: string; series: Series[]; format?: (v: any) => string }) {
  return <div className="max-h-64 overflow-auto" tabIndex={0} role="region" aria-label="Chart data"><table className="w-full text-left text-label"><thead><tr><th className="py-1 pr-4 font-medium text-ink-3">Period</th>{series.map((s) => <th key={s.key} className="py-1 pr-4 text-right font-medium text-ink-3">{s.label}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line"><td className="whitespace-nowrap py-1 pr-4">{format ? format(r[x]) : r[x]}</td>{series.map((s) => <td key={s.key} className="py-1 pr-4 text-right tabular-nums">{r[s.key] == null ? "–" : num(r[s.key])}</td>)}</tr>)}</tbody></table></div>;
}
/** Horizontal bars with direct labels: one hue, because length already carries the value. */
export function Bars({ data, colorOf, onPick, unit = "", max: cap, format = num }: { data: { name: string; value: number; label?: ReactNode; href?: string }[]; colorOf?: (name: string) => string; onPick?: (name: string) => void; unit?: string; max?: number; format?: (n: number) => string }) {
  const max = cap ?? Math.max(1, ...data.map((d) => d.value));
  return <ul className="space-y-2.5">{data.map((d) => { const body = <><span className="flex justify-between gap-4 text-label"><span className="min-w-0 truncate text-ink-2">{d.label ?? words(d.name)}</span><span className="shrink-0 tabular-nums">{format(d.value)}{unit}</span></span><span className="mt-1 block h-2 overflow-hidden rounded-[3px] bg-raised"><span className="block h-full rounded-[3px] transition-[width] duration-500" style={{ width: `${(d.value / max) * 100}%`, background: colorOf?.(d.name) ?? "var(--bf-chart-1)" }} /></span></>; return <li key={d.name}>{onPick ? <button type="button" onClick={() => onPick(d.name)} className="block w-full rounded-sm text-left hover:bg-hover/50">{body}</button> : body}</li>; })}</ul>;
}
export function Segments({ data, label }: { data: { name: string; value: number; color: string }[]; label: string }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  return <div><div className="flex h-3 gap-0.5 overflow-hidden rounded-[3px] bg-raised" role="img" aria-label={`${label}: ${data.map((d) => `${words(d.name)} ${d.value}`).join(", ")}`}>{data.filter((d) => d.value).map((d) => <span key={d.name} title={`${words(d.name)}: ${d.value}`} style={{ flexGrow: d.value, background: d.color }} />)}</div><ul className="mt-3 space-y-1.5">{data.map((d) => <li key={d.name} className="flex items-center gap-2 text-label"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: d.color }} /><span className="text-ink-2">{words(d.name)}</span><span className="ml-auto tabular-nums">{d.value}</span><span className="w-10 text-right text-ink-3 tabular-nums">{total ? Math.round((d.value / total) * 100) : 0}%</span></li>)}</ul></div>;
}
/** Twelve weeks of study. Sequential: one hue from quiet to full. */
export function Heatmap({ days, label }: { days: { day: string; minutes: number; xp: number }[]; label: string }) {
  const lvl = (d: { minutes: number; xp: number }) => { const n = d.minutes + d.xp / 4; return n === 0 ? 0 : n < 15 ? 1 : n < 40 ? 2 : n < 90 ? 3 : 4; };
  return <div role="img" aria-label={label} className="grid w-fit grid-flow-col grid-rows-7 gap-1">{days.map((d) => <span key={d.day} title={`${new Date(d.day).toLocaleDateString("en-GB")}: ${d.minutes} minutes, ${d.xp} XP`} className={cx("size-3.5 rounded-[3px]", lvl(d) === 0 && "bg-raised")} style={lvl(d) ? { background: `color-mix(in srgb, var(--bf-chart-1) ${[0, 30, 55, 78, 100][lvl(d)]}%, var(--bf-raised))` } : undefined} />)}</div>;
}
