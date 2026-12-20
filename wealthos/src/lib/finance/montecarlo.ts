/**
 * Monte Carlo wealth simulation.
 *
 * Documented assumptions:
 *  - Annual returns are independent and log-normally distributed: each year's
 *    growth factor is exp(N(mu, sigma)), with mu and sigma chosen so that the
 *    arithmetic mean return equals the expected net return and its standard
 *    deviation equals the stated volatility.
 *  - No fat tails, no autocorrelation, no regime changes. Real markets have all
 *    three, so the true range of outcomes is wider than shown.
 *  - Contributions follow the same rules as the deterministic engine and are
 *    spread evenly through the year (half a year's growth on average).
 *  - Inflation is constant.
 *  - A seeded generator makes every run reproducible: same inputs, same output.
 */

import { monthlyContribution, netAnnualRate, type ProjectionInput } from "./compound";

/** mulberry32: small, fast, deterministic PRNG. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box–Muller. */
export function normal(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export interface MonteCarloOptions {
  runs: number;
  /** Annual standard deviation of returns, percent (15 = 15%). */
  volatilityPct: number;
  seed: number;
  /** Optional real-terms target; the share of runs ending above it is reported. */
  targetToday?: number;
}

export interface MonteCarloYear {
  year: number;
  age: number | null;
  p10: number;
  p50: number;
  p90: number;
}

export interface MonteCarloResult {
  /** Real (inflation-adjusted) percentile bands per year. */
  years: MonteCarloYear[];
  runs: number;
  final: { p10: number; p50: number; p90: number };
  probabilityOfTarget: number | null;
}

export const percentile = (sorted: number[], p: number): number => {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
};

export function monteCarlo(input: ProjectionInput, opts: MonteCarloOptions): MonteCarloResult {
  const years = Math.max(0, Math.floor(input.years));
  const runs = Math.min(Math.max(1, Math.floor(opts.runs)), 20_000);
  const mean = netAnnualRate(input.annualReturnPct, input.feePct);
  const sd = opts.volatilityPct / 100;
  // Log-normal parameters matching the arithmetic mean and standard deviation.
  const sigma2 = Math.log(1 + (sd * sd) / ((1 + mean) * (1 + mean)));
  const sigma = Math.sqrt(sigma2);
  const mu = Math.log(1 + mean) - sigma2 / 2;
  const inflation = input.inflationPct / 100;
  const stepUp = input.annualContributionIncreasePct / 100;
  const rand = seededRandom(opts.seed);

  const depositsByYear = new Map<number, number>();
  let start = input.startBalance;
  for (const d of input.oneOffDeposits ?? []) {
    if (d.month <= 0) start += d.amount;
    else {
      const y = Math.ceil(d.month / 12);
      depositsByYear.set(y, (depositsByYear.get(y) ?? 0) + d.amount);
    }
  }

  const byYear: number[][] = Array.from({ length: years + 1 }, () => []);
  for (let r = 0; r < runs; r++) {
    let balance = start;
    let annual = monthlyContribution(input.contribution, input.contributionFrequency) * 12;
    byYear[0].push(balance);
    for (let y = 1; y <= years; y++) {
      const factor = Math.exp(mu + sigma * normal(rand));
      balance = balance * factor + annual * Math.sqrt(factor) + (depositsByYear.get(y) ?? 0);
      byYear[y].push(balance / Math.pow(1 + inflation, y));
      annual *= 1 + stepUp;
    }
  }

  const rows = byYear.map((values, y) => {
    const s = values.slice().sort((a, b) => a - b);
    return {
      year: y,
      age: input.currentAge != null ? input.currentAge + y : null,
      p10: percentile(s, 0.1),
      p50: percentile(s, 0.5),
      p90: percentile(s, 0.9),
    };
  });
  const finals = byYear[years];
  const last = rows[rows.length - 1];
  return {
    years: rows,
    runs,
    final: { p10: last.p10, p50: last.p50, p90: last.p90 },
    probabilityOfTarget:
      opts.targetToday != null ? finals.filter((v) => v >= opts.targetToday!).length / finals.length : null,
  };
}
