/**
 * Portfolio analytics: valuation, allocation, exposure, concentration, fees,
 * gains and contribution history. Pure functions over plain rows.
 */

import { monthKey, type ISODate } from "../dates";
import { safeDiv, sum } from "../money";

export interface HoldingLike {
  id: string;
  account_id: string;
  name: string;
  symbol?: string | null;
  kind: string;
  asset_class: string;
  units: number;
  price: number;
  /** Total amount paid for the units currently held. */
  book_cost: number;
  ocf_pct: number;
  region?: string | null;
  sector?: string | null;
  region_weights?: Record<string, number> | null;
  sector_weights?: Record<string, number> | null;
}

export interface InvestmentTxLike {
  account_id: string;
  holding_id?: string | null;
  date: ISODate;
  type: "contribution" | "withdrawal" | "buy" | "sell" | "dividend" | "interest" | "fee";
  amount: number;
  units?: number | null;
}

export interface Slice {
  label: string;
  value: number;
  weight: number;
}

export const holdingValue = (h: Pick<HoldingLike, "units" | "price">): number => h.units * h.price;

export const unrealisedGain = (h: HoldingLike): { gain: number; pct: number } => {
  const value = holdingValue(h);
  return { gain: value - h.book_cost, pct: safeDiv(value - h.book_cost, h.book_cost) };
};

const toSlices = (totals: Map<string, number>): Slice[] => {
  const total = sum([...totals.values()]);
  return [...totals.entries()]
    .map(([label, value]) => ({ label, value, weight: safeDiv(value, total) }))
    .sort((a, b) => b.value - a.value);
};

export function allocationBy<T>(items: T[], label: (t: T) => string, value: (t: T) => number): Slice[] {
  const totals = new Map<string, number>();
  for (const item of items) {
    const v = value(item);
    if (v > 0) totals.set(label(item), (totals.get(label(item)) ?? 0) + v);
  }
  return toSlices(totals);
}

/**
 * Look-through exposure. A holding with a weights map (e.g. a global ETF:
 * {"United States": 62, "Japan": 6}) is split across its entries; weights are
 * normalised and any shortfall below 100 goes to "Unclassified". A holding
 * with only a single label counts wholly towards it.
 */
export function exposure(holdings: HoldingLike[], dimension: "region" | "sector"): Slice[] {
  const totals = new Map<string, number>();
  const add = (k: string, v: number) => totals.set(k, (totals.get(k) ?? 0) + v);
  for (const h of holdings) {
    const value = holdingValue(h);
    if (value <= 0) continue;
    const weights = dimension === "region" ? h.region_weights : h.sector_weights;
    const single = dimension === "region" ? h.region : h.sector;
    const entries = weights ? Object.entries(weights).filter(([, w]) => w > 0) : [];
    if (entries.length > 0) {
      const total = sum(entries.map(([, w]) => w));
      const scale = total > 100 ? 100 / total : 1;
      for (const [k, w] of entries) add(k, (value * w * scale) / 100);
      if (total < 100) add("Unclassified", (value * (100 - total)) / 100);
    } else {
      add(single?.trim() || "Unclassified", value);
    }
  }
  return toSlices(totals);
}

export interface ConcentrationReport {
  top: Slice[];
  /** Herfindahl–Hirschman index on holding weights, 0–1. 1 = a single holding. */
  hhi: number;
  /** 1 / HHI: the number of equal-sized holdings with the same concentration. */
  effectiveHoldings: number;
  flags: string[];
}

export interface ConcentrationThresholds {
  singleHoldingPct: number;
  top3Pct: number;
  regionPct: number;
}

export const DEFAULT_THRESHOLDS: ConcentrationThresholds = { singleHoldingPct: 25, top3Pct: 60, regionPct: 70 };

/**
 * Concentration by position. Diversified funds are counted as one position
 * here; the region and sector exposure views look through them. Thresholds are
 * user-configurable rules of thumb, not regulatory limits.
 */
export function concentration(
  holdings: HoldingLike[],
  thresholds: ConcentrationThresholds = DEFAULT_THRESHOLDS,
): ConcentrationReport {
  const slices = allocationBy(holdings, (h) => h.name, holdingValue);
  const hhi = sum(slices.map((s) => s.weight * s.weight));
  const flags: string[] = [];
  for (const s of slices) {
    const h = holdings.find((x) => x.name === s.label);
    const isSingleStock = h?.kind === "share";
    if (isSingleStock && s.weight * 100 > thresholds.singleHoldingPct) {
      flags.push(`${s.label} is ${(s.weight * 100).toFixed(0)}% of invested assets (single share above ${thresholds.singleHoldingPct}%).`);
    }
  }
  const top3 = sum(slices.slice(0, 3).map((s) => s.weight)) * 100;
  if (slices.length > 3 && top3 > thresholds.top3Pct) {
    flags.push(`Top three positions make up ${top3.toFixed(0)}% of invested assets.`);
  }
  const regions = exposure(holdings, "region").filter((r) => r.label !== "Unclassified");
  if (regions[0] && regions[0].weight * 100 > thresholds.regionPct) {
    flags.push(`${regions[0].label} is ${(regions[0].weight * 100).toFixed(0)}% of regional exposure.`);
  }
  return { top: slices.slice(0, 5), hhi, effectiveHoldings: hhi > 0 ? 1 / hhi : 0, flags };
}

export interface FeeReport {
  /** Value-weighted ongoing charge across holdings, percent. */
  weightedOcfPct: number;
  /** Estimated fund charges per year at today's values. */
  annualFundCost: number;
  /** Platform charges per year from account-level fee rates. */
  annualPlatformCost: number;
  totalAnnualCost: number;
  totalPct: number;
}

export function fees(
  holdings: HoldingLike[],
  accounts: { id: string; platform_fee_pct: number }[],
): FeeReport {
  const total = sum(holdings.map(holdingValue));
  const annualFundCost = sum(holdings.map((h) => (holdingValue(h) * h.ocf_pct) / 100));
  const annualPlatformCost = sum(
    accounts.map((a) => (sum(holdings.filter((h) => h.account_id === a.id).map(holdingValue)) * a.platform_fee_pct) / 100),
  );
  return {
    weightedOcfPct: safeDiv(annualFundCost, total) * 100,
    annualFundCost,
    annualPlatformCost,
    totalAnnualCost: annualFundCost + annualPlatformCost,
    totalPct: safeDiv(annualFundCost + annualPlatformCost, total) * 100,
  };
}

export interface RealisedGain {
  date: ISODate;
  holding_id: string;
  proceeds: number;
  cost: number;
  gain: number;
}

/**
 * Realised gains by replaying buys and sells per holding with an average-cost
 * pool. This mirrors the idea of the UK "Section 104" pool but does NOT apply
 * the same-day or 30-day matching rules, so it is a management figure and not
 * a Capital Gains Tax computation.
 */
export function realisedGains(txs: InvestmentTxLike[]): RealisedGain[] {
  const pools = new Map<string, { units: number; cost: number }>();
  const out: RealisedGain[] = [];
  const ordered = txs
    .filter((t) => t.holding_id && (t.type === "buy" || t.type === "sell") && (t.units ?? 0) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const t of ordered) {
    const id = t.holding_id!;
    const pool = pools.get(id) ?? { units: 0, cost: 0 };
    const units = t.units!;
    if (t.type === "buy") {
      pool.units += units;
      pool.cost += Math.abs(t.amount);
    } else {
      const sold = Math.min(units, pool.units);
      const cost = pool.units > 0 ? (pool.cost * sold) / pool.units : 0;
      pool.units -= sold;
      pool.cost -= cost;
      const proceeds = Math.abs(t.amount);
      out.push({ date: t.date, holding_id: id, proceeds, cost, gain: proceeds - cost });
    }
    pools.set(id, pool);
  }
  return out;
}

/** Net external money paid in per month (contributions − withdrawals). */
export function contributionsByMonth(txs: InvestmentTxLike[], months: string[]): { month: string; amount: number }[] {
  const totals = new Map<string, number>(months.map((m) => [m, 0]));
  for (const t of txs) {
    const k = monthKey(t.date);
    if (!totals.has(k)) continue;
    if (t.type === "contribution") totals.set(k, totals.get(k)! + Math.abs(t.amount));
    if (t.type === "withdrawal") totals.set(k, totals.get(k)! - Math.abs(t.amount));
  }
  return months.map((month) => ({ month, amount: totals.get(month)! }));
}

export function incomeByYear(txs: InvestmentTxLike[], type: "dividend" | "interest" | "fee"): { year: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== type) continue;
    const y = t.date.slice(0, 4);
    totals.set(y, (totals.get(y) ?? 0) + Math.abs(t.amount));
  }
  return [...totals.entries()].sort().map(([year, amount]) => ({ year, amount }));
}

export const netContributed = (txs: InvestmentTxLike[]): number =>
  sum(txs.map((t) => (t.type === "contribution" ? Math.abs(t.amount) : t.type === "withdrawal" ? -Math.abs(t.amount) : 0)));
