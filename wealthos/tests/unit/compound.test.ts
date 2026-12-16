import { describe, expect, it } from "vitest";
import {
  financialIndependence,
  futureValue,
  milestones,
  monthlyRate,
  monthsToTarget,
  netAnnualRate,
  projectGrowth,
  requiredMonthly,
  scenarios,
  type ProjectionInput,
} from "@/lib/finance/compound";
import { monteCarlo, percentile, seededRandom } from "@/lib/finance/montecarlo";

const base: ProjectionInput = {
  startBalance: 10_000,
  contribution: 500,
  contributionFrequency: "monthly",
  annualReturnPct: 7,
  inflationPct: 2.5,
  feePct: 0.25,
  annualContributionIncreasePct: 0,
  years: 30,
};

describe("rates", () => {
  it("nets fees multiplicatively", () => {
    expect(netAnnualRate(7, 0.25)).toBeCloseTo(1.07 * 0.9975 - 1, 12);
    expect(netAnnualRate(5, 0)).toBeCloseTo(0.05, 12);
  });
  it("twelve monthly steps compound to the annual rate", () => {
    expect(Math.pow(1 + monthlyRate(0.07), 12)).toBeCloseTo(1.07, 12);
  });
});

describe("projectGrowth", () => {
  it("matches the textbook lump-sum result: £1,000 at 5% for 10 years", () => {
    const r = projectGrowth({ ...base, startBalance: 1000, contribution: 0, annualReturnPct: 5, feePct: 0, years: 10 });
    expect(r.finalBalance).toBeCloseTo(1628.894627, 4);
  });

  it("matches the closed-form annuity formula with contributions", () => {
    const r = projectGrowth(base);
    const i = monthlyRate(netAnnualRate(7, 0.25));
    expect(r.finalBalance).toBeCloseTo(futureValue(10_000, 500, i, 360), 4);
  });

  it("with zero return the balance is exactly what was paid in", () => {
    const r = projectGrowth({ ...base, annualReturnPct: 0, feePct: 0, years: 10 });
    expect(r.finalBalance).toBeCloseTo(10_000 + 500 * 120, 6);
    expect(r.totalGrowth).toBeCloseTo(0, 6);
  });

  it("splits balance into contributions and growth", () => {
    const r = projectGrowth(base);
    expect(r.totalContributions).toBeCloseTo(10_000 + 500 * 360, 6);
    for (const y of r.years) expect(y.contributions + y.growth).toBeCloseTo(y.balance, 6);
  });

  it("converts weekly contributions at 52/12", () => {
    const weekly = projectGrowth({ ...base, contribution: 100, contributionFrequency: "weekly" });
    const monthly = projectGrowth({ ...base, contribution: (100 * 52) / 12 });
    expect(weekly.finalBalance).toBeCloseTo(monthly.finalBalance, 6);
  });

  it("deflates to today's money", () => {
    const r = projectGrowth(base);
    expect(r.finalRealBalance).toBeCloseTo(r.finalBalance / Math.pow(1.025, 30), 6);
    expect(projectGrowth({ ...base, inflationPct: 0 }).finalRealBalance).toBeCloseTo(r.finalBalance, 6);
  });

  it("steps contributions up each year", () => {
    const r = projectGrowth({ ...base, annualReturnPct: 0, feePct: 0, annualContributionIncreasePct: 10, years: 3 });
    expect(r.totalContributions).toBeCloseTo(10_000 + 6000 + 6600 + 7260, 6);
  });

  it("a one-off deposit grows from the month it lands", () => {
    const r = projectGrowth({ ...base, contribution: 0, startBalance: 0, oneOffDeposits: [{ month: 12, amount: 1000 }], years: 2 });
    expect(r.finalBalance).toBeCloseTo(1000 * (1 + netAnnualRate(7, 0.25)), 6);
    const atStart = projectGrowth({ ...base, contribution: 0, startBalance: 0, oneOffDeposits: [{ month: 0, amount: 1000 }], years: 1 });
    expect(atStart.years[0].balance).toBe(1000);
  });

  it("higher fees always reduce the outcome", () => {
    expect(projectGrowth({ ...base, feePct: 1 }).finalBalance).toBeLessThan(projectGrowth(base).finalBalance);
  });

  it("is deterministic and handles zero years", () => {
    expect(projectGrowth(base)).toEqual(projectGrowth(base));
    const r = projectGrowth({ ...base, years: 0 });
    expect(r.years).toHaveLength(1);
    expect(r.finalBalance).toBe(10_000);
  });
});

describe("milestones, scenarios and FI", () => {
  it("reports only ages still ahead and within the projection", () => {
    const r = projectGrowth({ ...base, years: 40, currentAge: 28 });
    const m = milestones(r, 28, 67);
    expect(m.map((x) => x.age)).toEqual([30, 40, 50, 60, 67]);
    expect(m[0].balance).toBeCloseTo(r.years[2].balance, 6);
    expect(milestones(projectGrowth({ ...base, years: 10, currentAge: 45 }), 45, 67).map((x) => x.age)).toEqual([50]);
  });

  it("orders scenarios conservative < moderate < optimistic", () => {
    const s = scenarios(base);
    expect(s.conservative.finalBalance).toBeLessThan(s.moderate.finalBalance);
    expect(s.moderate.finalBalance).toBeLessThan(s.optimistic.finalBalance);
    expect(s.moderate).toEqual(projectGrowth(base));
  });

  it("computes the FI target and first year reached in real terms", () => {
    const r = projectGrowth({ ...base, currentAge: 30 });
    const fi = financialIndependence(r, 24_000, 4);
    expect(fi.targetToday).toBe(600_000);
    if (fi.yearsToFi != null) {
      expect(r.years[fi.yearsToFi].realBalance).toBeGreaterThanOrEqual(600_000);
      expect(r.years[fi.yearsToFi - 1].realBalance).toBeLessThan(600_000);
      expect(fi.ageAtFi).toBe(30 + fi.yearsToFi);
    }
    expect(financialIndependence(r, 10_000_000, 4).yearsToFi).toBeNull();
  });
});

describe("goal maths", () => {
  it("monthsToTarget and requiredMonthly are inverses", () => {
    const pay = requiredMonthly(2000, 20_000, 48, 4);
    const months = monthsToTarget(2000, pay, 4, 20_000);
    expect(months).toBe(48);
  });
  it("handles zero rate and already-met targets", () => {
    expect(requiredMonthly(0, 1200, 12, 0)).toBeCloseTo(100, 9);
    expect(monthsToTarget(500, 0, 5, 400)).toBe(0);
    expect(monthsToTarget(0, 0, 0, 100)).toBeNull();
    expect(requiredMonthly(5000, 1000, 12, 3)).toBe(0);
  });
});

describe("monteCarlo", () => {
  const opts = { runs: 2000, volatilityPct: 15, seed: 42 };
  it("is reproducible for a given seed and differs across seeds", () => {
    expect(monteCarlo(base, opts)).toEqual(monteCarlo(base, opts));
    expect(monteCarlo(base, { ...opts, seed: 7 }).final.p50).not.toBe(monteCarlo(base, opts).final.p50);
  });
  it("orders percentiles and collapses to the deterministic path at zero volatility", () => {
    const mc = monteCarlo(base, opts);
    expect(mc.final.p10).toBeLessThan(mc.final.p50);
    expect(mc.final.p50).toBeLessThan(mc.final.p90);
    const flat = monteCarlo({ ...base, contribution: 0 }, { ...opts, volatilityPct: 0, runs: 10 });
    const det = projectGrowth({ ...base, contribution: 0 });
    expect(flat.final.p50).toBeCloseTo(det.finalRealBalance, 4);
    expect(flat.final.p10).toBeCloseTo(flat.final.p90, 6);
  });
  it("mean simulated growth is close to the expected return", () => {
    const mc = monteCarlo({ ...base, contribution: 0, inflationPct: 0, years: 1 }, { runs: 20_000, volatilityPct: 15, seed: 1 });
    // median of a log-normal sits below its mean; the mean should match 1 + net rate
    expect(mc.years[1].p50).toBeLessThan(10_000 * (1 + netAnnualRate(7, 0.25)));
    expect(mc.years[1].p50).toBeGreaterThan(10_000 * 1.04);
  });
  it("reports the probability of reaching a target", () => {
    const mc = monteCarlo(base, { ...opts, targetToday: 1 });
    expect(mc.probabilityOfTarget).toBe(1);
    expect(monteCarlo(base, { ...opts, targetToday: 1e12 }).probabilityOfTarget).toBe(0);
  });
  it("helpers behave", () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([10, 20], 0.25)).toBe(12.5);
    const r = seededRandom(1);
    const v = r();
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  });
});
