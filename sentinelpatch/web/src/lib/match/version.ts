/** Compares product versions the way vendors write them. Returns null when a comparison would be a guess. */
type Part = number | string;
const PRE = /^(a|alpha|b|beta|rc|pre|preview|dev|nightly|canary)$/;
export function parseVersion(v: string): Part[] | null {
  const s = v.trim().toLowerCase().replace(/^v(?=\d)/, "").replace(/\s*\((x64|x86|arm64|64-bit|32-bit)\)$/, "").replace(/\s+(x64|x86|arm64)$/, "");
  if (!/^\d/.test(s) || !/^[0-9a-z.+_-]+$/.test(s) || s.length > 80) return null;
  return s.split("+")[0]!.match(/\d+|[a-z]+/g)!.map((p) => (/^\d/.test(p) ? Number(p) : p));
}
const year = (p: Part | undefined) => typeof p === "number" && p >= 1990 && p <= 2099;
export function compareVersions(a: string, b: string): number | null {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  // "2021-005" is the name of a security update, not a version that 14.3 can be older than.
  if (year(x[0]) !== year(y[0]) && x[0] !== 0 && y[0] !== 0) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? 0, q = y[i] ?? 0;
    if (p === q) continue;
    if (typeof p === "number" && typeof q === "number") return p < q ? -1 : 1;
    // A pre-release comes before the release. A letter such as 1.0.2k comes after it.
    if (typeof p === "string" && typeof q === "string") return PRE.test(p) !== PRE.test(q) ? (PRE.test(p) ? -1 : 1) : p < q ? -1 : 1;
    return typeof p === "string" ? (PRE.test(p) ? -1 : 1) : PRE.test(q as string) ? 1 : -1;
  }
  return 0;
}
export const major = (v: string) => { const p = parseVersion(v)?.[0]; return typeof p === "number" ? p : null; };
export const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
