/**
 * Investment return measures. Each returns null when there is not enough data
 * to produce a meaningful figure, so the UI can say so instead of guessing.
 */

import { daysBetween, type ISODate } from "../dates";

export interface DatedAmount {
  date: ISODate;
  amount: number;
}

/**
 * Money-weighted return (XIRR): the annualised rate at which the cash flows
 * net to zero. Convention: money paid IN to the investment is negative, money
 * taken out (and the closing value) is positive.
 */
export function xirr(flows: DatedAmount[]): number | null {
  const cf = flows.filter((f) => f.amount !== 0).sort((a, b) => a.date.localeCompare(b.date));
  if (cf.length < 2) return null;
  if (!cf.some((f) => f.amount > 0) || !cf.some((f) => f.amount < 0)) return null;
  const t0 = cf[0].date;
  if (daysBetween(t0, cf[cf.length - 1].date) < 1) return null;
  const npv = (rate: number) => cf.reduce((acc, f) => acc + f.amount / Math.pow(1 + rate, daysBetween(t0, f.date) / 365), 0);

  // Bisection on a bracket: robust where Newton's method diverges.
  let lo = -0.9999;
  let hi = 10;
  let fLo = npv(lo);
  let fHi = npv(hi);
  if (Number.isNaN(fLo) || Number.isNaN(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7 || hi - lo < 1e-10) return mid;
    if (fLo * fMid < 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

export interface TwrResult {
  /** Cumulative return over the whole period, as a ratio. */
  cumulative: number;
  /** Annualised; null when the period is shorter than 30 days. */
  annualised: number | null;
  periods: number;
  from: ISODate;
  to: ISODate;
}

/**
 * Time-weighted return by linking the periods between valuations.
 *
 * `flows` are external contributions (+) and withdrawals (−). Each flow is
 * treated as arriving at the END of the valuation period it falls in, so a
 * period's return is (V_end − net flows) / V_start − 1. This is exact when a
 * valuation is recorded on each flow date and an approximation otherwise; the
 * more often valuations are recorded, the closer it gets.
 */
export function timeWeightedReturn(valuations: DatedAmount[], flows: DatedAmount[]): TwrResult | null {
  const vals = valuations.slice().sort((a, b) => a.date.localeCompare(b.date));
  if (vals.length < 2) return null;
  let factor = 1;
  let periods = 0;
  for (let i = 1; i < vals.length; i++) {
    const start = vals[i - 1];
    const end = vals[i];
    if (start.amount <= 0) continue;
    const net = flows
      .filter((f) => f.date > start.date && f.date <= end.date)
      .reduce((acc, f) => acc + f.amount, 0);
    factor *= (end.amount - net) / start.amount;
    periods++;
  }
  if (periods === 0) return null;
  const from = vals[0].date;
  const to = vals[vals.length - 1].date;
  const days = daysBetween(from, to);
  return {
    cumulative: factor - 1,
    annualised: days >= 30 && factor > 0 ? Math.pow(factor, 365 / days) - 1 : null,
    periods,
    from,
    to,
  };
}
