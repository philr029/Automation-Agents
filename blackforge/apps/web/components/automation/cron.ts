/** Five-field cron: reading, writing and previewing. The API validates the expression again and works out the real next run. */
export interface Plan { every: "minutes" | "hourly" | "hours" | "daily" | "weekly" | "monthly" | "custom"; step: number; minute: number; hour: number; days: number[]; date: number }
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK = [1, 2, 3, 4, 5, 6, 0], MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], SHORT = DAYS.map((d) => d.slice(0, 3).toLowerCase());
export const BLANK: Plan = { every: "daily", step: 6, minute: 30, hour: 7, days: [1, 2, 3, 4, 5], date: 1 };

function field(text: string, min: number, max: number, names: string[] = [], base = 0): number[] | null {
  const out = new Set<number>(), value = (s: string) => { const i = names.indexOf(s.toLowerCase()); return i >= 0 ? i + base : /^\d{1,2}$/.test(s) ? Number(s) : NaN; };
  for (const part of text.split(",")) {
    const m = /^(\*|[a-z0-9]+)(?:-([a-z0-9]+))?(?:\/(\d{1,2}))?$/i.exec(part); if (!m) return null;
    const step = m[3] ? Number(m[3]) : 1; if (!step || (m[1] === "*" && m[2])) return null;
    const from = m[1] === "*" ? min : value(m[1]), to = m[1] === "*" ? max : m[2] ? value(m[2]) : m[3] ? max : from;
    if (!(from >= min && to <= max && from <= to)) return null;
    for (let i = from; i <= to; i += step) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}
export function parse(cron: string) {
  const f = cron.trim().split(/\s+/); if (f.length !== 5) return null;
  const minute = field(f[0], 0, 59), hour = field(f[1], 0, 23), date = field(f[2], 1, 31), month = field(f[3], 1, 12, MONTHS, 1), dow = field(f[4], 0, 7, SHORT);
  if (!minute || !hour || !date || !month || !dow) return null;
  return { minute, hour, date, month, dow: [...new Set(dow.map((d) => d % 7))].sort(), anyDate: f[2] === "*", anyDow: f[4] === "*", f };
}
export function toCron(p: Plan): string {
  const days = p.days.length === 5 && [1, 2, 3, 4, 5].every((d) => p.days.includes(d)) ? "1-5" : WEEK.filter((d) => p.days.includes(d)).join(",") || "1";
  return { minutes: `*/${p.step} * * * *`, hourly: `${p.minute} * * * *`, hours: `${p.minute} */${p.step} * * *`, daily: `${p.minute} ${p.hour} * * *`, weekly: `${p.minute} ${p.hour} * * ${days}`, monthly: `${p.minute} ${p.hour} ${p.date} * *`, custom: "" }[p.every];
}
/** The builder's view of an expression, or "custom" when the builder cannot show it exactly. */
export function toPlan(cron: string): Plan {
  const p = parse(cron), custom = { ...BLANK, every: "custom" as const }; if (!p) return custom;
  const [mi, h, d, mo, w] = p.f, n = /^\d+$/;
  if (mo !== "*") return custom;
  if (/^\*\/(15|20|30)$/.test(mi) && h === "*" && d === "*" && w === "*") return { ...BLANK, every: "minutes", step: Number(mi.slice(2)) };
  if (!n.test(mi)) return custom;
  const at = { ...BLANK, minute: Number(mi), hour: n.test(h) ? Number(h) : BLANK.hour };
  if (h === "*" && d === "*" && w === "*") return { ...at, every: "hourly" };
  if (/^\*\/(2|3|4|6|8|12)$/.test(h) && d === "*" && w === "*") return { ...at, every: "hours", step: Number(h.slice(2)) };
  if (!n.test(h)) return custom;
  if (d === "*" && w === "*") return { ...at, every: "daily" };
  if (d === "*") return { ...at, every: "weekly", days: p.dow };
  if (n.test(d) && w === "*") return { ...at, every: "monthly", date: Number(d) };
  return custom;
}
const clock = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
const list = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
export function describe(cron: string): string {
  const p = toPlan(cron), t = clock(p.hour, p.minute);
  if (p.every === "minutes") return `Every ${p.step} minutes`;
  if (p.every === "hourly") return `Every hour at ${p.minute} minutes past`;
  if (p.every === "hours") return `Every ${p.step} hours from ${clock(0, p.minute)}`;
  if (p.every === "daily") return `Every day at ${t}`;
  if (p.every === "weekly") return p.days.length === 5 && !p.days.includes(0) && !p.days.includes(6) ? `Weekdays at ${t}` : p.days.length === 7 ? `Every day at ${t}` : `${list(WEEK.filter((d) => p.days.includes(d)).map((d) => DAYS[d]))} at ${t}`;
  if (p.every === "monthly") return `The ${ordinal(p.date)} of each month at ${t}`;
  return `Custom: ${cron}`;
}
const zones = new Map<string, Intl.DateTimeFormat>();
function wall(at: number, tz: string): number {
  let f = zones.get(tz); if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }); zones.set(tz, f); }
  const v = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)])); return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute);
}
export const validZone = (tz: string) => { try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return !!tz; } catch { return false; } };
/** Moments with this clock time: usually one, two when clocks go back, and the end of the gap when they go forward. The server does the same. */
function instants(want: number, tz: string): number[] {
  const before = want - (wall(want - 86400_000, tz) - (want - 86400_000)), after = want - (wall(want + 86400_000, tz) - (want + 86400_000));
  if (before === after && wall(before, tz) === want) return [before];
  const real = [...new Set([before, after])].filter((t) => wall(t, tz) === want).sort((a, b) => a - b); if (real.length) return real;
  let t = Math.max(before, after); for (let i = 0; i < 180 && wall(t - 60_000, tz) > want; i++) t -= 60_000; return [t];
}
/** Upcoming runs in the schedule's own time zone, so 08:00 stays 08:00 when the clocks change. */
export function upcoming(cron: string, tz: string, count = 3, from = Date.now()): Date[] {
  const p = parse(cron); if (!p || !validZone(tz)) return [];
  const out: Date[] = [], start = wall(from, tz), day0 = start - (start % 86400_000);
  for (let i = 0; i < 366 * 9 && out.length < count; i++) {
    const day = new Date(day0 + i * 86400_000), date = p.date.includes(day.getUTCDate()), dow = p.dow.includes(day.getUTCDay());
    // When both the date and the weekday are limited, cron runs on either.
    if (!p.month.includes(day.getUTCMonth() + 1) || !(p.anyDate || p.anyDow ? date && dow : date || dow)) continue;
    for (const h of p.hour) for (const m of p.minute) {
      for (const at of instants(+day + h * 3600_000 + m * 60_000, tz)) if (out.length < count && at > from && at > +(out.at(-1) ?? 0)) out.push(new Date(at));
    }
  }
  return out;
}
export function cronProblem(cron: string, tz: string): string | undefined {
  if (cron.trim().split(/\s+/).length !== 5) return "Use five fields: minute, hour, day of month, month, day of week.";
  if (!parse(cron)) return "One of the fields is not valid. Use numbers, *, ranges like 1-5, lists like 1,3 and steps like */6.";
  if (!validZone(tz)) return undefined;
  const runs = upcoming(cron, tz, 8); if (!runs.length) return "This never runs. Check the day and month.";
  return runs.some((r, i) => i > 0 && +r - +runs[i - 1] < 900_000) ? "Schedules can run at most every 15 minutes." : undefined;
}
