"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Trash2, X } from "lucide-react";
import { deleteEntity, saveEntity } from "@/app/actions";
import { BandChart, LinesChart, StackedAreaChart } from "@/components/charts";
import { Badge, Button, Card, CardBody, CardHeader, Input, Label, Note, Select, Stat, TableWrap, Td, Th } from "@/components/ui";
import { financialIndependence, milestones, projectGrowth, scenarios, type ProjectionInput } from "@/lib/finance/compound";
import { monteCarlo } from "@/lib/finance/montecarlo";
import { formatGBP as fullGBP, formatGBPCompact, formatPct } from "@/lib/money";

/** Seven-figure sums are shortened so they fit a stat tile. */
const formatGBP = (n: number) => (Math.abs(n) >= 1e6 ? formatGBPCompact(n) : fullGBP(n));

export interface SimParams {
  startBalance: number;
  contribution: number;
  contributionFrequency: "weekly" | "monthly";
  annualReturnPct: number;
  inflationPct: number;
  feePct: number;
  annualContributionIncreasePct: number;
  currentAge: number;
  retirementAge: number;
  years: number;
  oneOffs: { year: number; amount: number }[];
  annualSpending: number;
  withdrawalRatePct: number;
  volatilityPct: number;
}

export interface SavedScenario {
  id: string;
  name: string;
  params: SimParams;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

const toInput = (p: SimParams): ProjectionInput => ({
  startBalance: clamp(p.startBalance, 0, 1e9),
  contribution: clamp(p.contribution, 0, 1e7),
  contributionFrequency: p.contributionFrequency,
  annualReturnPct: clamp(p.annualReturnPct, -20, 30),
  inflationPct: clamp(p.inflationPct, -5, 20),
  feePct: clamp(p.feePct, 0, 10),
  annualContributionIncreasePct: clamp(p.annualContributionIncreasePct, 0, 50),
  years: Math.round(clamp(p.years, 1, 70)),
  currentAge: Math.round(clamp(p.currentAge, 0, 100)),
  retirementAge: Math.round(clamp(p.retirementAge, 40, 90)),
  oneOffDeposits: p.oneOffs.filter((o) => o.amount > 0).map((o) => ({ month: Math.round(clamp(o.year, 0, 70) * 12), amount: o.amount })),
});

function Field({ label, suffix, value, onChange, step = "any", help }: { label: string; suffix?: string; value: number; onChange: (n: number) => void; step?: string; help?: string }) {
  const id = React.useId();
  return (
    <div>
      <Label htmlFor={id}>
        {label}
        {suffix ? <span className="font-normal text-ink-3"> ({suffix})</span> : null}
      </Label>
      <Input id={id} type="number" inputMode="decimal" step={step} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} aria-describedby={help ? `${id}-h` : undefined} />
      {help ? (
        <p id={`${id}-h`} className="mt-1 text-xs text-ink-3">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export function Simulator({ defaults, saved }: { defaults: SimParams; saved: SavedScenario[] }) {
  const router = useRouter();
  const [p, setP] = React.useState<SimParams>(defaults);
  const [showMc, setShowMc] = React.useState(false);
  const [compare, setCompare] = React.useState<string[]>([]);
  const [name, setName] = React.useState("");
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = React.useTransition();
  const set = <K extends keyof SimParams>(k: K, v: SimParams[K]) => setP((s) => ({ ...s, [k]: v }));

  const input = React.useMemo(() => toInput(p), [p]);
  const sc = React.useMemo(() => scenarios(input), [input]);
  const base = sc.moderate;
  const ms = milestones(base, input.currentAge!, input.retirementAge!);
  const fi = financialIndependence(base, clamp(p.annualSpending, 0, 1e7), clamp(p.withdrawalRatePct, 0.1, 20));
  const mc = React.useMemo(
    () => (showMc ? monteCarlo(input, { runs: 1000, volatilityPct: clamp(p.volatilityPct, 0, 60), seed: 20261216, targetToday: Number.isFinite(fi.targetToday) ? fi.targetToday : undefined }) : null),
    [showMc, input, p.volatilityPct, fi.targetToday],
  );
  const compared = saved.filter((s) => compare.includes(s.id)).slice(0, 3);
  const comparedResults = React.useMemo(() => compared.map((s) => ({ s, r: projectGrowth(toInput(s.params)) })), [compared]);
  const x = (y: { year: number; age: number | null }) => y.age ?? y.year;

  const save = () => {
    if (!name.trim()) return setMsg({ ok: false, text: "Give the scenario a name." });
    start(async () => {
      const res = await saveEntity("scenarios", null, { name: name.trim(), params: p });
      setMsg(res.ok ? { ok: true, text: "Scenario saved." } : { ok: false, text: res.error ?? "Could not save." });
      if (res.ok) {
        setName("");
        router.refresh();
      }
    });
  };
  const remove = (id: string) =>
    start(async () => {
      await deleteEntity("scenarios", id);
      setCompare((c) => c.filter((x) => x !== id));
      router.refresh();
    });

  const maxYears = Math.max(input.years, ...comparedResults.map((c) => c.r.years.length - 1));
  const compareData = Array.from({ length: maxYears + 1 }, (_, i) => {
    const row: Record<string, number | null> = { year: i, current: base.years[i]?.realBalance ?? null };
    comparedResults.forEach((c, j) => (row[`s${j}`] = c.r.years[i]?.realBalance ?? null));
    return row;
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
      <div className="space-y-4">
        <Card>
          <CardHeader title="Assumptions" description="Change any figure to update the projection." />
          <CardBody className="grid grid-cols-2 gap-x-3 gap-y-4">
            <div className="col-span-2">
              <Field label="Starting balance" suffix="£" value={p.startBalance} onChange={(v) => set("startBalance", v)} step="100" />
            </div>
            <Field label="Contribution" suffix="£" value={p.contribution} onChange={(v) => set("contribution", v)} step="10" />
            <div>
              <Label htmlFor="sim-freq">Paid</Label>
              <Select id="sim-freq" value={p.contributionFrequency} onChange={(e) => set("contributionFrequency", e.target.value as "weekly" | "monthly")}>
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </Select>
            </div>
            <Field label="Growth" suffix="% a year" value={p.annualReturnPct} onChange={(v) => set("annualReturnPct", v)} step="0.5" />
            <Field label="Inflation" suffix="% a year" value={p.inflationPct} onChange={(v) => set("inflationPct", v)} step="0.1" />
            <Field label="Fees" suffix="% a year" value={p.feePct} onChange={(v) => set("feePct", v)} step="0.05" />
            <Field label="Raise contributions" suffix="% a year" value={p.annualContributionIncreasePct} onChange={(v) => set("annualContributionIncreasePct", v)} step="0.5" />
            <Field label="Current age" value={p.currentAge} onChange={(v) => set("currentAge", v)} step="1" />
            <Field label="Retirement age" value={p.retirementAge} onChange={(v) => set("retirementAge", v)} step="1" />
            <div className="col-span-2">
              <Field label="Duration" suffix="years" value={p.years} onChange={(v) => set("years", v)} step="1" />
              <button type="button" className="mt-1.5 text-xs text-accent" onClick={() => set("years", Math.max(1, p.retirementAge - p.currentAge))}>
                Run to retirement age
              </button>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="One-off deposits" description="Lump sums added in a future year." />
          <CardBody className="space-y-3">
            {p.oneOffs.map((o, i) => (
              <div key={i} className="flex items-end gap-2">
                <div className="w-24">
                  <Field label="In year" value={o.year} step="1" onChange={(v) => set("oneOffs", p.oneOffs.map((q, j) => (j === i ? { ...q, year: v } : q)))} />
                </div>
                <div className="flex-1">
                  <Field label="Amount" suffix="£" value={o.amount} step="100" onChange={(v) => set("oneOffs", p.oneOffs.map((q, j) => (j === i ? { ...q, amount: v } : q)))} />
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove deposit ${i + 1}`} onClick={() => set("oneOffs", p.oneOffs.filter((_, j) => j !== i))}>
                  <X />
                </Button>
              </div>
            ))}
            <Button variant="secondary" size="sm" disabled={p.oneOffs.length >= 10} onClick={() => set("oneOffs", [...p.oneOffs, { year: 5, amount: 1000 }])}>
              <Plus />
              Add deposit
            </Button>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Financial independence" description="How large a pot would cover your spending." />
          <CardBody className="grid grid-cols-2 gap-3">
            <Field label="Yearly spending" suffix="£ today" value={p.annualSpending} onChange={(v) => set("annualSpending", v)} step="500" />
            <Field label="Withdrawal rate" suffix="%" value={p.withdrawalRatePct} onChange={(v) => set("withdrawalRatePct", v)} step="0.25" />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Saved scenarios" description="Save this set of assumptions, then tick up to three to compare." />
          <CardBody className="space-y-3">
            <div className="flex gap-2">
              <Input aria-label="Scenario name" placeholder="e.g. Higher contributions" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
              <Button variant="primary" onClick={save} disabled={pending}>
                <Save />
                Save
              </Button>
            </div>
            {msg ? (
              <p role="status" className={msg.ok ? "text-[13px] text-positive" : "text-[13px] text-negative"}>
                {msg.text}
              </p>
            ) : null}
            {saved.length === 0 ? (
              <p className="text-[13px] text-ink-3">Nothing saved yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {saved.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 py-2 text-sm">
                    <input
                      id={`cmp-${s.id}`}
                      type="checkbox"
                      className="size-4 accent-[var(--accent)]"
                      checked={compare.includes(s.id)}
                      disabled={!compare.includes(s.id) && compare.length >= 3}
                      onChange={(e) => setCompare((c) => (e.target.checked ? [...c, s.id] : c.filter((x) => x !== s.id)))}
                    />
                    <label htmlFor={`cmp-${s.id}`} className="min-w-0 flex-1 truncate">
                      {s.name}
                    </label>
                    <Button variant="ghost" size="sm" onClick={() => setP({ ...defaults, ...s.params })}>
                      Load
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${s.name}`} onClick={() => remove(s.id)} disabled={pending}>
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="min-w-0 space-y-4">
        <Card>
          <CardBody className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            <Stat label={`After ${input.years} years`} value={<span className="tabular">{formatGBP(base.finalBalance)}</span>} sub="Projected value" />
            <Stat label="In today's money" value={<span className="tabular">{formatGBP(base.finalRealBalance)}</span>} sub={`After ${input.inflationPct}% inflation`} />
            <Stat label="You pay in" value={<span className="tabular">{formatGBP(base.totalContributions)}</span>} sub="Including the start" />
            <Stat label="Growth" value={<span className="tabular">{formatGBP(base.totalGrowth)}</span>} sub={`${base.netAnnualRatePct.toFixed(2)}% a year after fees`} />
          </CardBody>
          <CardBody className="pt-0">
            <Note kind="projection">
              These figures are projections from the assumptions on this page. They are not predictions or guarantees: investments can fall as well as rise, and real returns vary from year to year.
            </Note>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Three scenarios" description={`Growth of ${input.annualReturnPct - 2}%, ${input.annualReturnPct}% and ${input.annualReturnPct + 2}% a year, before fees. Shown in today's money.`} />
          <CardBody>
            <LinesChart
              label="Conservative, moderate and optimistic projections in today's money"
              xKey="x"
              xLabel="Age"
              data={base.years.map((y, i) => ({ x: x(y), conservative: sc.conservative.years[i].realBalance, moderate: y.realBalance, optimistic: sc.optimistic.years[i].realBalance }))}
              series={[
                { key: "conservative", label: "Conservative", slot: 3 },
                { key: "moderate", label: "Moderate", slot: 1 },
                { key: "optimistic", label: "Optimistic", slot: 2 },
              ]}
            />
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              {(["conservative", "moderate", "optimistic"] as const).map((k) => (
                <div key={k} className="rounded-xl bg-surface-2 px-2 py-3">
                  <div className="text-xs capitalize text-ink-3">{k}</div>
                  <div className="tabular mt-0.5 text-[15px] font-semibold">{formatGBP(sc[k].finalRealBalance)}</div>
                </div>
              ))}
            </div>
            <Note kind="assumption" className="mt-4">
              The ±2 percentage point spread is an illustrative sensitivity band, not a statistical range.
            </Note>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="What you pay in against growth" description="Moderate scenario, not adjusted for inflation." />
          <CardBody>
            <StackedAreaChart
              label="Contributions and growth over time"
              xKey="x"
              xLabel="Age"
              data={base.years.map((y) => ({ x: x(y), contributions: y.contributions, growth: Math.max(0, y.growth) }))}
              series={[
                { key: "contributions", label: "Paid in", slot: 1 },
                { key: "growth", label: "Growth", slot: 2 },
              ]}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Wealth at each milestone" description="Moderate scenario." />
          {ms.length === 0 ? (
            <p className="px-5 pb-5 pt-3 text-sm text-ink-3">No milestone ages fall inside this duration. Extend the duration to see them.</p>
          ) : (
            <TableWrap label="Projected wealth at milestone ages" className="mt-2">
              <thead>
                <tr>
                  <Th>Milestone</Th>
                  <Th numeric>Projected</Th>
                  <Th numeric>Today&apos;s money</Th>
                  <Th numeric>Paid in</Th>
                </tr>
              </thead>
              <tbody>
                {ms.map((m) => (
                  <tr key={m.age}>
                    <Td>
                      {m.label} <span className="text-ink-3">· in {m.yearsAway} years</span>
                    </Td>
                    <Td numeric>{formatGBP(m.balance)}</Td>
                    <Td numeric>{formatGBP(m.realBalance)}</Td>
                    <Td numeric>{formatGBP(m.contributions)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>

        <Card>
          <CardHeader title="Financial independence estimate" />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-6">
              <Stat label="Pot needed" value={<span className="tabular">{Number.isFinite(fi.targetToday) ? formatGBP(fi.targetToday) : "—"}</span>} sub="In today's money" />
              <Stat
                label="Reached"
                value={fi.yearsToFi != null ? (fi.ageAtFi != null ? `Age ${fi.ageAtFi}` : `Year ${fi.yearsToFi}`) : "Not in range"}
                sub={fi.yearsToFi != null ? `In ${fi.yearsToFi} years on these assumptions` : "Not reached within this duration"}
              />
            </div>
            <Note kind="education">
              Uses a fixed withdrawal rate (pot = yearly spending ÷ rate). This is a planning rule of thumb. It ignores tax, the State Pension, changes in spending and the order in which good and bad years arrive.
            </Note>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Range of outcomes (Monte Carlo)"
            description="1,000 simulated paths with returns that vary each year."
            action={
              <Button variant={showMc ? "secondary" : "primary"} size="sm" onClick={() => setShowMc((v) => !v)}>
                {showMc ? "Hide" : "Run simulation"}
              </Button>
            }
          />
          <CardBody className="space-y-4">
            <div className="max-w-[220px]">
              <Field label="Volatility" suffix="% a year" value={p.volatilityPct} onChange={(v) => set("volatilityPct", v)} step="1" help="Typical yearly swing in returns. Around 15% is often used for shares." />
            </div>
            {mc ? (
              <>
                <BandChart
                  label="Monte Carlo range of outcomes in today's money"
                  xKey="x"
                  xLabel="Age"
                  lineLabel="Middle outcome"
                  bandLabel="8 in 10 outcomes"
                  data={mc.years.map((y) => ({ x: y.age ?? y.year, median: y.p50, band: [y.p10, y.p90] as [number, number] }))}
                />
                <div className="grid grid-cols-3 gap-3 text-center">
                  {(
                    [
                      ["Poor (1 in 10 worse)", mc.final.p10],
                      ["Middle", mc.final.p50],
                      ["Strong (1 in 10 better)", mc.final.p90],
                    ] as const
                  ).map(([l, v]) => (
                    <div key={l} className="rounded-xl bg-surface-2 px-2 py-3">
                      <div className="text-xs text-ink-3">{l}</div>
                      <div className="tabular mt-0.5 text-[15px] font-semibold">{formatGBP(v)}</div>
                    </div>
                  ))}
                </div>
                {mc.probabilityOfTarget != null ? (
                  <p className="text-sm text-ink-2">
                    <Badge tone="accent">{formatPct(mc.probabilityOfTarget, 0)}</Badge> of simulated paths end above the financial independence pot.
                  </p>
                ) : null}
              </>
            ) : null}
            <Note kind="assumption">
              Yearly returns are drawn from a log-normal distribution around your growth figure, independently each year, with a fixed random seed so the same inputs always give the same result. Real markets have fatter tails and clustered bad years, so treat the band as illustrative. Values are in today&apos;s money.
            </Note>
          </CardBody>
        </Card>

        {comparedResults.length > 0 ? (
          <Card>
            <CardHeader title="Scenario comparison" description="Current assumptions against your saved scenarios, in today's money." />
            <CardBody>
              <LinesChart
                label="Comparison of saved scenarios"
                xKey="year"
                xLabel="Years from now"
                data={compareData}
                series={[{ key: "current", label: "Current", slot: 1 }, ...comparedResults.map((c, j) => ({ key: `s${j}`, label: c.s.name, slot: j + 2 }))]}
              />
            </CardBody>
            <TableWrap label="Scenario comparison table">
              <thead>
                <tr>
                  <Th>Scenario</Th>
                  <Th numeric>Years</Th>
                  <Th numeric>Paid in</Th>
                  <Th numeric>Final</Th>
                  <Th numeric>Today&apos;s money</Th>
                </tr>
              </thead>
              <tbody>
                {[{ s: { id: "current", name: "Current" }, r: base }, ...comparedResults].map(({ s, r }) => (
                  <tr key={s.id}>
                    <Td>{s.name}</Td>
                    <Td numeric>{r.years.length - 1}</Td>
                    <Td numeric>{formatGBP(r.totalContributions)}</Td>
                    <Td numeric>{formatGBP(r.finalBalance)}</Td>
                    <Td numeric>{formatGBP(r.finalRealBalance)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
