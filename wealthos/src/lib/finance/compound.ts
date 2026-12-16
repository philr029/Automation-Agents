/**
 * Compound growth and wealth projection engine.
 *
 * Everything here is a pure, deterministic function of its inputs. Outputs are
 * PROJECTIONS built on stated assumptions, never forecasts or guarantees.
 *
 * Conventions (also documented in docs/CALCULATIONS.md):
 *  - Time steps are months. The net annual rate is (1 + return) × (1 − fee) − 1
 *    and the monthly rate is its 12th root, so twelve steps compound to exactly
 *    the annual figure.
 *  - Contributions are paid at the END of each month (ordinary annuity).
 *  - Weekly contributions are converted to a monthly equivalent of × 52 / 12.
 *  - Contributions step up once a year, on each anniversary of the start.
 *  - One-off deposits land at the end of the given month (month 0 = today).
 *  - "Real" values divide by (1 + inflation)^years: today's purchasing power.
 */

export interface OneOffDeposit {
  /** Months from the start. 0 adds to the starting balance. */
  month: number;
  amount: number;
}

export interface ProjectionInput {
  startBalance: number;
  contribution: number;
  contributionFrequency: "weekly" | "monthly";
  /** Expected nominal annual return before fees, percent (7 = 7%). */
  annualReturnPct: number;
  inflationPct: number;
  /** Total annual fees, percent of assets (platform + fund charges). */
  feePct: number;
  /** Yearly step-up applied to contributions, percent. */
  annualContributionIncreasePct: number;
  years: number;
  oneOffDeposits?: OneOffDeposit[];
  currentAge?: number;
  retirementAge?: number;
}

export interface ProjectionYear {
  year: number;
  age: number | null;
  /** Nominal balance at the end of the year. */
  balance: number;
  /** Balance in today's money. */
  realBalance: number;
  /** Starting balance plus everything paid in so far. */
  contributions: number;
  /** balance − contributions. */
  growth: number;
}

export interface ProjectionResult {
  years: ProjectionYear[];
  finalBalance: number;
  finalRealBalance: number;
  totalContributions: number;
  totalGrowth: number;
  netAnnualRatePct: number;
}

export const netAnnualRate = (annualReturnPct: number, feePct: number): number =>
  (1 + annualReturnPct / 100) * (1 - feePct / 100) - 1;

export const monthlyRate = (annualRate: number): number => Math.pow(1 + annualRate, 1 / 12) - 1;

export const monthlyContribution = (amount: number, frequency: "weekly" | "monthly"): number =>
  frequency === "weekly" ? (amount * 52) / 12 : amount;

/**
 * Closed-form future value, used to cross-check the stepped engine in tests.
 * FV = P(1+i)^n + C × ((1+i)^n − 1) / i, payments at period end.
 */
export const futureValue = (principal: number, payment: number, ratePerPeriod: number, periods: number): number => {
  if (ratePerPeriod === 0) return principal + payment * periods;
  const g = Math.pow(1 + ratePerPeriod, periods);
  return principal * g + (payment * (g - 1)) / ratePerPeriod;
};

export function projectGrowth(input: ProjectionInput): ProjectionResult {
  const years = Math.max(0, Math.floor(input.years));
  const net = netAnnualRate(input.annualReturnPct, input.feePct);
  const i = monthlyRate(net);
  const inflation = input.inflationPct / 100;
  const stepUp = input.annualContributionIncreasePct / 100;
  const deposits = new Map<number, number>();
  for (const d of input.oneOffDeposits ?? []) {
    if (d.amount && d.month >= 0) deposits.set(Math.floor(d.month), (deposits.get(Math.floor(d.month)) ?? 0) + d.amount);
  }

  let balance = input.startBalance + (deposits.get(0) ?? 0);
  let contributed = balance;
  let monthly = monthlyContribution(input.contribution, input.contributionFrequency);
  const rows: ProjectionYear[] = [
    {
      year: 0,
      age: input.currentAge ?? null,
      balance,
      realBalance: balance,
      contributions: contributed,
      growth: 0,
    },
  ];

  for (let y = 1; y <= years; y++) {
    for (let m = 1; m <= 12; m++) {
      const month = (y - 1) * 12 + m;
      const extra = deposits.get(month) ?? 0;
      balance = balance * (1 + i) + monthly + extra;
      contributed += monthly + extra;
    }
    rows.push({
      year: y,
      age: input.currentAge != null ? input.currentAge + y : null,
      balance,
      realBalance: balance / Math.pow(1 + inflation, y),
      contributions: contributed,
      growth: balance - contributed,
    });
    monthly *= 1 + stepUp;
  }

  const last = rows[rows.length - 1];
  return {
    years: rows,
    finalBalance: last.balance,
    finalRealBalance: last.realBalance,
    totalContributions: last.contributions,
    totalGrowth: last.growth,
    netAnnualRatePct: net * 100,
  };
}

export interface Milestone {
  label: string;
  age: number;
  yearsAway: number;
  balance: number;
  realBalance: number;
  contributions: number;
}

/** Projected wealth at ages 30/40/50/60 and retirement, where still ahead and in range. */
export function milestones(result: ProjectionResult, currentAge: number, retirementAge: number): Milestone[] {
  const targets = [...new Set([30, 40, 50, 60, retirementAge])].sort((a, b) => a - b);
  const out: Milestone[] = [];
  for (const age of targets) {
    const row = result.years[age - currentAge];
    if (age <= currentAge || !row) continue;
    out.push({
      label: age === retirementAge ? `Retirement (${age})` : `Age ${age}`,
      age,
      yearsAway: age - currentAge,
      balance: row.balance,
      realBalance: row.realBalance,
      contributions: row.contributions,
    });
  }
  return out;
}

export type ScenarioKey = "conservative" | "moderate" | "optimistic";

export interface ScenarioSpread {
  /** Percentage points subtracted from the expected return. */
  conservativeDeltaPct: number;
  /** Percentage points added to the expected return. */
  optimisticDeltaPct: number;
}

export const DEFAULT_SPREAD: ScenarioSpread = { conservativeDeltaPct: 2, optimisticDeltaPct: 2 };

/**
 * Three scenarios that differ only in the return assumption. The spread is an
 * illustrative sensitivity band, not a statistical confidence interval.
 */
export function scenarios(
  input: ProjectionInput,
  spread: ScenarioSpread = DEFAULT_SPREAD,
): Record<ScenarioKey, ProjectionResult> {
  return {
    conservative: projectGrowth({ ...input, annualReturnPct: input.annualReturnPct - spread.conservativeDeltaPct }),
    moderate: projectGrowth(input),
    optimistic: projectGrowth({ ...input, annualReturnPct: input.annualReturnPct + spread.optimisticDeltaPct }),
  };
}

export interface FiEstimate {
  /** Pot needed in today's money: annual spending ÷ withdrawal rate. */
  targetToday: number;
  /** First projected year in which the real balance reaches the target, or null. */
  yearsToFi: number | null;
  ageAtFi: number | null;
}

/**
 * Financial independence estimate using a fixed withdrawal rate (the "4% rule"
 * family). A planning heuristic only: it ignores tax, State Pension, sequence
 * of returns and changing spending.
 */
export function financialIndependence(
  result: ProjectionResult,
  annualSpendingToday: number,
  withdrawalRatePct: number,
): FiEstimate {
  const targetToday = withdrawalRatePct > 0 ? annualSpendingToday / (withdrawalRatePct / 100) : Infinity;
  const hit = result.years.find((r) => r.realBalance >= targetToday);
  return {
    targetToday,
    yearsToFi: hit ? hit.year : null,
    ageAtFi: hit ? hit.age : null,
  };
}

/** Months until `target` is reached; null if not reachable within 100 years. */
export function monthsToTarget(current: number, monthly: number, annualReturnPct: number, target: number): number | null {
  if (current >= target) return 0;
  const i = monthlyRate(annualReturnPct / 100);
  let balance = current;
  for (let m = 1; m <= 1200; m++) {
    balance = balance * (1 + i) + monthly;
    if (balance >= target - 1e-6) return m;
  }
  return null;
}

/** Level monthly payment needed to reach `target` in `months`. */
export function requiredMonthly(current: number, target: number, months: number, annualReturnPct: number): number {
  if (months <= 0) return Math.max(0, target - current);
  const i = monthlyRate(annualReturnPct / 100);
  const g = Math.pow(1 + i, months);
  const need = target - current * g;
  if (need <= 0) return 0;
  return i === 0 ? need / months : (need * i) / (g - 1);
}
