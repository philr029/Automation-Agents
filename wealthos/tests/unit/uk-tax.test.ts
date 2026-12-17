import { describe, expect, it } from "vitest";
import { capitalGainsTax, dividendTax, incomeTax, isaUsage, nationalInsurance, pensionUsage, personalAllowance, takeHome } from "@/lib/uk/tax";
import { CURRENT_TAX_YEAR, getTaxYear, hasTaxYear, TAX_YEARS } from "@/lib/uk/tax-years";

const y = getTaxYear("2026-27");

describe("tax year data", () => {
  it("every rule carries a gov.uk or legislation source and a verification date", () => {
    for (const year of TAX_YEARS) {
      for (const [key, rule] of Object.entries(year)) {
        if (typeof rule !== "object" || rule === null || !("source" in rule)) continue;
        expect(rule.source, `${year.taxYear}.${key}`).toMatch(/^https:\/\/www\.(gov\.uk|legislation\.gov\.uk)\//);
        expect(rule.verifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(["page", "search", "unverified"]).toContain(rule.method);
      }
    }
  });
  it("resolves years and falls back to the current one", () => {
    expect(hasTaxYear("2025-26")).toBe(true);
    expect(getTaxYear("1990-91").taxYear).toBe(CURRENT_TAX_YEAR);
  });
});

describe("income tax (rUK bands as configured for 2026-27)", () => {
  it("is nil within the personal allowance", () => {
    expect(incomeTax(12_570, y).total).toBe(0);
  });
  it("£30,000 → 20% of £17,430", () => {
    expect(incomeTax(30_000, y).total).toBeCloseTo(3486, 6);
  });
  it("£60,000 → basic band in full plus 40% of the rest", () => {
    expect(incomeTax(60_000, y).total).toBeCloseTo(37_700 * 0.2 + 9_730 * 0.4, 6);
  });
  it("tapers the allowance above £100,000 and removes it by £125,140", () => {
    expect(personalAllowance(100_000, y)).toBe(12_570);
    expect(personalAllowance(110_000, y)).toBe(7_570);
    expect(personalAllowance(125_140, y)).toBe(0);
    expect(personalAllowance(200_000, y)).toBe(0);
  });
  it("£150,000 → all three bands with no allowance", () => {
    expect(incomeTax(150_000, y).total).toBeCloseTo(37_700 * 0.2 + (125_140 - 37_700) * 0.4 + (150_000 - 125_140) * 0.45, 6);
  });
});

describe("national insurance and take-home", () => {
  it("applies the main rate between thresholds and the upper rate above", () => {
    expect(nationalInsurance(12_570, y)).toBe(0);
    expect(nationalInsurance(30_000, y)).toBeCloseTo(17_430 * 0.08, 6);
    expect(nationalInsurance(60_000, y)).toBeCloseTo(37_700 * 0.08 + 9_730 * 0.02, 6);
  });
  it("take-home reconciles", () => {
    const t = takeHome(40_000, 5, y);
    expect(t.pensionContribution).toBe(2000);
    expect(t.net).toBeCloseTo(38_000 - t.incomeTax - t.nationalInsurance, 6);
    expect(t.netMonthly).toBeCloseTo(t.net / 12, 9);
    expect(t.marginalBand).toContain("Basic");
    expect(takeHome(10_000, 0, y).marginalBand).toContain("Personal Allowance");
  });
});

describe("allowances", () => {
  const accounts = [
    { id: "isa", type: "stocks_shares_isa" },
    { id: "lisa", type: "lifetime_isa" },
    { id: "sipp", type: "sipp" },
    { id: "gia", type: "gia" },
  ];
  const txs = [
    { date: "2026-04-05", type: "contribution", amount: 9999, account_id: "isa" }, // previous tax year
    { date: "2026-04-06", type: "contribution", amount: 5000, account_id: "isa" },
    { date: "2026-10-01", type: "contribution", amount: 1000, account_id: "lisa" },
    { date: "2026-10-01", type: "contribution", amount: 7000, account_id: "gia" },
    { date: "2026-10-01", type: "dividend", amount: 50, account_id: "isa" },
    { date: "2026-12-01", type: "contribution", amount: 3000, account_id: "sipp" },
  ];
  it("counts only ISA subscriptions inside the tax year", () => {
    const u = isaUsage(txs, accounts, y);
    expect(u.overall.used).toBe(6000);
    expect(u.overall.remaining).toBe(14_000);
    expect(u.lifetime.used).toBe(1000);
    expect(u.overall.over).toBe(false);
  });
  it("counts pension contributions", () => {
    expect(pensionUsage(txs, accounts, y)).toMatchObject({ used: 3000, limit: 60_000 });
  });
  it("applies the CGT exempt amount and dividend allowance", () => {
    expect(capitalGainsTax(2000, true, y)).toEqual({ taxable: 0, tax: 0 });
    expect(capitalGainsTax(13_000, false, y).tax).toBeCloseTo(1800, 6);
    expect(capitalGainsTax(13_000, true, y).tax).toBeCloseTo(2400, 6);
    expect(dividendTax(1500, "basic", y).tax).toBeCloseTo(107.5, 6);
    expect(dividendTax(400, "higher", y).tax).toBe(0);
  });
});
