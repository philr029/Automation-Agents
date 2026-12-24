"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cx } from "./ui";
type Row = { day: string } & Record<string, any>;
const short = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const Tip = ({ active, payload, label, unit }: any) => (active && payload?.length ? <div className="card px-3 py-2 text-sm shadow-xl"><p className="mb-1 font-medium">{short(label)}</p>{payload.map((p: any) => <p key={p.dataKey} className="num flex items-center gap-2 text-muted"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />{p.name}: <strong className="text-ink">{p.value}{unit}</strong></p>)}</div> : null);
function Frame({ rows, series, unit = "", children, label }: { rows: Row[]; series: { key: string; name: string; color: string }[]; unit?: string; label: string; children: React.ReactElement }) {
  const [table, setTable] = useState(false), [ready, setReady] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(t); }, []);
  return <div><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">{series.map((s) => <li key={s.key} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />{s.name}</li>)}</ul><button type="button" className="link min-h-6 text-sm" onClick={() => setTable(!table)}>{table ? "Show chart" : "Show as table"}</button></div>
    {table ? <div className="max-h-64 overflow-auto" tabIndex={0} role="region" aria-label={`${label}, table`}><table className="tbl"><thead><tr><th scope="col">Date</th>{series.map((s) => <th scope="col" key={s.key}>{s.name}</th>)}</tr></thead><tbody>{[...rows].reverse().map((r) => <tr key={r.day}><td>{short(r.day)}</td>{series.map((s) => <td className="num" key={s.key}>{r[s.key]}{unit}</td>)}</tr>)}</tbody></table></div>
      : <div className="h-64" role="img" aria-label={`${label}. Use Show as table for the figures.`}>{ready && <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>}</div>}</div>;
}
const axis = { stroke: "var(--line)", tick: { fill: "var(--muted)", fontSize: 12 }, tickLine: false } as const;
export function FindingsTrend({ rows }: { rows: Row[] }) {
  const series = [{ key: "critical", name: "Critical", color: "var(--c-critical)" }, { key: "high", name: "High", color: "var(--c-high)" }, { key: "medium", name: "Medium", color: "var(--c-medium)" }];
  return <Frame rows={rows} series={series} label="Open confirmed findings by severity over time"><AreaChart data={rows} margin={{ left: -14, right: 8, top: 6 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="day" tickFormatter={short} minTickGap={40} {...axis} /><YAxis allowDecimals={false} {...axis} axisLine={false} /><Tooltip content={<Tip />} cursor={{ stroke: "var(--edge)" }} />{[...series].reverse().map((s) => <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stackId="a" stroke="var(--panel)" strokeWidth={2} fill={s.color} fillOpacity={0.9} animationDuration={500} />)}</AreaChart></Frame>;
}
export function ComplianceTrend({ rows }: { rows: Row[] }) {
  const series = [{ key: "percent", name: "Devices passing every check", color: "var(--c-accent)" }];
  return <Frame rows={rows} series={series} unit="%" label="Device compliance over time"><LineChart data={rows} margin={{ left: -14, right: 8, top: 6 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="day" tickFormatter={short} minTickGap={40} {...axis} /><YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} {...axis} axisLine={false} /><Tooltip content={<Tip unit="%" />} cursor={{ stroke: "var(--edge)" }} /><Line type="monotone" dataKey="percent" name="Passing" stroke="var(--c-accent)" strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: "var(--panel)", strokeWidth: 2 }} animationDuration={500} /></LineChart></Frame>;
}
/** Horizontal bars where each row opens the records behind it. */
export function Bars({ rows, unit }: { rows: { label: string; value: number; href: string; color?: string; note?: string }[]; unit: [string, string] }) {
  const router = useRouter(), max = Math.max(1, ...rows.map((r) => r.value));
  return <ul className="grid gap-1">{rows.map((r) => <li key={r.label}><a href={r.href} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); router.push(r.href); } }} className="grid gap-1.5 rounded-lg px-2 py-1.5 hover:bg-raised"><span className="flex items-baseline justify-between gap-3 text-sm"><span className="truncate font-medium">{r.label}</span><span className="num shrink-0 text-muted">{r.note ?? `${r.value} ${r.value === 1 ? unit[0] : unit[1]}`}</span></span><span className="h-2 overflow-hidden rounded bg-raised"><span className={cx("bar-in block h-full rounded")} style={{ width: `${Math.max(r.value ? 2 : 0, (r.value / max) * 100)}%`, background: r.color ?? "var(--c-accent)" }} /></span></a></li>)}</ul>;
}
