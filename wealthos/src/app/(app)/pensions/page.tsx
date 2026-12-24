import type { Metadata } from "next";
import { PortfolioView } from "@/components/portfolio-view";
import { SourceLine } from "@/components/source-line";
import { Card, CardBody, CardHeader, Note, PageHeader, Progress, Stat } from "@/components/ui";
import { projectGrowth } from "@/lib/finance/compound";
import { accountClass, accountValue, buildOverview } from "@/lib/insights";
import { formatGBP, formatGBPCompact, sum } from "@/lib/money";
import { getPageData } from "@/lib/page-data";
import { pensionUsage } from "@/lib/uk/tax";
import { getTaxYear } from "@/lib/uk/tax-years";

export const metadata: Metadata = { title: "Pensions" };

export default async function PensionsPage() {
  const { data, now } = await getPageData();
  const o = buildOverview(data, now);
  const rules = getTaxYear(data.settings.tax_year);
  const usage = pensionUsage(data.investmentTxs, data.accounts, rules);
  const pensions = data.accounts.filter((a) => !a.archived && accountClass(a) === "pension");
  const pot = sum(pensions.map((a) => accountValue(a, data.holdings)));
  const ids = new Set(pensions.map((a) => a.id));
  const recent = data.investmentTxs.filter((t) => ids.has(t.account_id) && t.type === "contribution").slice(0, 3);
  const monthly = recent.length ? sum(recent.map((t) => t.amount)) / recent.length : 0;
  const years = o.age != null ? Math.max(1, data.settings.retirement_age - o.age) : 30;
  const proj = projectGrowth({
    startBalance: pot,
    contribution: monthly,
    contributionFrequency: "monthly",
    annualReturnPct: data.settings.assumed_return_pct,
    inflationPct: data.settings.assumed_inflation_pct,
    feePct: 0,
    annualContributionIncreasePct: 0,
    years,
  });
  const statePension = rules.statePension.value.fullNewWeekly * 52;
  const big = (n: number) => (n >= 1e6 ? formatGBPCompact(n) : formatGBP(n));
  return (
    <>
      <PageHeader title="Pensions" description="Workplace pensions and SIPPs. Balances and contributions are entered by hand or imported; there is no live link to any pension provider." />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Projected pot at ${data.settings.retirement_age}`} description={`${years} years from now, in today's money.`} />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-5">
              <Stat label="Pot today" value={<span className="tabular">{formatGBP(pot)}</span>} />
              <Stat label="Projected" value={<span className="tabular">{big(proj.finalRealBalance)}</span>} sub={`${big(proj.finalBalance)} before inflation`} />
            </div>
            <Note kind="projection">
              Assumes {formatGBP(monthly)} a month (the average of your last {recent.length || 0} recorded contributions), {data.settings.assumed_return_pct}% growth and {data.settings.assumed_inflation_pct}% inflation, with no fees. Not a forecast from your provider and not guaranteed.
            </Note>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={`Annual allowance ${rules.taxYear}`} description="Contributions recorded this tax year against the standard allowance." />
          <CardBody className="space-y-4">
            <div>
              <div className="tabular mb-1.5 flex justify-between text-[13px]">
                <span className="text-ink">{formatGBP(usage.used)} used</span>
                <span className="text-ink-3">{formatGBP(usage.remaining)} left of {formatGBP(usage.limit)}</span>
              </div>
              <Progress value={usage.usedRatio} label="Pension annual allowance used" tone={usage.over ? "negative" : "accent"} />
            </div>
            <Stat label="Full new State Pension" value={<span className="tabular">{formatGBP(statePension)} a year</span>} sub={`£${rules.statePension.value.fullNewWeekly.toFixed(2)} a week. What you get depends on your National Insurance record.`} />
            <SourceLine items={[rules.pension, rules.statePension]} />
            <Note kind="education">Include employer contributions for a complete figure. Carry-forward, the tapered allowance and the money purchase allowance are not applied here.</Note>
          </CardBody>
        </Card>
      </div>
      <PortfolioView data={data} classes={["pension"]} now={now} noun="pension" />
    </>
  );
}
