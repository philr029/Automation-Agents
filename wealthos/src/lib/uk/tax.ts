/**
 * UK tax arithmetic driven entirely by the rules in tax-years.ts.
 *
 * Scope: an employee in England, Wales or Northern Ireland with employment
 * income only. Not modelled: Scottish bands, Marriage Allowance, Blind
 * Person's Allowance, student loans, benefits in kind, the High Income Child
 * Benefit Charge, or multiple employments. Educational estimates, not advice
 * and not a tax return.
 */

import { taxYearBounds, type ISODate } from "../dates";
import type { TaxYearRules } from "./tax-years";

export function personalAllowance(grossIncome: number, rules: TaxYearRules): number {
  const { personalAllowance: pa, taperThreshold, taperPerPounds } = rules.incomeTax.value;
  if (grossIncome <= taperThreshold) return pa;
  return Math.max(0, pa - Math.floor((grossIncome - taperThreshold) / taperPerPounds));
}

export interface BandTax {
  name: string;
  ratePct: number;
  taxable: number;
  tax: number;
}

export function incomeTax(grossIncome: number, rules: TaxYearRules): { total: number; allowance: number; bands: BandTax[] } {
  const allowance = personalAllowance(grossIncome, rules);
  const taxable = Math.max(0, grossIncome - allowance);
  const bands: BandTax[] = [];
  let lower = 0;
  for (const band of rules.incomeTax.value.bands) {
    const upper = band.upTo ?? Infinity;
    const slice = Math.max(0, Math.min(taxable, upper) - lower);
    bands.push({ name: band.name, ratePct: band.ratePct, taxable: slice, tax: (slice * band.ratePct) / 100 });
    lower = upper;
  }
  return { total: bands.reduce((a, b) => a + b.tax, 0), allowance, bands };
}

/** Employee Class 1 NI on annual earnings (annualised; real payroll works per pay period). */
export function nationalInsurance(grossIncome: number, rules: TaxYearRules): number {
  const { primaryThreshold, upperEarningsLimit, mainRatePct, upperRatePct } = rules.nationalInsurance.value;
  const main = Math.max(0, Math.min(grossIncome, upperEarningsLimit) - primaryThreshold);
  const upper = Math.max(0, grossIncome - upperEarningsLimit);
  return (main * mainRatePct) / 100 + (upper * upperRatePct) / 100;
}

export interface TakeHome {
  gross: number;
  pensionContribution: number;
  taxableGross: number;
  incomeTax: number;
  nationalInsurance: number;
  net: number;
  netMonthly: number;
  effectiveRate: number;
  marginalBand: string;
}

/**
 * Take-home pay. `pensionPct` is treated as a salary-sacrifice contribution:
 * it reduces pay before both income tax and NI. Net-pay and relief-at-source
 * schemes treat NI differently.
 */
export function takeHome(gross: number, pensionPct: number, rules: TaxYearRules): TakeHome {
  const pensionContribution = (gross * pensionPct) / 100;
  const taxableGross = Math.max(0, gross - pensionContribution);
  const it = incomeTax(taxableGross, rules);
  const ni = nationalInsurance(taxableGross, rules);
  const net = taxableGross - it.total - ni;
  const marginal = it.bands.filter((b) => b.taxable > 0).pop();
  return {
    gross,
    pensionContribution,
    taxableGross,
    incomeTax: it.total,
    nationalInsurance: ni,
    net,
    netMonthly: net / 12,
    effectiveRate: gross > 0 ? (it.total + ni) / gross : 0,
    marginalBand: marginal ? `${marginal.name} (${marginal.ratePct}%)` : "Within Personal Allowance",
  };
}

export interface AllowanceUsage {
  limit: number;
  used: number;
  remaining: number;
  usedRatio: number;
  over: boolean;
}

const usage = (used: number, limit: number): AllowanceUsage => ({
  limit,
  used,
  remaining: Math.max(0, limit - used),
  usedRatio: limit > 0 ? Math.min(1, used / limit) : 0,
  over: used > limit,
});

export interface ContributionLike {
  date: ISODate;
  type: string;
  amount: number;
  account_id: string;
}

const paidInDuring = (txs: ContributionLike[], accountIds: Set<string>, taxYear: string): number => {
  const { start, end } = taxYearBounds(taxYear);
  return txs
    .filter((t) => t.type === "contribution" && accountIds.has(t.account_id) && t.date >= start && t.date <= end)
    .reduce((a, t) => a + Math.abs(t.amount), 0);
};

/**
 * ISA subscriptions recorded in the tax year against the overall limit.
 * Counts contributions only; withdrawals are not netted off (flexible ISA
 * rules vary by provider).
 */
export function isaUsage(
  txs: ContributionLike[],
  accounts: { id: string; type: string }[],
  rules: TaxYearRules,
): { overall: AllowanceUsage; lifetime: AllowanceUsage } {
  const isaIds = new Set(accounts.filter((a) => ["cash_isa", "stocks_shares_isa", "lifetime_isa"].includes(a.type)).map((a) => a.id));
  const lisaIds = new Set(accounts.filter((a) => a.type === "lifetime_isa").map((a) => a.id));
  return {
    overall: usage(paidInDuring(txs, isaIds, rules.taxYear), rules.isa.value.overallLimit),
    lifetime: usage(paidInDuring(txs, lisaIds, rules.taxYear), rules.isa.value.lifetimeIsaLimit),
  };
}

/**
 * Pension contributions recorded in the tax year against the standard annual
 * allowance. Ignores carry-forward, the taper and the money purchase annual
 * allowance; record employer contributions too for a complete figure.
 */
export function pensionUsage(
  txs: ContributionLike[],
  accounts: { id: string; type: string }[],
  rules: TaxYearRules,
): AllowanceUsage {
  const ids = new Set(accounts.filter((a) => a.type === "workplace_pension" || a.type === "sipp").map((a) => a.id));
  return usage(paidInDuring(txs, ids, rules.taxYear), rules.pension.value.annualAllowance);
}

/** Tax on a gain from shares, after the annual exempt amount. `higherRate` picks the rate. */
export function capitalGainsTax(gain: number, higherRate: boolean, rules: TaxYearRules): { taxable: number; tax: number } {
  const { annualExemptAmount, basicRatePct, higherRatePct } = rules.capitalGains.value;
  const taxable = Math.max(0, gain - annualExemptAmount);
  return { taxable, tax: (taxable * (higherRate ? higherRatePct : basicRatePct)) / 100 };
}

export function dividendTax(
  dividends: number,
  band: "basic" | "higher" | "additional",
  rules: TaxYearRules,
): { taxable: number; tax: number } {
  const d = rules.dividends.value;
  const taxable = Math.max(0, dividends - d.allowance);
  const rate = band === "basic" ? d.ordinaryPct : band === "higher" ? d.upperPct : d.additionalPct;
  return { taxable, tax: (taxable * rate) / 100 };
}
