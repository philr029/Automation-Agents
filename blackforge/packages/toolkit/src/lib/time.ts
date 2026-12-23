import { ToolInputError } from "../types";
export function assertZone(tz: string, field?: string): string {
  try { return new Intl.DateTimeFormat("en-GB", { timeZone: tz }).resolvedOptions().timeZone; }
  catch { throw new ToolInputError(`"${tz}" is not a known time zone. Use an IANA name such as Europe/London, Asia/Bangkok or UTC.`, field); }
}
const fmts = new Map<string, Intl.DateTimeFormat>();
/** Minutes east of UTC for a zone at an instant (fractional for historic offsets). */
export function offsetAt(ms: number, tz: string): number {
  let f = fmts.get(tz);
  if (!f) fmts.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", era: "short", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  const y = p.era === "BC" ? 1 - +p.year : +p.year;
  const d = new Date(0); d.setUTCFullYear(y, +p.month - 1, +p.day); d.setUTCHours(+p.hour, +p.minute, +p.second);
  return (d.getTime() - Math.floor(ms / 1000) * 1000) / 60000;
}
export const fmtOffset = (m: number) => `${m < 0 ? "-" : "+"}${String(Math.floor(Math.abs(m) / 60)).padStart(2, "0")}:${String(Math.floor(Math.abs(m) % 60)).padStart(2, "0")}`;
export const inZone = (ms: number, tz: string) => { const o = offsetAt(ms, tz); return new Date(ms + o * 60000).toISOString().slice(0, 19) + fmtOffset(o); };
/** Wall-clock time in a zone to UTC, reporting daylight-saving gaps and repeats. */
export function wallToUtc(wall: number, tz: string): { ms: number; state: "ok" | "gap" | "ambiguous"; other?: number } {
  const offs = [...new Set([offsetAt(wall - 864e5, tz), offsetAt(wall + 864e5, tz)])];
  const hits = offs.map((o) => wall - o * 60000).filter((t) => t + offsetAt(t, tz) * 60000 === wall).sort((a, b) => a - b);
  if (hits.length === 2) return { ms: hits[0], state: "ambiguous", other: hits[1] };
  if (hits.length === 1) return { ms: hits[0], state: "ok" };
  return { ms: wall - offs[0] * 60000, state: "gap" };
}
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export interface TimeOpts { zone: string; year: number; dayFirst: boolean }
export const defaultTime: TimeOpts = { zone: "UTC", year: 1970, dayFirst: true };
function build(y: number, mo: number, d: number, h: number, mi: number, s: number, frac: string | undefined, z: string | undefined, o: TimeOpts): number | null {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s, frac ? Math.floor(+`0.${frac}` * 1000) : 0), c = new Date(wall);
  if (c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d || h > 23 || mi > 59 || s > 60) return null;
  if (!z) return wallToUtc(wall, o.zone).ms;
  if (/^(z|gmt|utc|ut)$/i.test(z)) return wall;
  const m = /^([+-])(\d\d):?(\d\d)$/.exec(z);
  return m ? wall - (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) * 60000 : null;
}
const Z = "\\s*(Z|UTC|GMT|[+-]\\d\\d:?\\d\\d)?";
const T = "(\\d{1,2}):(\\d\\d)(?::(\\d\\d)(?:[.,](\\d+))?)?";
const ISO = new RegExp(`(\\d{4})[-/](\\d\\d)[-/](\\d\\d)(?:[T ]${T}${Z})?(?![\\d])`, "i");
const CLF = new RegExp(`(\\d{1,2})/([A-Za-z]{3})/(\\d{4}):${T}${Z}`);
const RFC = new RegExp(`(?:[A-Za-z]{3},\\s+)?(\\d{1,2}) ([A-Za-z]{3})[a-z]* (\\d{4}),? ${T}${Z}`);
const SYS = new RegExp(`\\b([A-Z][a-z]{2}) {1,2}(\\d{1,2}) ${T}(?![\\d])`);
const DMY = new RegExp(`\\b(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}),? ${T}(?:\\s*(AM|PM))?${Z}`, "i");
const EPOCH = /(?:^|[^\d.])(1\d{9})(?:\.(\d{1,9})|(\d{3})|(\d{6}))?(?![\d.])/;
/** Finds the first timestamp in a line. Returns UTC milliseconds and the matched text. */
export function findTime(s: string, o: TimeOpts = defaultTime): { ms: number; raw: string; index: number; format: string } | null {
  const mon = (x: string) => MON.indexOf(x.slice(0, 3).toLowerCase()) + 1;
  const tries: [string, RegExp, (m: RegExpExecArray) => number | null][] = [
    ["ISO 8601", ISO, (m) => build(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), m[7], m[8], o)],
    ["Web server", CLF, (m) => build(+m[3], mon(m[2]), +m[1], +m[4], +m[5], +(m[6] ?? 0), m[7], m[8], o)],
    ["RFC 5322", RFC, (m) => build(+m[3], mon(m[2]), +m[1], +m[4], +m[5], +(m[6] ?? 0), m[7], m[8], o)],
    ["Day/month/year", DMY, (m) => { let h = +m[4]; if (m[8]) { if (h > 12) return null; h = (h % 12) + (/pm/i.test(m[8]) ? 12 : 0); } const [d, mo] = o.dayFirst ? [+m[1], +m[2]] : [+m[2], +m[1]]; return build(+m[3], mo, d, h, +m[5], +(m[6] ?? 0), m[7], m[9], o); }],
    ["Syslog (no year)", SYS, (m) => (mon(m[1]) ? build(o.year, mon(m[1]), +m[2], +m[3], +m[4], +(m[5] ?? 0), m[6], undefined, o) : null)],
    ["Unix time", EPOCH, (m) => +m[1] * 1000 + (m[2] ? Math.floor(+`0.${m[2]}` * 1000) : m[3] ? +m[3] : m[4] ? Math.floor(+m[4] / 1000) : 0)],
  ];
  let best: { ms: number; raw: string; index: number; format: string } | null = null;
  for (const [format, re, f] of tries) {
    const m = re.exec(s); if (!m || (best && m.index >= best.index)) continue;
    const ms = f(m); if (ms === null || !Number.isFinite(ms)) continue;
    const lead = m[0].match(/^[^\w]/) && format === "Unix time" ? 1 : 0;
    best = { ms, raw: m[0].slice(lead).trim(), index: m.index + lead, format };
  }
  return best;
}
export const iso = (ms: number) => new Date(ms).toISOString();
export function duration(ms: number): string {
  const neg = ms < 0; let s = Math.abs(ms) / 1000;
  const p: string[] = [];
  for (const [n, u] of [[86400, "d"], [3600, "h"], [60, "min"]] as const) { const q = Math.floor(s / n); if (q) p.push(`${q} ${u}`); s -= q * n; }
  if (!p.length || (s >= 1 && p.length < 3)) p.push(`${+s.toFixed(p.length ? 0 : 3)} s`);
  return (neg ? "-" : "") + p.join(" ");
}
/** Counts events into at most `max` equal buckets. */
export function histogram(times: number[], max = 40): { x: string; y: number }[] {
  if (times.length < 2) return [];
  let lo = Infinity, hi = -Infinity;
  for (const t of times) { if (t < lo) lo = t; if (t > hi) hi = t; }
  if (hi === lo) return [];
  const steps = [1e3, 5e3, 15e3, 6e4, 3e5, 9e5, 36e5, 216e5, 864e5, 6048e5, 2592e6];
  const step = steps.find((x) => (hi - lo) / x < max) ?? Math.ceil((hi - lo) / (max - 1));
  const base = Math.floor(lo / step) * step, n = Math.floor((hi - base) / step) + 1;
  const c = new Array<number>(n).fill(0);
  for (const t of times) c[Math.floor((t - base) / step)]++;
  return c.map((y, i) => ({ x: iso(base + i * step), y }));
}
