/**
 * Money and number helpers. GBP and UK formats are the defaults.
 * Amounts are plain numbers in pounds; round at the boundaries with round2.
 */

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

const gbp0 = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const gbp2 = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: 2 });
const gbpCompact = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  notation: "compact",
  maximumFractionDigits: 1,
});

/** £1,234 — whole pounds, for headline figures. */
export const formatGBP = (n: number): string => gbp0.format(Number.isFinite(n) ? n : 0);
/** £1,234.56 — pence, for transactions. */
export const formatGBP2 = (n: number): string => gbp2.format(Number.isFinite(n) ? n : 0);
/** £1.2M — for chart axes. */
export const formatGBPCompact = (n: number): string => gbpCompact.format(Number.isFinite(n) ? n : 0);

export const formatSignedGBP = (n: number): string => (n > 0 ? "+" : n < 0 ? "−" : "") + formatGBP(Math.abs(n));

/** Takes a ratio (0.125) and returns "12.5%". */
export const formatPct = (ratio: number, digits = 1): string =>
  Number.isFinite(ratio) ? `${(ratio * 100).toFixed(digits)}%` : "—";

export const formatSignedPct = (ratio: number, digits = 1): string =>
  Number.isFinite(ratio) ? `${ratio > 0 ? "+" : ratio < 0 ? "−" : ""}${Math.abs(ratio * 100).toFixed(digits)}%` : "—";

export const safeDiv = (a: number, b: number): number => (b === 0 ? 0 : a / b);
