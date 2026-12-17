/**
 * Report definitions. Every report is plain data (title, sections, figures,
 * tables) built from the same functions as the screens, then rendered to
 * CSV, Excel or PDF by the format modules beside this file.
 */

import { SUBSCRIPTION_CATEGORIES } from "../data/schema";
import { FREQUENCY_LABELS, formatDate, formatMonthLong, lastMonthKeys, toAnnual } from "../dates";
import { categorySpend, monthTotals } from "../finance/budget";
import { financialIndependence, milestones, scenarios } from "../finance/compound";
import { holdingValue } from "../finance/portfolio";
import { buildBudget, buildOverview, buildPortfolio, type Dataset } from "../insights";
import { formatGBP, formatGBP2, formatPct, formatSignedGBP, formatSignedPct, safeDiv, sum } from "../money";

export type Cell = string | number;

export interface ReportSection {
  heading: string;
  note?: string;
  kpis?: { label: string; value: string }[];
  table?: { columns: string[]; rows: Cell[][] };
}

export interface Report {
  key: string;
  title: string;
  subtitle: string;
  generatedOn: string;
  /** True when built from demonstration data; printed on every output. */
  demo: boolean;
  sections: ReportSection[];
}

export const REPORTS = [
  { key: "monthly_review", title: "Monthly review", description: "Net worth, cash flow, budgets, goals and upcoming payments for the current month." },
  { key: "annual_wealth", title: "Annual wealth report", description: "Twelve months of net worth, income, spending and savings rate." },
  { key: "investment_performance", title: "Investment performance", description: "Holdings, gains, allocation, fees and measured returns." },
  { key: "spending_breakdown", title: "Spending breakdown", description: "Spending by category for each of the last six months." },
  { key: "subscriptions", title: "Subscription expenditure", description: "Every subscription with monthly and yearly cost and review findings." },
  { key: "net_worth_history", title: "Net worth history", description: "Every recorded snapshot of assets, liabilities and net worth." },
  { key: "goal_progress", title: "Goal progress", description: "Each goal's balance, target, projected date and required saving." },
  { key: "retirement_projection", title: "Retirement projection", description: "Projected investments and pensions to retirement under three scenarios." },
] as const;

export type ReportKey = (typeof REPORTS)[number]["key"];
export const isReportKey = (k: string): k is ReportKey => REPORTS.some((r) => r.key === k);

const PROJECTION_NOTE = "Projection only. Based on the stated assumptions; not a forecast or a guarantee. Investments can fall as well as rise.";
const money = (n: number) => Math.round(n * 100) / 100;

export function buildReport(key: ReportKey, d: Dataset, demo: boolean, now: Date = new Date()): Report {
  const o = buildOverview(d, now);
  const meta = REPORTS.find((r) => r.key === key)!;
  const base = { key, title: meta.title, generatedOn: o.today, demo };

  switch (key) {
    case "monthly_review": {
      const b = buildBudget(d, now);
      return {
        ...base,
        subtitle: formatMonthLong(o.month.key),
        sections: [
          {
            heading: "Position",
            kpis: [
              { label: "Net worth", value: formatGBP(o.totals.netWorth) },
              { label: "Assets", value: formatGBP(o.totals.assets) },
              { label: "Liabilities", value: formatGBP(o.totals.liabilities) },
              { label: "Change over the year", value: o.netWorthChange ? `${formatSignedGBP(o.netWorthChange.amount)} (${formatSignedPct(o.netWorthChange.pct)})` : "Not enough history" },
            ],
          },
          {
            heading: "Cash flow",
            kpis: [
              { label: "Income this month", value: formatGBP(o.month.income) },
              { label: "Spending this month", value: formatGBP(o.month.spending) },
              { label: "Savings rate (3-month average)", value: formatPct(o.average.savingsRate, 0) },
              { label: "Invested each month (3-month average)", value: formatGBP(o.monthlyContributions) },
              { label: "Emergency fund cover", value: o.emergency.coverMonths == null ? "Not measurable" : `${o.emergency.coverMonths.toFixed(1)} of ${o.emergency.targetMonths} months` },
            ],
          },
          {
            heading: "Budgets this month",
            table: { columns: ["Category", "Spent", "Budget", "Remaining", "Status"], rows: b.categories.map((c) => [c.category.name, money(c.spent), money(c.budget), c.budget ? money(c.remaining) : "", c.status === "none" ? "No budget" : c.status === "over" ? "Over" : c.status === "near" ? "Nearly used" : "On track"]) },
          },
          {
            heading: "Goals",
            table: { columns: ["Goal", "Saved", "Target", "Progress", "Status"], rows: o.goals.map((g) => [g.goal.name, money(g.current), money(g.goal.target_amount), formatPct(g.progress, 0), g.status.replace("_", " ")]) },
          },
          {
            heading: "Next 30 days",
            table: { columns: ["Date", "Item", "Type", "Amount"], rows: o.upcoming.map((u) => [formatDate(u.date), u.name, u.kind === "income" ? "Income" : u.source === "subscription" ? "Subscription" : "Bill", money(u.amount)]) },
          },
        ],
      };
    }
    case "annual_wealth": {
      const months = lastMonthKeys(o.today, 12);
      const totals = monthTotals(d.transactions, months);
      const income = sum(totals.map((t) => t.income));
      const spending = sum(totals.map((t) => t.spending));
      return {
        ...base,
        subtitle: `${formatMonthLong(months[0])} to ${formatMonthLong(months[11])}`,
        sections: [
          {
            heading: "The year in figures",
            kpis: [
              { label: "Net worth now", value: formatGBP(o.totals.netWorth) },
              { label: "Change over the year", value: o.netWorthChange ? `${formatSignedGBP(o.netWorthChange.amount)} (${formatSignedPct(o.netWorthChange.pct)})` : "Not enough history" },
              { label: "Income", value: formatGBP(income) },
              { label: "Spending", value: formatGBP(spending) },
              { label: "Savings rate", value: formatPct(safeDiv(income - spending, income), 0) },
              { label: "Unrealised investment gain", value: formatSignedGBP(o.gains.unrealised) },
            ],
          },
          { heading: "Where wealth is held", table: { columns: ["Type", "Value", "Share of assets"], rows: o.allocation.map((a) => [a.label, money(a.value), formatPct(a.weight, 0)]) } },
          { heading: "Month by month", table: { columns: ["Month", "Income", "Spending", "Net", "Savings rate"], rows: totals.map((t) => [formatMonthLong(t.month), money(t.income), money(t.spending), money(t.net), formatPct(t.savingsRate, 0)]) } },
        ],
      };
    }
    case "investment_performance": {
      const p = buildPortfolio(d, ["investment", "pension"], now);
      const name = new Map(d.accounts.map((a) => [a.id, a.name]));
      const hs = p.accounts.flatMap((a) => a.holdings);
      return {
        ...base,
        subtitle: `As at ${formatDate(o.today)}`,
        sections: [
          {
            heading: "Summary",
            note: "Returns are calculated from the valuations and transactions recorded in the app. Past performance is not a guide to future returns.",
            kpis: [
              { label: "Total value", value: formatGBP(p.totalValue) },
              { label: "Unrealised gain", value: `${formatSignedGBP(o.gains.unrealised)} (${formatSignedPct(o.gains.unrealisedPct)})` },
              { label: "Realised gain (average cost)", value: formatSignedGBP(o.gains.realised) },
              { label: "Time-weighted return", value: p.twr ? `${formatSignedPct(p.twr.annualised ?? p.twr.cumulative)}${p.twr.annualised != null ? " a year" : " total"}` : "Insufficient data" },
              { label: "Money-weighted return", value: p.mwr != null ? `${formatSignedPct(p.mwr)} a year` : "Insufficient data" },
              { label: "Estimated yearly fees", value: `${formatGBP(p.fees.totalAnnualCost)} (${p.fees.totalPct.toFixed(2)}%)` },
            ],
          },
          { heading: "Holdings", table: { columns: ["Account", "Holding", "Units", "Price", "Value", "Book cost", "Gain", "OCF %"], rows: hs.map((h) => [name.get(h.account_id) ?? "", h.name, h.units, h.price, money(holdingValue(h)), money(h.book_cost), money(holdingValue(h) - h.book_cost), h.ocf_pct]) } },
          { heading: "Asset allocation", table: { columns: ["Asset class", "Value", "Weight"], rows: p.byAssetClass.map((s) => [s.label, money(s.value), formatPct(s.weight)]) } },
          { heading: "Geographic exposure", table: { columns: ["Region", "Value", "Weight"], rows: p.regions.map((s) => [s.label, money(s.value), formatPct(s.weight)]) } },
          { heading: "Sector exposure", table: { columns: ["Sector", "Value", "Weight"], rows: p.sectors.map((s) => [s.label, money(s.value), formatPct(s.weight)]) } },
          { heading: "Concentration", note: p.concentration.flags.join(" ") || "No position is above the configured thresholds.", table: { columns: ["Position", "Weight"], rows: p.concentration.top.map((s) => [s.label, formatPct(s.weight)]) } },
          { heading: "Contributions, last 12 months", table: { columns: ["Month", "Net contributions"], rows: p.contributions.map((c) => [formatMonthLong(c.month), money(c.amount)]) } },
        ],
      };
    }
    case "spending_breakdown": {
      const months = lastMonthKeys(o.today, 6);
      const per = months.map((m) => categorySpend(d.transactions, d.categories, m));
      const cats = d.categories.filter((c) => c.kind === "expense");
      const rows = cats
        .map((c) => {
          const vals = per.map((m) => m.find((x) => x.category.id === c.id)?.spent ?? 0);
          return [c.name, c.group === "essential" ? "Essential" : "Discretionary", ...vals.map(money), money(sum(vals))] as Cell[];
        })
        .sort((a, b) => (b[b.length - 1] as number) - (a[a.length - 1] as number));
      const totals = monthTotals(d.transactions, months);
      return {
        ...base,
        subtitle: `${formatMonthLong(months[0])} to ${formatMonthLong(months[5])}`,
        sections: [
          { heading: "Totals", kpis: [{ label: "Total spending", value: formatGBP(sum(totals.map((t) => t.spending))) }, { label: "Monthly average", value: formatGBP(sum(totals.map((t) => t.spending)) / 6) }] },
          { heading: "By category", table: { columns: ["Category", "Group", ...months.map((m) => formatMonthLong(m)), "Total"], rows } },
        ],
      };
    }
    case "subscriptions": {
      const b = buildBudget(d, now);
      return {
        ...base,
        subtitle: `As at ${formatDate(o.today)}`,
        sections: [
          {
            heading: "Summary",
            kpis: [
              { label: "Active subscriptions", value: String(b.subscriptions.activeCount) },
              { label: "Monthly cost", value: formatGBP2(b.subscriptions.monthly) },
              { label: "Yearly cost", value: formatGBP(b.subscriptions.annual) },
              { label: "Yearly cost of those marked to cancel", value: formatGBP(b.subscriptions.potentialAnnualSaving) },
            ],
          },
          {
            heading: "All subscriptions",
            table: {
              columns: ["Service", "Category", "Status", "Price", "Billed", "Yearly cost", "Next renewal", "Value rating"],
              rows: d.subscriptions.map((s) => [s.name, SUBSCRIPTION_CATEGORIES[s.category], s.status, money(s.amount), FREQUENCY_LABELS[s.frequency], money(toAnnual(s.amount, s.frequency)), formatDate(s.next_renewal), s.value_rating ?? ""]),
            },
          },
          { heading: "Items to review", note: "Rule-based prompts from your own ratings, categories and price history. Not recommendations.", table: { columns: ["Finding", "Yearly cost"], rows: b.findings.map((f) => [f.message, money(f.annualCost)]) } },
        ],
      };
    }
    case "net_worth_history":
      return {
        ...base,
        subtitle: o.history.length ? `${formatDate(o.history[0].date)} to ${formatDate(o.history[o.history.length - 1].date)}` : "No snapshots recorded",
        sections: [
          { heading: "Current position", kpis: [{ label: "Net worth", value: formatGBP(o.totals.netWorth) }, { label: "Assets", value: formatGBP(o.totals.assets) }, { label: "Liabilities", value: formatGBP(o.totals.liabilities) }] },
          { heading: "Snapshots", table: { columns: ["Date", "Assets", "Liabilities", "Net worth"], rows: o.history.map((h) => [formatDate(h.date), money(h.assets), money(h.liabilities), money(h.netWorth)]) } },
        ],
      };
    case "goal_progress":
      return {
        ...base,
        subtitle: `As at ${formatDate(o.today)}`,
        sections: [
          {
            heading: "Goals",
            note: "Projected dates assume the planned monthly saving continues unchanged and any growth rate entered is achieved. Projections are not guarantees.",
            table: {
              columns: ["Goal", "Saved", "Target", "Progress", "Monthly saving", "Deadline", "Projected", "Needed a month", "Status"],
              rows: o.goals.map((g) => [
                g.goal.name,
                money(g.current),
                money(g.goal.target_amount),
                formatPct(g.progress, 0),
                money(g.goal.monthly_contribution),
                g.goal.deadline ? formatDate(g.goal.deadline) : "",
                g.status === "done" ? "Reached" : g.projectedDate ? formatMonthLong(g.projectedDate) : "Not at this rate",
                g.requiredMonthly != null ? money(g.requiredMonthly) : "",
                g.status.replace("_", " "),
              ]),
            },
          },
        ],
      };
    case "retirement_projection": {
      const i = o.projection.input;
      const sc = scenarios(i);
      const ms = i.currentAge != null ? milestones(sc.moderate, i.currentAge, i.retirementAge ?? 67) : [];
      const fi = financialIndependence(sc.moderate, o.average.spending * 12, d.settings.withdrawal_rate_pct);
      return {
        ...base,
        subtitle: `${i.years} years, to age ${d.settings.retirement_age}`,
        sections: [
          {
            heading: "Assumptions",
            note: PROJECTION_NOTE,
            kpis: [
              { label: "Starting balance (investments and pensions)", value: formatGBP(i.startBalance) },
              { label: "Monthly contribution", value: formatGBP(i.contribution) },
              { label: "Growth (moderate scenario)", value: `${i.annualReturnPct}% a year` },
              { label: "Inflation", value: `${i.inflationPct}% a year` },
              { label: "Scenario spread", value: "2 percentage points either side" },
            ],
          },
          {
            heading: "Outcome at the end of the period",
            note: PROJECTION_NOTE,
            table: {
              columns: ["Scenario", "Growth % a year", "Projected value", "In today's money", "Paid in"],
              rows: (["conservative", "moderate", "optimistic"] as const).map((k, n) => [k[0].toUpperCase() + k.slice(1), i.annualReturnPct + (n - 1) * 2, money(sc[k].finalBalance), money(sc[k].finalRealBalance), money(sc[k].totalContributions)]),
            },
          },
          { heading: "Milestones (moderate scenario)", table: { columns: ["Milestone", "Years away", "Projected value", "In today's money"], rows: ms.map((m) => [m.label, m.yearsAway, money(m.balance), money(m.realBalance)]) } },
          {
            heading: "Financial independence estimate",
            note: "A rule-of-thumb using a fixed withdrawal rate. Ignores tax, the State Pension and the order of returns.",
            kpis: [
              { label: "Yearly spending (recent average)", value: formatGBP(o.average.spending * 12) },
              { label: "Withdrawal rate", value: `${d.settings.withdrawal_rate_pct}%` },
              { label: "Pot needed in today's money", value: Number.isFinite(fi.targetToday) ? formatGBP(fi.targetToday) : "Not available" },
              { label: "Reached", value: fi.yearsToFi != null ? `In ${fi.yearsToFi} years${fi.ageAtFi != null ? ` (age ${fi.ageAtFi})` : ""}` : "Not within this period" },
            ],
          },
          { heading: "Year by year (moderate scenario)", table: { columns: ["Year", "Age", "Projected value", "In today's money", "Paid in"], rows: sc.moderate.years.map((y) => [y.year, y.age ?? "", money(y.balance), money(y.realBalance), money(y.contributions)]) } },
        ],
      };
    }
  }
}
