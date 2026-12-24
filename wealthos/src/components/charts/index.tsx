"use client";

/**
 * Chart components. Rules they all follow (see the wealthos-design skill):
 *  - colours come only from the --chart-N tokens, assigned in fixed order;
 *  - one y-axis per chart, recessive grid, 2px lines, bars capped at 24px;
 *  - two or more series always get a legend; text is never drawn in a series colour;
 *  - every chart has a "Show as table" alternative with the same numbers.
 */

import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatGBP, formatGBPCompact, formatPct } from "@/lib/money";
import { cn } from "@/lib/cn";

export type ValueFormat = "gbp" | "pct" | "number";
export interface Series {
  key: string;
  label: string;
  /** 1–8: which categorical colour slot this series owns. */
  slot: number;
  dashed?: boolean;
}

type Datum = Record<string, string | number | null | [number, number]>;

const fmt = (f: ValueFormat, v: number): string => (f === "gbp" ? formatGBP(v) : f === "pct" ? formatPct(v) : v.toLocaleString("en-GB"));
const axisFmt = (f: ValueFormat, v: number): string => (f === "gbp" ? formatGBPCompact(v) : f === "pct" ? formatPct(v, 0) : String(v));
const color = (slot: number) => `var(--chart-${((slot - 1) % 8) + 1})`;
const tick = { fill: "var(--ink-3)", fontSize: 12 };

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: color(s.slot) }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
  series,
  format,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number | [number, number] }[];
  label?: string | number;
  series: Series[];
  format: ValueFormat;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-[13px] shadow-card">
      <div className="mb-1 font-medium text-ink">{label}</div>
      {series.map((s) => {
        const p = payload.find((x) => x.dataKey === s.key);
        if (!p || p.value == null) return null;
        const text = Array.isArray(p.value) ? `${fmt(format, p.value[0])} – ${fmt(format, p.value[1])}` : fmt(format, p.value);
        return (
          <div key={s.key} className="flex items-center justify-between gap-4 text-ink-2">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2 w-2 rounded-[2px]" style={{ background: color(s.slot) }} />
              {s.label}
            </span>
            <span className="tabular font-medium text-ink">{text}</span>
          </div>
        );
      })}
    </div>
  );
}

function Frame({
  label,
  xKey,
  xLabel,
  data,
  series,
  format,
  height,
  children,
}: {
  label: string;
  xKey: string;
  xLabel: string;
  data: Datum[];
  series: Series[];
  format: ValueFormat;
  height: number;
  children: React.ReactElement;
}) {
  const [table, setTable] = React.useState(false);
  const empty = data.length === 0;
  return (
    <figure className="m-0">
      <div className="flex items-start justify-between gap-3">
        <Legend series={series} />
        {!empty ? (
          <button
            type="button"
            onClick={() => setTable((t) => !t)}
            aria-pressed={table}
            className="no-print ml-auto shrink-0 rounded-full px-2 py-0.5 text-xs text-ink-3 hover:bg-surface-2 hover:text-ink"
          >
            {table ? "Show chart" : "Show as table"}
          </button>
        ) : null}
      </div>
      {empty ? (
        <div className="grid place-items-center rounded-xl bg-surface-2 text-sm text-ink-3" style={{ height }}>
          Not enough data to draw this yet.
        </div>
      ) : table ? (
        <div className="overflow-auto rounded-xl border border-line" style={{ maxHeight: height }} tabIndex={0} role="region" aria-label={`${label} as a table`}>
          <table className="w-full border-collapse text-[13px]">
            <thead className="sticky top-0 bg-surface">
              <tr>
                <th scope="col" className="border-b border-line px-3 py-2 text-left font-medium text-ink-3">
                  {xLabel}
                </th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="border-b border-line px-3 py-2 text-right font-medium text-ink-3">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((d, i) => (
                <tr key={i}>
                  <th scope="row" className="border-b border-line px-3 py-1.5 text-left font-normal text-ink-2">
                    {String(d[xKey])}
                  </th>
                  {series.map((s) => {
                    const v = d[s.key];
                    return (
                      <td key={s.key} className="tabular border-b border-line px-3 py-1.5 text-right text-ink">
                        {v == null ? "—" : Array.isArray(v) ? `${fmt(format, v[0])} – ${fmt(format, v[1])}` : fmt(format, Number(v))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div role="img" aria-label={label} style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

interface CommonProps {
  data: Datum[];
  series: Series[];
  xKey: string;
  xLabel: string;
  label: string;
  format?: ValueFormat;
  height?: number;
}

const margin = { top: 8, right: 8, bottom: 0, left: 0 };

const axes = (xKey: string, format: ValueFormat) => (
  <>
    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
    <XAxis dataKey={xKey} tick={tick} tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} minTickGap={28} tickMargin={8} />
    <YAxis tick={tick} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => axisFmt(format, v)} />
  </>
);

/** Lines over time. Use for trends and scenario comparisons. */
export function LinesChart({ data, series, xKey, xLabel, label, format = "gbp", height = 280, area = false }: CommonProps & { area?: boolean }) {
  const Chart = area ? AreaChart : LineChart;
  return (
    <Frame label={label} xKey={xKey} xLabel={xLabel} data={data} series={series} format={format} height={height}>
      <Chart data={data} margin={margin}>
        {axes(xKey, format)}
        <Tooltip content={<ChartTooltip series={series} format={format} />} cursor={{ stroke: "var(--chart-axis)" }} />
        {series.map((s) =>
          area ? (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              stroke={color(s.slot)}
              strokeWidth={2}
              fill={color(s.slot)}
              fillOpacity={0.1}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ) : (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              stroke={color(s.slot)}
              strokeWidth={2}
              strokeDasharray={s.dashed ? "6 4" : undefined}
              strokeLinecap="round"
              dot={false}
              activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
              connectNulls
            />
          ),
        )}
      </Chart>
    </Frame>
  );
}

/** Stacked areas: parts of a whole over time (e.g. contributions and growth). */
export function StackedAreaChart({ data, series, xKey, xLabel, label, format = "gbp", height = 280 }: CommonProps) {
  return (
    <Frame label={label} xKey={xKey} xLabel={xLabel} data={data} series={series} format={format} height={height}>
      <AreaChart data={data} margin={margin}>
        {axes(xKey, format)}
        <Tooltip content={<ChartTooltip series={series} format={format} />} cursor={{ stroke: "var(--chart-axis)" }} />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            stackId="a"
            stroke="var(--surface)"
            strokeWidth={2}
            fill={color(s.slot)}
            fillOpacity={0.85}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </Frame>
  );
}

/** Grouped or single bars by category or month. */
export function BarsChart({ data, series, xKey, xLabel, label, format = "gbp", height = 260, reference }: CommonProps & { reference?: { value: number; label: string } }) {
  return (
    <Frame label={label} xKey={xKey} xLabel={xLabel} data={data} series={series} format={format} height={height}>
      <BarChart data={data} margin={margin} barGap={2} barCategoryGap="28%">
        {axes(xKey, format)}
        <Tooltip content={<ChartTooltip series={series} format={format} />} cursor={{ fill: "var(--surface-2)" }} />
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} fill={color(s.slot)} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        ))}
        {reference ? (
          <ReferenceLine
            y={reference.value}
            stroke="var(--ink-3)"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            label={{ value: `${reference.label} ${fmt(format, reference.value)}`, position: "insideTopRight", fill: "var(--ink-3)", fontSize: 12 }}
          />
        ) : null}
      </BarChart>
    </Frame>
  );
}

/** A percentile band with a median line (Monte Carlo output). */
export function BandChart({
  data,
  xKey,
  xLabel,
  label,
  bandLabel,
  lineLabel,
  height = 280,
}: {
  data: { [k: string]: string | number | [number, number] }[];
  xKey: string;
  xLabel: string;
  label: string;
  bandLabel: string;
  lineLabel: string;
  height?: number;
}) {
  const series: Series[] = [
    { key: "median", label: lineLabel, slot: 1 },
    { key: "band", label: bandLabel, slot: 1 },
  ];
  return (
    <Frame label={label} xKey={xKey} xLabel={xLabel} data={data} series={series} format="gbp" height={height}>
      <ComposedChart data={data} margin={margin}>
        {axes(xKey, "gbp")}
        <Tooltip content={<ChartTooltip series={series} format="gbp" />} cursor={{ stroke: "var(--chart-axis)" }} />
        <Area type="monotone" dataKey="band" stroke="none" fill={color(1)} fillOpacity={0.14} isAnimationActive={false} />
        <Line type="monotone" dataKey="median" stroke={color(1)} strokeWidth={2} dot={false} isAnimationActive={false} />
      </ComposedChart>
    </Frame>
  );
}

/**
 * Donut with a labelled list beside it. The list is the legend and the table
 * view at once: every slice shows its name, value and share in text.
 */
export function Donut({
  slices,
  label,
  centre,
  format = "gbp",
  max = 7,
  className,
}: {
  slices: { label: string; value: number; weight: number }[];
  label: string;
  centre?: { value: string; caption: string };
  format?: ValueFormat;
  /** Slices beyond this are folded into "Other" so colours are never recycled. */
  max?: number;
  className?: string;
}) {
  const shown = slices.slice(0, max);
  const rest = slices.slice(max);
  const rows = rest.length
    ? [...shown, { label: `Other (${rest.length})`, value: rest.reduce((a, s) => a + s.value, 0), weight: rest.reduce((a, s) => a + s.weight, 0) }]
    : shown;
  if (rows.length === 0) {
    return <div className="grid h-40 place-items-center rounded-xl bg-surface-2 text-sm text-ink-3">Nothing to show yet.</div>;
  }
  return (
    <div className={cn("flex flex-col items-center gap-5 sm:flex-row", className)}>
      <div className="relative size-40 shrink-0" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={rows} dataKey="value" nameKey="label" innerRadius="68%" outerRadius="100%" paddingAngle={rows.length > 1 ? 2 : 0} stroke="none" isAnimationActive={false} startAngle={90} endAngle={-270}>
              {rows.map((r, i) => (
                <Cell key={r.label} fill={color(i + 1)} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        {centre ? (
          <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
            <div className="text-lg font-semibold tracking-tight text-ink">{centre.value}</div>
            <div className="text-xs text-ink-3">{centre.caption}</div>
          </div>
        ) : null}
      </div>
      <ul className="w-full min-w-0 space-y-2 text-sm">
        {rows.map((r, i) => (
          <li key={r.label} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2 text-ink-2">
              <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-[3px]" style={{ background: color(i + 1) }} />
              <span className="truncate">{r.label}</span>
            </span>
            <span className="tabular shrink-0 text-ink">
              {fmt(format, r.value)} <span className="text-ink-3">· {formatPct(r.weight, 0)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
