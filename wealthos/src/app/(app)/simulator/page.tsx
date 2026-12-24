import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { buildOverview } from "@/lib/insights";
import { getPageData } from "@/lib/page-data";
import { Simulator, type SavedScenario, type SimParams } from "./simulator";

export const metadata: Metadata = { title: "Wealth Simulator" };

export default async function SimulatorPage() {
  const { ctx, data, now } = await getPageData();
  const o = buildOverview(data, now);
  const age = o.age ?? 30;
  const defaults: SimParams = {
    startBalance: Math.round(o.totals.investments + o.totals.pensions),
    contribution: Math.round(o.monthlyContributions),
    contributionFrequency: "monthly",
    annualReturnPct: data.settings.assumed_return_pct,
    inflationPct: data.settings.assumed_inflation_pct,
    feePct: 0.3,
    annualContributionIncreasePct: 0,
    currentAge: age,
    retirementAge: data.settings.retirement_age,
    years: Math.max(5, data.settings.retirement_age - age),
    oneOffs: [],
    annualSpending: Math.round((o.average.spending * 12) / 100) * 100,
    withdrawalRatePct: data.settings.withdrawal_rate_pct,
    volatilityPct: 15,
  };
  const saved = (await ctx.store.list("scenarios", { orderBy: "created_at", ascending: true })).map(
    (s): SavedScenario => ({ id: s.id, name: s.name, params: { ...defaults, ...(s.params as Partial<SimParams>) } }),
  );
  return (
    <>
      <PageHeader title="Wealth Simulator" description="Model how your investments could grow. Starts from your current investments, pensions and average monthly contributions." />
      <Simulator defaults={defaults} saved={saved} />
    </>
  );
}
