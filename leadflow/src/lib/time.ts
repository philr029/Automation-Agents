/**
 * Time-zone arithmetic without a dependency. Timestamps are stored in UTC; anything a person schedules or
 * reads as "a day" or "working hours" is worked out in the organisation's zone (Europe/London by default),
 * so British Summer Time is handled by the platform's time-zone database rather than by fixed offsets.
 */
export const DEFAULT_TZ = "Europe/London";

const fmtCache = new Map<string, Intl.DateTimeFormat>();
const formatter = (tz: string) => {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" }); fmtCache.set(tz, f); }
  return f;
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number; /** 0 = Sunday */ weekday: number; /** YYYY-MM-DD in the zone */ dayKey: string };

export function zonedParts(d: Date, tz = DEFAULT_TZ): ZonedParts {
  const p = Object.fromEntries(formatter(tz).formatToParts(d).map((x) => [x.type, x.value]));
  const year = Number(p.year), month = Number(p.month), day = Number(p.day);
  return { year, month, day, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second), weekday: WEEKDAYS.indexOf(p.weekday), dayKey: `${p.year}-${p.month}-${p.day}` };
}

/** Minutes the zone is ahead of UTC at that instant (60 during British Summer Time). */
export function offsetMinutes(d: Date, tz = DEFAULT_TZ): number {
  const p = zonedParts(d, tz);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** The instant at which the zone's wall clock shows the given local date and time. */
export function zonedToUtc(dayKey: string, hour = 0, minute = 0, tz = DEFAULT_TZ): Date {
  const [y, m, d] = dayKey.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  // Two passes settle the offset on either side of a clock change.
  let t = wall - offsetMinutes(new Date(wall), tz) * 60000;
  t = wall - offsetMinutes(new Date(t), tz) * 60000;
  return new Date(t);
}

export const addDays = (dayKey: string, n: number) => { const [y, m, d] = dayKey.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const localDay = (d: Date, tz = DEFAULT_TZ) => zonedParts(d, tz).dayKey;
/** Start and end (exclusive) of a local calendar day as UTC instants. A day is 23 or 25 hours long when the clocks change. */
export const dayBounds = (dayKey: string, tz = DEFAULT_TZ) => ({ from: zonedToUtc(dayKey, 0, 0, tz), to: zonedToUtc(addDays(dayKey, 1), 0, 0, tz) });
/** "2026-11-18 10:00" in the zone, for display. */
export function fmtLocal(d?: Date | string | null, tz = DEFAULT_TZ): string {
  if (!d) return "—";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "—";
  const p = zonedParts(x, tz), pad = (n: number) => String(n).padStart(2, "0");
  return `${p.dayKey} ${pad(p.hour)}:${pad(p.minute)}`;
}
