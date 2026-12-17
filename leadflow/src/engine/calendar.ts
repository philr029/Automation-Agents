import { addDays, DEFAULT_TZ, zonedParts, zonedToUtc } from "@/lib/time";

/** Working time for SLA clocks. Pure: no I/O and no hidden clock. */
export type BusinessCalendar = {
  timezone: string;
  /** 0 = Sunday … 6 = Saturday */
  workDays: number[];
  /** "HH:MM" local */
  start: string; end: string;
  /** Non-working dates, YYYY-MM-DD local (bank holidays, closures). */
  holidays: string[];
};
export const DEFAULT_CALENDAR: BusinessCalendar = { timezone: DEFAULT_TZ, workDays: [1, 2, 3, 4, 5], start: "09:00", end: "17:30", holidays: [] };

const hm = (s: string) => { const [h, m] = s.split(":").map(Number); return [h, m ?? 0] as const; };
const weekdayOf = (dayKey: string) => { const [y, m, d] = dayKey.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** The working window of one local day as UTC instants, or null when the day is not worked. */
export function workWindow(dayKey: string, cal: BusinessCalendar): { from: Date; to: Date } | null {
  if (!cal.workDays.includes(weekdayOf(dayKey)) || cal.holidays.includes(dayKey)) return null;
  const [sh, sm] = hm(cal.start), [eh, em] = hm(cal.end);
  const from = zonedToUtc(dayKey, sh, sm, cal.timezone), to = zonedToUtc(dayKey, eh, em, cal.timezone);
  return to > from ? { from, to } : null;
}
export const isWorkingTime = (d: Date, cal: BusinessCalendar) => { const w = workWindow(zonedParts(d, cal.timezone).dayKey, cal); return !!w && d >= w.from && d < w.to; };

const MAX_DAYS = 800;

/** The instant at which `minutes` of working time have elapsed since `from`. */
export function addBusinessMinutes(from: Date, minutes: number, cal: BusinessCalendar): Date {
  if (minutes <= 0) return new Date(from);
  let left = minutes * 60000, day = zonedParts(from, cal.timezone).dayKey;
  for (let i = 0; i < MAX_DAYS; i++, day = addDays(day, 1)) {
    const w = workWindow(day, cal);
    if (!w) continue;
    const begin = Math.max(w.from.getTime(), from.getTime());
    const avail = w.to.getTime() - begin;
    if (avail <= 0) continue;
    if (left <= avail) return new Date(begin + left);
    left -= avail;
  }
  throw new Error("Business calendar has no working time in the next 800 days");
}

/** Working minutes between two instants (0 when b is not after a). */
export function businessMinutesBetween(a: Date, b: Date, cal: BusinessCalendar): number {
  if (b <= a) return 0;
  let total = 0, day = zonedParts(a, cal.timezone).dayKey;
  const last = zonedParts(b, cal.timezone).dayKey;
  for (let i = 0; i < MAX_DAYS && day <= last; i++, day = addDays(day, 1)) {
    const w = workWindow(day, cal);
    if (!w) continue;
    const lo = Math.max(w.from.getTime(), a.getTime()), hi = Math.min(w.to.getTime(), b.getTime());
    if (hi > lo) total += hi - lo;
  }
  return Math.round(total / 60000);
}

/**
 * Accept bank holidays pasted by an administrator: either one date per line (YYYY-MM-DD or DD/MM/YYYY, anything
 * after the date is treated as a label) or the JSON published at gov.uk/bank-holidays.json, optionally for one division.
 */
export function parseHolidays(text: string, division = "england-and-wales"): { dates: string[]; rejected: string[] } {
  const dates = new Set<string>(), rejected: string[] = [];
  const add = (raw: string) => {
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/), uk = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    const key = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : uk ? `${uk[3]}-${uk[2].padStart(2, "0")}-${uk[1].padStart(2, "0")}` : null;
    if (key && !Number.isNaN(Date.parse(`${key}T00:00:00Z`)) && new Date(`${key}T00:00:00Z`).toISOString().slice(0, 10) === key) dates.add(key); else rejected.push(raw.slice(0, 40));
  };
  const t = text.trim();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t) as Record<string, { events?: { date?: string }[] }>;
      const events = (j[division] ?? Object.values(j)[0])?.events ?? [];
      for (const e of events) if (typeof e.date === "string") add(e.date);
    } catch { rejected.push("not valid JSON"); }
  } else for (const line of t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) add(line);
  return { dates: [...dates].sort(), rejected };
}
