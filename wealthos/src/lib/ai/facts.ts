/**
 * The "fact pack": every figure an agent may talk about, computed here by the
 * same tested functions the rest of the app uses. The language model is given
 * these figures and asked to explain them. It is never asked to calculate.
 *
 * The pack contains only the data areas (scopes) that BOTH the agent needs and
 * the user has allowed. Raw transactions, account numbers and provider names
 * are never included.
 */

import type { AiScope } from "../data/schema";
import { formatDate, formatMonthLong } from "../dates";
import { buildBudget, buildOverview, buildPortfolio, type Dataset } from "../insights";
import { formatGBP, formatPct, formatSignedGBP, formatSignedPct } from "../money";
import { CURRENT_TAX_YEAR, getTaxYear } from "../uk/tax-years";
import type { AgentDef } from "./agents";

export type InsightKind = "fact" | "assumption" | "projection" | "education";
export interface Insight {
  kind: InsightKind;
  text: string;
}

export interface FactPack {
  agent: string;
  asOf: string;
  scopesUsed: AiScope[];
  scopesWithheld: AiScope[];
  facts: Record<string, Record<string, string | number | string[]>>;
  /** Deterministic observations: shown as-is when no AI provider is used. */
  insights: Insight[];
}

const r0 = (n: number) => Math.round(n);

export function buildFactPack(agent: AgentDef, d: Dataset, allowed: AiScope[], now: Date = new Date()): FactPack {
  const scopesUsed = agent.scopes.filter((s) => allowed.includes(s));
  const scopesWithheld = agent.scopes.filter((s) => !allowed.includes(s));
  const has = (s: AiScope) => scopesUsed.includes(s);
  const facts: FactPack["facts"] = {};
  const insights: Insight[] = [];
  const o = buildOverview(d, now);

  if (agent.key === "research_agent") {
    const t = getTaxYear(CURRENT_TAX_YEAR);
    facts.uk_reference = {
      tax_year: t.taxYear,
      personal_allowance: t.incomeTax.value.personalAllowance,
      isa_limit: t.isa.value.overallLimit,
      lifetime_isa_limit: t.isa.value.lifetimeIsaLimit,
      pension_annual_allowance: t.pension.value.annualAllowance,
      cgt_annual_exempt_amount: t.capitalGains.value.annualExemptAmount,
      dividend_allowance: t.dividends.value.allowance,
      verification: `Figures were confirmed by "${t.incomeTax.method}" on ${t.incomeTax.verifiedOn}; they may have changed.`,
    };
    insights.push(
      { kind: "education", text: `For ${t.taxYear} the app holds: Personal Allowance ${formatGBP(t.incomeTax.value.personalAllowance)}, ISA limit ${formatGBP(t.isa.value.overallLimit)}, pension annual allowance ${formatGBP(t.pension.value.annualAllowance)}. See the UK Finance page for sources.` },
      { kind: "assumption", text: "These reference figures should be checked against GOV.UK before you rely on them." },
    );
  }

  if (has("accounts")) {
    facts.net_worth = {
      net_worth: r0(o.totals.netWorth),
      assets: r0(o.totals.assets),
      liabilities: r0(o.totals.liabilities),
      cash: r0(o.totals.cash),
      investments: r0(o.totals.investments),
      pensions: r0(o.totals.pensions),
      ...(o.netWorthChange ? { change_since: o.netWorthChange.since, change_amount: r0(o.netWorthChange.amount), change_pct: +(o.netWorthChange.pct * 100).toFixed(1) } : {}),
      emergency_fund_cash: r0(o.emergency.cash),
      emergency_cover_months: o.emergency.coverMonths == null ? "unknown" : +o.emergency.coverMonths.toFixed(1),
      emergency_target_months: o.emergency.targetMonths,
    };
    insights.push({ kind: "fact", text: `Net worth is ${formatGBP(o.totals.netWorth)}: ${formatGBP(o.totals.assets)} of assets less ${formatGBP(o.totals.liabilities)} of liabilities.` });
    if (o.netWorthChange) insights.push({ kind: "fact", text: `That is ${formatSignedGBP(o.netWorthChange.amount)} (${formatSignedPct(o.netWorthChange.pct)}) since ${formatDate(o.netWorthChange.since)}.` });
    if (o.emergency.coverMonths != null) {
      const short = o.emergency.coverMonths < o.emergency.targetMonths;
      insights.push({
        kind: "fact",
        text: `Your emergency fund covers ${o.emergency.coverMonths.toFixed(1)} months of essential spending against a target of ${o.emergency.targetMonths}${short ? `, a gap of about ${formatGBP((o.emergency.targetMonths - o.emergency.coverMonths) * o.emergency.essentialMonthly)}` : ""}.`,
      });
    }
    if (o.totals.liabilities > 0) insights.push({ kind: "fact", text: `Liabilities are ${formatPct(o.totals.liabilities / Math.max(1, o.totals.assets))} of assets.` });
  }

  if (has("investments")) {
    const p = buildPortfolio(d, ["investment", "pension"], now);
    facts.portfolio = {
      total_value: r0(p.totalValue),
      unrealised_gain: r0(o.gains.unrealised),
      unrealised_gain_pct: +(o.gains.unrealisedPct * 100).toFixed(1),
      asset_classes: p.byAssetClass.map((s) => `${s.label} ${formatPct(s.weight, 0)}`),
      regions: p.regions.slice(0, 6).map((s) => `${s.label} ${formatPct(s.weight, 0)}`),
      sectors: p.sectors.slice(0, 6).map((s) => `${s.label} ${formatPct(s.weight, 0)}`),
      largest_positions: p.concentration.top.slice(0, 3).map((s) => `${s.label} ${formatPct(s.weight, 0)}`),
      effective_number_of_holdings: +p.concentration.effectiveHoldings.toFixed(1),
      concentration_flags: p.concentration.flags,
      annual_fees: r0(p.fees.totalAnnualCost),
      annual_fees_pct: +p.fees.totalPct.toFixed(2),
      time_weighted_return_pct: p.twr ? +((p.twr.annualised ?? p.twr.cumulative) * 100).toFixed(1) : "insufficient data",
      money_weighted_return_pct: p.mwr != null ? +(p.mwr * 100).toFixed(1) : "insufficient data",
      monthly_contributions_avg: r0(o.monthlyContributions),
    };
    if (p.totalValue > 0) {
      insights.push({ kind: "fact", text: `Investments and pensions total ${formatGBP(p.totalValue)}, with an unrealised gain of ${formatSignedGBP(o.gains.unrealised)} (${formatSignedPct(o.gains.unrealisedPct)}) against book cost.` });
      if (p.byAssetClass[0]) insights.push({ kind: "fact", text: `The largest asset class is ${p.byAssetClass[0].label} at ${formatPct(p.byAssetClass[0].weight, 0)}; the largest single position is ${p.concentration.top[0]?.label} at ${formatPct(p.concentration.top[0]?.weight ?? 0, 0)}.` });
      for (const f of p.concentration.flags) insights.push({ kind: "fact", text: f });
      insights.push({ kind: "fact", text: `Estimated fees are ${formatGBP(p.fees.totalAnnualCost)} a year (${p.fees.totalPct.toFixed(2)}% of holdings).` });
      insights.push(
        p.twr
          ? { kind: "fact", text: `Time-weighted return is ${formatSignedPct(p.twr.annualised ?? p.twr.cumulative)}${p.twr.annualised != null ? " a year" : ""} from ${formatDate(p.twr.from)} to ${formatDate(p.twr.to)}, based on ${p.twr.periods} valuation periods.` }
          : { kind: "assumption", text: "There are not enough recorded valuations to measure a return yet." },
      );
      insights.push({ kind: "education", text: "A fee difference of a few tenths of a percent compounds into a meaningful sum over decades; the Wealth Simulator lets you test this with your own figures." });
    } else insights.push({ kind: "fact", text: "No investment or pension holdings are recorded yet." });
  }

  if (has("budget")) {
    const b = buildBudget(d, now);
    const over = b.categories.filter((c) => c.status === "over");
    facts.budget = {
      month: formatMonthLong(o.month.key),
      income_this_month: r0(o.month.income),
      spending_this_month: r0(o.month.spending),
      avg_income_3m: r0(o.average.income),
      avg_spending_3m: r0(o.average.spending),
      savings_rate_3m_pct: +(o.average.savingsRate * 100).toFixed(0),
      top_categories_this_month: b.categories.slice(0, 5).map((c) => `${c.category.name} ${formatGBP(c.spent)}${c.budget ? ` of ${formatGBP(c.budget)} budget` : ""}`),
      over_budget: over.map((c) => `${c.category.name} by ${formatGBP(c.spent - c.budget)}`),
      committed_monthly_bills: r0(b.committedMonthly),
    };
    if (o.average.months > 0) {
      insights.push({ kind: "fact", text: `Over the last ${o.average.months} full months you averaged ${formatGBP(o.average.income)} in and ${formatGBP(o.average.spending)} out, a savings rate of ${formatPct(o.average.savingsRate, 0)}.` });
      if (b.categories[0]?.spent > 0) insights.push({ kind: "fact", text: `The largest category in ${formatMonthLong(o.month.key)} so far is ${b.categories[0].category.name} at ${formatGBP(b.categories[0].spent)}.` });
      insights.push(over.length ? { kind: "fact", text: `Over budget this month: ${over.map((c) => `${c.category.name} (by ${formatGBP(c.spent - c.budget)})`).join(", ")}.` } : { kind: "fact", text: "No category is over its budget this month." });
    } else insights.push({ kind: "fact", text: "There are not enough transactions yet to describe your spending." });
  }

  if (has("subscriptions")) {
    const b = buildBudget(d, now);
    facts.subscriptions = {
      active: b.subscriptions.activeCount,
      monthly_cost: +b.subscriptions.monthly.toFixed(2),
      annual_cost: r0(b.subscriptions.annual),
      by_category: b.subscriptions.byCategory.map((c) => `${c.category}: ${formatGBP(c.annual)} a year (${c.count})`),
      review_findings: b.findings.map((f) => `${f.message} (${formatGBP(f.annualCost)} a year)`),
      flagged_annual_saving: r0(b.subscriptions.potentialAnnualSaving),
    };
    insights.push({ kind: "fact", text: `${b.subscriptions.activeCount} active subscriptions cost ${formatGBP(b.subscriptions.annual)} a year (${formatGBP(b.subscriptions.monthly)} a month).` });
    for (const f of b.findings.slice(0, 6)) insights.push({ kind: "fact", text: `${f.message} That is ${formatGBP(f.annualCost)} a year.` });
    if (b.subscriptions.potentialAnnualSaving > 0) insights.push({ kind: "projection", text: `Cancelling everything you have marked would save about ${formatGBP(b.subscriptions.potentialAnnualSaving)} a year at current prices.` });
  }

  if (has("goals")) {
    facts.goals = Object.fromEntries(
      o.goals.map((g) => [
        g.goal.name,
        `${formatGBP(g.current)} of ${formatGBP(g.goal.target_amount)} (${formatPct(g.progress, 0)}); status ${g.status}; saving ${formatGBP(g.goal.monthly_contribution)}/month${g.goal.deadline ? `; deadline ${g.goal.deadline}` : ""}${g.projectedDate ? `; projected ${g.projectedDate.slice(0, 7)}` : ""}${g.requiredMonthly != null ? `; needs ${formatGBP(g.requiredMonthly)}/month for deadline` : ""}`,
      ]),
    );
    for (const g of o.goals) {
      if (g.status === "behind") insights.push({ kind: "projection", text: `${g.goal.name} is projected for ${formatMonthLong(g.projectedDate!)}, after its deadline of ${formatDate(g.goal.deadline)}. Meeting the deadline would take about ${formatGBP(g.requiredMonthly ?? 0)} a month instead of ${formatGBP(g.goal.monthly_contribution)}.` });
      else if (g.status === "on_track") insights.push({ kind: "projection", text: `${g.goal.name} is on track: projected for ${formatMonthLong(g.projectedDate!)}, ahead of ${formatDate(g.goal.deadline)}.` });
      else if (g.status === "no_plan") insights.push({ kind: "fact", text: `${g.goal.name} has no monthly saving planned, so it has no projected date.` });
    }
    if (o.goals.length === 0) insights.push({ kind: "fact", text: "No goals are recorded yet." });
  }

  if (agent.key === "wealth_strategist" || agent.key === "monthly_review") {
    if (has("investments")) {
      const last = o.projection.years[o.projection.years.length - 1];
      const i = o.projection.input;
      facts.projection = {
        years: i.years,
        assumed_growth_pct: i.annualReturnPct,
        assumed_inflation_pct: i.inflationPct,
        monthly_contribution: r0(i.contribution),
        projected_value: r0(last?.balance ?? 0),
        projected_value_todays_money: r0(last?.realBalance ?? 0),
      };
      insights.push(
        { kind: "projection", text: `Continuing ${formatGBP(i.contribution)} a month for ${i.years} years would grow investments and pensions to about ${formatGBP(last?.realBalance ?? 0)} in today's money.` },
        { kind: "assumption", text: `That projection assumes ${i.annualReturnPct}% yearly growth and ${i.inflationPct}% inflation. Neither is guaranteed.` },
      );
    }
  }

  for (const s of scopesWithheld) insights.push({ kind: "assumption", text: `This agent has no access to your ${s} data (switched off in Settings), so that area is left out.` });
  return { agent: agent.name, asOf: o.today, scopesUsed, scopesWithheld, facts, insights };
}
