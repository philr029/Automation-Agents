/**
 * Date helpers. Dates are ISO strings (YYYY-MM-DD) everywhere in the data
 * layer and are handled in UTC so results do not depend on the server's zone.
 */

export type ISODate = string;

export const toISO = (d: Date): ISODate => d.toISOString().slice(0, 10);
export const parseISO = (s: ISODate): Date => new Date(`${s.slice(0, 10)}T00:00:00Z`);
export const todayISO = (now: Date = new Date()): ISODate => toISO(now);

export const addDays = (s: ISODate, days: number): ISODate => {
  const d = parseISO(s);
  d.setUTCDate(d.getUTCDate() + days);
  return toISO(d);
};

/** Adds calendar months, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export const addMonths = (s: ISODate, months: number): ISODate => {
  const d = parseISO(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toISO(d);
};

export const daysBetween = (a: ISODate, b: ISODate): number =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);

export const monthKey = (s: ISODate): string => s.slice(0, 7);

/** The last n month keys ending with the month of `end`, oldest first. */
export const lastMonthKeys = (end: ISODate, n: number): string[] => {
  const first = `${monthKey(end)}-01`;
  return Array.from({ length: n }, (_, i) => monthKey(addMonths(first, i - (n - 1))));
};

const ukDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const ukMonth = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const ukMonthLong = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** 5 Apr 2026 */
export const formatDate = (s: ISODate | null | undefined): string => (s ? ukDate.format(parseISO(s)) : "—");
/** Apr 26, from a YYYY-MM key or a full date. */
export const formatMonth = (key: string): string => ukMonth.format(parseISO(`${key.slice(0, 7)}-01`));
export const formatMonthLong = (key: string): string => ukMonthLong.format(parseISO(`${key.slice(0, 7)}-01`));

export const ageOn = (dob: ISODate, on: ISODate): number => {
  const b = parseISO(dob);
  const d = parseISO(on);
  let age = d.getUTCFullYear() - b.getUTCFullYear();
  if (d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())) age--;
  return age;
};

/** UK tax years run 6 April to 5 April. Returns e.g. "2026-27". */
export const taxYearOf = (s: ISODate): string => {
  const d = parseISO(s);
  const y = d.getUTCFullYear();
  const startsThisYear = d.getUTCMonth() > 3 || (d.getUTCMonth() === 3 && d.getUTCDate() >= 6);
  const start = startsThisYear ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
};

export const taxYearBounds = (taxYear: string): { start: ISODate; end: ISODate } => {
  const start = Number(taxYear.slice(0, 4));
  return { start: `${start}-04-06`, end: `${start + 1}-04-05` };
};

export type Frequency = "weekly" | "fortnightly" | "four_weekly" | "monthly" | "quarterly" | "annual";

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: "Weekly",
  fortnightly: "Fortnightly",
  four_weekly: "Every 4 weeks",
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
};

/** Occurrences per year, used to normalise any recurring amount. */
export const PER_YEAR: Record<Frequency, number> = {
  weekly: 52,
  fortnightly: 26,
  four_weekly: 13,
  monthly: 12,
  quarterly: 4,
  annual: 1,
};

export const toMonthly = (amount: number, f: Frequency): number => (amount * PER_YEAR[f]) / 12;
export const toAnnual = (amount: number, f: Frequency): number => amount * PER_YEAR[f];

export const nextOccurrence = (s: ISODate, f: Frequency): ISODate => {
  switch (f) {
    case "weekly":
      return addDays(s, 7);
    case "fortnightly":
      return addDays(s, 14);
    case "four_weekly":
      return addDays(s, 28);
    case "monthly":
      return addMonths(s, 1);
    case "quarterly":
      return addMonths(s, 3);
    case "annual":
      return addMonths(s, 12);
  }
};

/** Every occurrence from `anchor` (rolled forward) that falls in [from, to]. */
export const occurrencesBetween = (anchor: ISODate, f: Frequency, from: ISODate, to: ISODate): ISODate[] => {
  const out: ISODate[] = [];
  let d = anchor;
  let guard = 0;
  while (d < from && guard++ < 5000) d = nextOccurrence(d, f);
  while (d <= to && guard++ < 5000) {
    out.push(d);
    d = nextOccurrence(d, f);
  }
  return out;
};
