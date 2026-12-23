/**
 * Budgeting, cash flow and subscription maths. Pure functions.
 *
 * Sign convention for budget transactions: income is positive, spending is
 * negative. Transfers between your own accounts are excluded from both.
 */

import {
  addDays,
  addMonths,
  daysBetween,
  monthKey,
  occurrencesBetween,
  toAnnual,
  toMonthly,
  type Frequency,
  type ISODate,
} from "../dates";
import { safeDiv, sum } from "../money";

export interface TxLike {
  date: ISODate;
  amount: number;
  type: "income" | "expense" | "transfer";
  category_id?: string | null;
  description?: string;
}

export interface CategoryLike {
  id: string;
  name: string;
  kind: "income" | "expense";
  group: "essential" | "discretionary";
  monthly_budget: number;
}

export interface RecurringLike {
  id: string;
  name: string;
  kind: "income" | "expense";
  amount: number;
  frequency: Frequency;
  next_date: ISODate;
  active: boolean;
  category_id?: string | null;
}

export interface SubscriptionLike {
  id: string;
  name: string;
  category: string;
  amount: number;
  frequency: Frequency;
  next_renewal: ISODate;
  status: "active" | "paused" | "cancelled";
  value_rating?: number | null;
  cancel_candidate?: boolean;
  price_history?: { date: ISODate; amount: number }[] | null;
  usage_notes?: string | null;
}

export interface MonthTotals {
  month: string;
  income: number;
  spending: number;
  net: number;
  savingsRate: number;
}

export function monthTotals(txs: TxLike[], months: string[]): MonthTotals[] {
  return months.map((month) => {
    const inMonth = txs.filter((t) => monthKey(t.date) === month);
    const income = sum(inMonth.filter((t) => t.type === "income").map((t) => Math.abs(t.amount)));
    const spending = sum(inMonth.filter((t) => t.type === "expense").map((t) => Math.abs(t.amount)));
    return { month, income, spending, net: income - spending, savingsRate: safeDiv(income - spending, income) };
  });
}

/** Savings rate = (income − spending) ÷ income over the given months. */
export function savingsRate(totals: MonthTotals[]): number {
  const income = sum(totals.map((t) => t.income));
  return safeDiv(income - sum(totals.map((t) => t.spending)), income);
}

export interface CategorySpend {
  category: CategoryLike;
  spent: number;
  budget: number;
  remaining: number;
  /** spent ÷ budget; 0 when no budget is set. */
  used: number;
  status: "none" | "ok" | "near" | "over";
}

export function categorySpend(txs: TxLike[], categories: CategoryLike[], month: string): CategorySpend[] {
  return categories
    .filter((c) => c.kind === "expense")
    .map((category) => {
      const spent = sum(
        txs
          .filter((t) => t.type === "expense" && t.category_id === category.id && monthKey(t.date) === month)
          .map((t) => Math.abs(t.amount)),
      );
      const budget = category.monthly_budget;
      const used = safeDiv(spent, budget);
      const status: CategorySpend["status"] = budget <= 0 ? "none" : used > 1 ? "over" : used >= 0.85 ? "near" : "ok";
      return { category, spent, budget, remaining: budget - spent, used, status };
    })
    .sort((a, b) => b.spent - a.spent);
}

/** Average monthly spend in essential categories over the given months. */
export function essentialMonthlySpend(txs: TxLike[], categories: CategoryLike[], months: string[]): number {
  if (months.length === 0) return 0;
  const essential = new Set(categories.filter((c) => c.kind === "expense" && c.group === "essential").map((c) => c.id));
  const total = sum(
    txs
      .filter((t) => t.type === "expense" && t.category_id && essential.has(t.category_id) && months.includes(monthKey(t.date)))
      .map((t) => Math.abs(t.amount)),
  );
  return total / months.length;
}

/** Months of essential spending the emergency fund would cover. */
export const emergencyCoverMonths = (emergencyCash: number, essentialMonthly: number): number | null =>
  essentialMonthly > 0 ? emergencyCash / essentialMonthly : null;

export interface UpcomingPayment {
  date: ISODate;
  name: string;
  amount: number;
  kind: "income" | "expense";
  source: "recurring" | "subscription";
  daysAway: number;
}

export function upcomingPayments(
  recurring: RecurringLike[],
  subscriptions: SubscriptionLike[],
  from: ISODate,
  days: number,
): UpcomingPayment[] {
  const to = addDays(from, days);
  const out: UpcomingPayment[] = [];
  for (const r of recurring.filter((x) => x.active)) {
    for (const date of occurrencesBetween(r.next_date, r.frequency, from, to)) {
      out.push({ date, name: r.name, amount: r.amount, kind: r.kind, source: "recurring", daysAway: daysBetween(from, date) });
    }
  }
  for (const s of subscriptions.filter((x) => x.status === "active")) {
    for (const date of occurrencesBetween(s.next_renewal, s.frequency, from, to)) {
      out.push({ date, name: s.name, amount: s.amount, kind: "expense", source: "subscription", daysAway: daysBetween(from, date) });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface ForecastMonth {
  month: string;
  income: number;
  committed: number;
  /** Average recent non-recurring spending, carried forward as an assumption. */
  discretionary: number;
  net: number;
  closingBalance: number;
}

/**
 * Cash flow forecast: scheduled recurring items and subscriptions month by
 * month, plus an assumed level of other spending. A projection from the
 * schedule you have entered, not a prediction.
 */
export function cashFlowForecast(
  recurring: RecurringLike[],
  subscriptions: SubscriptionLike[],
  openingBalance: number,
  from: ISODate,
  months: number,
  assumedOtherSpending: number,
): ForecastMonth[] {
  const out: ForecastMonth[] = [];
  let balance = openingBalance;
  const first = `${monthKey(from)}-01`;
  for (let m = 1; m <= months; m++) {
    const start = addMonths(first, m);
    const end = addDays(addMonths(start, 1), -1);
    const items = upcomingPayments(recurring, subscriptions, start, daysBetween(start, end));
    const income = sum(items.filter((i) => i.kind === "income").map((i) => i.amount));
    const committed = sum(items.filter((i) => i.kind === "expense").map((i) => i.amount));
    const net = income - committed - assumedOtherSpending;
    balance += net;
    out.push({ month: monthKey(start), income, committed, discretionary: assumedOtherSpending, net, closingBalance: balance });
  }
  return out;
}

export const recurringMonthly = (items: RecurringLike[], kind: "income" | "expense"): number =>
  sum(items.filter((r) => r.active && r.kind === kind).map((r) => toMonthly(r.amount, r.frequency)));

/* ----------------------------- Subscriptions ----------------------------- */

export interface SubscriptionSummary {
  monthly: number;
  annual: number;
  activeCount: number;
  byCategory: { category: string; monthly: number; annual: number; count: number }[];
  /** Annual saving if every flagged cancel candidate were cancelled. */
  potentialAnnualSaving: number;
}

export function subscriptionSummary(subs: SubscriptionLike[]): SubscriptionSummary {
  const active = subs.filter((s) => s.status === "active");
  const cats = new Map<string, { monthly: number; annual: number; count: number }>();
  for (const s of active) {
    const c = cats.get(s.category) ?? { monthly: 0, annual: 0, count: 0 };
    c.monthly += toMonthly(s.amount, s.frequency);
    c.annual += toAnnual(s.amount, s.frequency);
    c.count++;
    cats.set(s.category, c);
  }
  return {
    monthly: sum(active.map((s) => toMonthly(s.amount, s.frequency))),
    annual: sum(active.map((s) => toAnnual(s.amount, s.frequency))),
    activeCount: active.length,
    byCategory: [...cats.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.annual - a.annual),
    potentialAnnualSaving: sum(active.filter((s) => s.cancel_candidate).map((s) => toAnnual(s.amount, s.frequency))),
  };
}

export interface PriceChange {
  from: number;
  to: number;
  date: ISODate;
  changePct: number;
  annualImpact: number;
}

/** The most recent price change recorded in a subscription's history. */
export function latestPriceChange(s: SubscriptionLike): PriceChange | null {
  const history = (s.price_history ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
  if (history.length < 2) return null;
  const prev = history[history.length - 2];
  const last = history[history.length - 1];
  if (prev.amount === last.amount) return null;
  return {
    from: prev.amount,
    to: last.amount,
    date: last.date,
    changePct: safeDiv(last.amount - prev.amount, prev.amount),
    annualImpact: toAnnual(last.amount - prev.amount, s.frequency),
  };
}

export interface SubscriptionFinding {
  kind: "low_value" | "duplicate" | "price_rise" | "cancel_candidate";
  subscriptionIds: string[];
  message: string;
  annualCost: number;
}

/**
 * Rule-based observations. "Low value" = your own rating of 2 or below;
 * "duplicate" = more than one active subscription in a category where one is
 * usually enough. These are prompts to review, not recommendations.
 */
export function subscriptionFindings(subs: SubscriptionLike[]): SubscriptionFinding[] {
  const active = subs.filter((s) => s.status === "active");
  const out: SubscriptionFinding[] = [];
  for (const s of active) {
    const annual = toAnnual(s.amount, s.frequency);
    if (s.value_rating != null && s.value_rating <= 2) {
      out.push({ kind: "low_value", subscriptionIds: [s.id], message: `${s.name} is rated ${s.value_rating}/5 for value.`, annualCost: annual });
    }
    const change = latestPriceChange(s);
    if (change && change.changePct > 0) {
      out.push({
        kind: "price_rise",
        subscriptionIds: [s.id],
        message: `${s.name} went up ${(change.changePct * 100).toFixed(0)}% (£${change.from.toFixed(2)} to £${change.to.toFixed(2)}).`,
        annualCost: change.annualImpact,
      });
    }
  }
  for (const category of ["streaming", "ai", "gaming"]) {
    const group = active.filter((s) => s.category === category);
    if (group.length > 1) {
      out.push({
        kind: "duplicate",
        subscriptionIds: group.map((s) => s.id),
        message: `${group.length} active ${category === "ai" ? "AI" : category} subscriptions: ${group.map((s) => s.name).join(", ")}.`,
        annualCost: sum(group.map((s) => toAnnual(s.amount, s.frequency))),
      });
    }
  }
  return out.sort((a, b) => b.annualCost - a.annualCost);
}
