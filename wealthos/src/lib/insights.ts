/**
 * One place that turns stored records into the figures the product shows.
 * The dashboard, reports, scheduled jobs and AI agents all read from here, so
 * a number means the same thing everywhere and is always computed by tested
 * functions, never by a language model.
 */

import { ACCOUNT_TYPES, type AccountClass, type Row, type Settings } from "./data/schema";
import type { Store } from "./data/store";
import { ageOn, lastMonthKeys, monthKey, taxYearBounds, todayISO, type ISODate } from "./dates";
import {
  categorySpend,
  emergencyCoverMonths,
  essentialMonthlySpend,
  monthTotals,
  savingsRate,
  subscriptionFindings,
  subscriptionSummary,
  upcomingPayments,
} from "./finance/budget";
import { monthsToTarget, projectGrowth, requiredMonthly, type ProjectionInput } from "./finance/compound";
import {
  allocationBy,
  concentration,
  contributionsByMonth,
  exposure,
  fees,
  holdingValue,
  realisedGains,
  type Slice,
} from "./finance/portfolio";
import { timeWeightedReturn, xirr } from "./finance/returns";
import { addMonths } from "./dates";
import { safeDiv, sum } from "./money";

export interface Dataset {
  settings: Settings;
  accounts: Row<"accounts">[];
  holdings: Row<"holdings">[];
  investmentTxs: Row<"investment_transactions">[];
  valuations: Row<"valuations">[];
  categories: Row<"categories">[];
  transactions: Row<"transactions">[];
  recurring: Row<"recurring_items">[];
  subscriptions: Row<"subscriptions">[];
  goals: Row<"goals">[];
  snapshots: Row<"net_worth_snapshots">[];
}

export async function loadDataset(store: Store): Promise<Dataset> {
  const [settings, accounts, holdings, investmentTxs, valuations, categories, transactions, recurring, subscriptions, goals, snapshots] =
    await Promise.all([
      store.getSettings(),
      store.list("accounts", { orderBy: "created_at", ascending: true }),
      store.list("holdings", { orderBy: "created_at", ascending: true }),
      store.list("investment_transactions", { orderBy: "date" }),
      store.list("valuations", { orderBy: "date", ascending: true }),
      store.list("categories", { orderBy: "created_at", ascending: true }),
      store.list("transactions", { orderBy: "date" }),
      store.list("recurring_items", { orderBy: "next_date", ascending: true }),
      store.list("subscriptions", { orderBy: "next_renewal", ascending: true }),
      store.list("goals", { orderBy: "created_at", ascending: true }),
      store.list("net_worth_snapshots", { orderBy: "date", ascending: true }),
    ]);
  return { settings, accounts, holdings, investmentTxs, valuations, categories, transactions, recurring, subscriptions, goals, snapshots };
}

export const accountClass = (a: Pick<Row<"accounts">, "type">): AccountClass => ACCOUNT_TYPES[a.type].cls;

/** Cash balance plus the value of any holdings. For liabilities, the amount owed. */
export function accountValue(a: Row<"accounts">, holdings: Row<"holdings">[]): number {
  return a.balance + sum(holdings.filter((h) => h.account_id === a.id).map(holdingValue));
}

export interface GoalProgress {
  goal: Row<"goals">;
  current: number;
  progress: number;
  remaining: number;
  /** Projected completion at the planned contribution, or null if never. */
  projectedDate: ISODate | null;
  monthsToGo: number | null;
  /** Monthly amount needed to hit the deadline; null when there is no deadline. */
  requiredMonthly: number | null;
  status: "done" | "on_track" | "behind" | "no_deadline" | "no_plan";
}

export function goalProgress(goal: Row<"goals">, d: Pick<Dataset, "accounts" | "holdings">, today: ISODate): GoalProgress {
  const linked = goal.linked_account_id ? d.accounts.find((a) => a.id === goal.linked_account_id) : undefined;
  const current = linked ? accountValue(linked, d.holdings) : goal.current_amount;
  const remaining = Math.max(0, goal.target_amount - current);
  const months = monthsToTarget(current, goal.monthly_contribution, goal.expected_return_pct, goal.target_amount);
  const projectedDate = months == null ? null : addMonths(today, months);
  const monthsLeft = goal.deadline ? Math.max(0, (Number(goal.deadline.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(goal.deadline.slice(5, 7)) - Number(today.slice(5, 7))) : null;
  const needed = monthsLeft == null ? null : requiredMonthly(current, goal.target_amount, monthsLeft, goal.expected_return_pct);
  let status: GoalProgress["status"];
  if (remaining === 0) status = "done";
  else if (months == null) status = "no_plan";
  else if (!goal.deadline) status = "no_deadline";
  else status = projectedDate! <= goal.deadline ? "on_track" : "behind";
  return { goal, current, progress: Math.min(1, safeDiv(current, goal.target_amount)), remaining, projectedDate, monthsToGo: months, requiredMonthly: needed, status };
}

export interface Overview {
  today: ISODate;
  age: number | null;
  totals: { cash: number; investments: number; pensions: number; otherAssets: number; liabilities: number; assets: number; netWorth: number };
  netWorthChange: { amount: number; pct: number; since: ISODate } | null;
  month: { key: string; income: number; spending: number; net: number };
  /** Averages over the last three complete months. */
  average: { income: number; spending: number; savingsRate: number; months: number };
  monthlyContributions: number;
  gains: { unrealised: number; unrealisedPct: number; realised: number; dividendsThisTaxYear: number; bookCost: number };
  emergency: { cash: number; essentialMonthly: number; coverMonths: number | null; targetMonths: number };
  goals: GoalProgress[];
  history: { date: ISODate; netWorth: number; assets: number; liabilities: number }[];
  projection: { input: ProjectionInput; years: { year: number; age: number | null; balance: number; realBalance: number; contributions: number }[] };
  upcoming: ReturnType<typeof upcomingPayments>;
  allocation: Slice[];
  hasData: boolean;
}

export function buildOverview(d: Dataset, now: Date = new Date()): Overview {
  const today = todayISO(now);
  const active = d.accounts.filter((a) => !a.archived && a.include_in_net_worth);
  const total = (cls: AccountClass) => sum(active.filter((a) => accountClass(a) === cls).map((a) => accountValue(a, d.holdings)));
  const cash = total("cash");
  const investments = total("investment");
  const pensions = total("pension");
  const otherAssets = total("other_asset");
  const liabilities = total("liability");
  const assets = cash + investments + pensions + otherAssets;
  const netWorth = assets - liabilities;

  const months = lastMonthKeys(today, 4);
  const thisMonth = monthTotals(d.transactions, [months[3]])[0];
  const complete = monthTotals(d.transactions, months.slice(0, 3)).filter((m) => m.income > 0 || m.spending > 0);
  const avg = {
    income: complete.length ? sum(complete.map((m) => m.income)) / complete.length : 0,
    spending: complete.length ? sum(complete.map((m) => m.spending)) / complete.length : 0,
    savingsRate: savingsRate(complete),
    months: complete.length,
  };

  const contrib = contributionsByMonth(d.investmentTxs, months.slice(0, 3));
  const monthlyContributions = sum(contrib.map((c) => c.amount)) / 3;

  const invested = d.holdings.filter((h) => active.some((a) => a.id === h.account_id));
  const value = sum(invested.map(holdingValue));
  const bookCost = sum(invested.map((h) => h.book_cost));
  const ty = taxYearBounds(d.settings.tax_year);
  const dividendsThisTaxYear = sum(
    d.investmentTxs.filter((t) => t.type === "dividend" && t.date >= ty.start && t.date <= ty.end).map((t) => t.amount),
  );

  const emergencyCash = sum(active.filter((a) => a.is_emergency_fund).map((a) => accountValue(a, d.holdings)));
  const essentialMonthly = essentialMonthlySpend(d.transactions, d.categories, complete.map((m) => m.month));

  const history = d.snapshots.map((s) => ({ date: s.date, netWorth: s.net_worth, assets: s.assets, liabilities: s.liabilities }));
  const yearAgo = addMonths(today, -12);
  const base = history.filter((h) => h.date <= yearAgo).pop() ?? history[0];
  const netWorthChange =
    base && base.date < today ? { amount: netWorth - base.netWorth, pct: safeDiv(netWorth - base.netWorth, Math.abs(base.netWorth)), since: base.date } : null;

  const age = d.settings.date_of_birth ? ageOn(d.settings.date_of_birth, today) : null;
  const horizon = age != null ? Math.max(5, Math.min(60, d.settings.retirement_age - age)) : 30;
  const input: ProjectionInput = {
    startBalance: investments + pensions,
    contribution: Math.max(0, monthlyContributions),
    contributionFrequency: "monthly",
    annualReturnPct: d.settings.assumed_return_pct,
    inflationPct: d.settings.assumed_inflation_pct,
    feePct: 0,
    annualContributionIncreasePct: 0,
    years: horizon,
    currentAge: age ?? undefined,
    retirementAge: d.settings.retirement_age,
  };

  return {
    today,
    age,
    totals: { cash, investments, pensions, otherAssets, liabilities, assets, netWorth },
    netWorthChange,
    month: { key: thisMonth.month, income: thisMonth.income, spending: thisMonth.spending, net: thisMonth.net },
    average: avg,
    monthlyContributions,
    gains: {
      unrealised: value - bookCost,
      unrealisedPct: safeDiv(value - bookCost, bookCost),
      realised: sum(realisedGains(d.investmentTxs).map((g) => g.gain)),
      dividendsThisTaxYear,
      bookCost,
    },
    emergency: {
      cash: emergencyCash,
      essentialMonthly,
      coverMonths: emergencyCoverMonths(emergencyCash, essentialMonthly),
      targetMonths: d.settings.emergency_target_months,
    },
    goals: d.goals.map((g) => goalProgress(g, d, today)),
    history,
    projection: { input, years: projectGrowth(input).years },
    upcoming: upcomingPayments(d.recurring, d.subscriptions, today, 30),
    allocation: [
      { label: "Cash", value: cash },
      { label: "Investments", value: investments },
      { label: "Pensions", value: pensions },
      { label: "Other assets", value: otherAssets },
    ]
      .filter((s) => s.value > 0)
      .map((s) => ({ ...s, weight: safeDiv(s.value, assets) })),
    hasData: d.accounts.length > 0 || d.transactions.length > 0,
  };
}

export interface PortfolioView {
  accounts: { account: Row<"accounts">; value: number; bookCost: number; gain: number; holdings: Row<"holdings">[] }[];
  totalValue: number;
  byAssetClass: Slice[];
  byAccount: Slice[];
  byWrapper: Slice[];
  regions: Slice[];
  sectors: Slice[];
  concentration: ReturnType<typeof concentration>;
  fees: ReturnType<typeof fees>;
  realised: ReturnType<typeof realisedGains>;
  contributions: { month: string; amount: number }[];
  twr: ReturnType<typeof timeWeightedReturn>;
  mwr: number | null;
  dividendsByYear: { year: string; amount: number }[];
  feesPaidByYear: { year: string; amount: number }[];
}

const WRAPPER: Record<string, string> = {
  stocks_shares_isa: "ISA",
  lifetime_isa: "ISA",
  cash_isa: "ISA",
  workplace_pension: "Pension",
  sipp: "Pension",
  gia: "General (taxable)",
  other_investment: "General (taxable)",
};

export function buildPortfolio(d: Dataset, classes: AccountClass[] = ["investment", "pension"], now: Date = new Date()): PortfolioView {
  const today = todayISO(now);
  const accounts = d.accounts.filter((a) => !a.archived && classes.includes(accountClass(a)));
  const ids = new Set(accounts.map((a) => a.id));
  const holdings = d.holdings.filter((h) => ids.has(h.account_id));
  const txs = d.investmentTxs.filter((t) => ids.has(t.account_id));
  const rows = accounts.map((account) => {
    const hs = holdings.filter((h) => h.account_id === account.id);
    const value = accountValue(account, hs);
    const bookCost = sum(hs.map((h) => h.book_cost));
    return { account, value, bookCost, gain: sum(hs.map(holdingValue)) - bookCost, holdings: hs };
  });
  const totalValue = sum(rows.map((r) => r.value));

  // Portfolio-level valuations: sum the accounts' valuations on each shared date.
  const byDate = new Map<string, number>();
  for (const v of d.valuations.filter((v) => ids.has(v.account_id))) byDate.set(v.date, (byDate.get(v.date) ?? 0) + v.value);
  const series = [...byDate.entries()].sort().map(([date, amount]) => ({ date, amount }));
  const flows = txs
    .filter((t) => t.type === "contribution" || t.type === "withdrawal")
    .map((t) => ({ date: t.date, amount: t.type === "contribution" ? t.amount : -t.amount }));
  const twr = timeWeightedReturn(series, flows);
  const first = series[0];
  const mwr =
    first && totalValue > 0
      ? xirr([
          { date: first.date, amount: -first.amount },
          ...flows.filter((f) => f.date > first.date && f.date <= today).map((f) => ({ date: f.date, amount: -f.amount })),
          { date: today, amount: totalValue },
        ])
      : null;

  const year = (type: "dividend" | "fee") => {
    const m = new Map<string, number>();
    for (const t of txs.filter((t) => t.type === type)) m.set(t.date.slice(0, 4), (m.get(t.date.slice(0, 4)) ?? 0) + t.amount);
    return [...m.entries()].sort().map(([year, amount]) => ({ year, amount }));
  };

  return {
    accounts: rows,
    totalValue,
    byAssetClass: allocationBy(holdings, (h) => ASSET_CLASS_LABELS[h.asset_class] ?? h.asset_class, holdingValue),
    byAccount: allocationBy(rows, (r) => r.account.name, (r) => r.value),
    byWrapper: allocationBy(rows, (r) => WRAPPER[r.account.type] ?? "Other", (r) => r.value),
    regions: exposure(holdings, "region"),
    sectors: exposure(holdings, "sector"),
    concentration: concentration(holdings, { singleHoldingPct: d.settings.concentration_single_pct, top3Pct: 60, regionPct: 70 }),
    fees: fees(holdings, accounts),
    realised: realisedGains(txs),
    contributions: contributionsByMonth(txs, lastMonthKeys(today, 12)),
    twr,
    mwr,
    dividendsByYear: year("dividend"),
    feesPaidByYear: year("fee"),
  };
}

export const ASSET_CLASS_LABELS: Record<string, string> = {
  equity: "Equities",
  bond: "Bonds",
  cash: "Cash",
  property: "Property",
  commodity: "Commodities",
  multi_asset: "Multi-asset",
  other: "Other",
};

export function buildBudget(d: Dataset, now: Date = new Date()) {
  const today = todayISO(now);
  const months = lastMonthKeys(today, 12);
  const current = monthKey(today);
  const totals = monthTotals(d.transactions, months);
  const complete = totals.slice(-4, -1).filter((m) => m.spending > 0);
  const recurringIds = new Set(d.recurring.filter((r) => r.kind === "expense").map((r) => r.category_id));
  const committedMonthly = sum(d.recurring.filter((r) => r.active && r.kind === "expense").map((r) => (r.amount * PER_YEAR_LOCAL[r.frequency]) / 12));
  const avgSpending = complete.length ? sum(complete.map((m) => m.spending)) / complete.length : 0;
  const subs = subscriptionSummary(d.subscriptions);
  return {
    today,
    months,
    current,
    totals,
    categories: categorySpend(d.transactions, d.categories, current),
    recurringCategoryIds: recurringIds,
    committedMonthly,
    /** Spending not explained by recurring items or subscriptions, carried into the forecast. */
    otherSpending: Math.max(0, avgSpending - committedMonthly - subs.monthly),
    subscriptions: subs,
    findings: subscriptionFindings(d.subscriptions),
  };
}

const PER_YEAR_LOCAL = { weekly: 52, fortnightly: 26, four_weekly: 13, monthly: 12, quarterly: 4, annual: 1 } as const;
