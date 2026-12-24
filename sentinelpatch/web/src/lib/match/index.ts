import { identify, targetKeys } from "./catalogue";
import { compareVersions, key, major, parseVersion } from "./version";

export type VersionRow = { version?: string; status?: string; lessThan?: string; lessThanOrEqual?: string; hotpatch?: boolean };
export type AdvisoryProduct = { cve_id: string; source: string; vendor: string; product: string; vkey: string; pkey: string; platforms: string[]; versions: { rows: VersionRow[]; defaultStatus?: string }; published_at?: Date | string | null };
export type Installed = { name: string; version: string; publisher: string; source: string };
export type Os = { platform: string; name: string; build: string; arch: string; server: boolean };
export type Match = { cveId: string; softwareKey: string; softwareName: string; installed: string; product: string; range: string; fixed: string | null; confidence: "confirmed" | "potential"; reason: string; source: string };

/** Adobe publishes its long-term Acrobat line as 2020.x but installs it as 20.x. */
const fixRows = (vkey: string, rows: VersionRow[]) => { const f = (v?: string) => v?.replace(/^20(\d\d)\.(?=\d{3}\.)/, "$1."); return vkey === "adobe" ? rows.map((r) => ({ ...r, version: f(r.version), lessThan: f(r.lessThan), lessThanOrEqual: f(r.lessThanOrEqual) })) : rows; };
/** Sources that speak for the vendor: the CVE record written by the assigning organisation, and Microsoft's own guide. */
const VENDOR_SOURCES = new Set(["cve-cna", "msrc"]);
const ANY = /^(0|\*|-|n\/?a|unspecified|unknown|all|)$/i;
type Verdict = { state: "affected"; range: string; fixed: string | null; sure: boolean; why: string } | { state: "unaffected" } | { state: "incomparable"; range: string };

export function evaluate(installed: string, rows: VersionRow[], defaultStatus?: string): Verdict {
  if (!parseVersion(installed)) return { state: "incomparable", range: "any" };
  const lower = (r: VersionRow) => {
    const v = (r.version ?? "").trim();
    // Some publishers repeat the fixed version as the starting version. Read literally that range is empty; it means "everything before".
    return ANY.test(v) || v === r.lessThan ? null : v;
  };
  const within = (r: VersionRow): boolean | null => {
    const lo = lower(r), hi = r.lessThan ?? r.lessThanOrEqual;
    if (!hi) { if (lo === null) return null; const c = compareVersions(installed, lo); return c === null ? null : c === 0; }
    if (lo !== null) { const c = compareVersions(installed, lo); if (c === null) return null; if (c < 0) return false; }
    if (hi.trim() === "*") return true;
    const c = compareVersions(installed, hi);
    return c === null ? null : r.lessThan ? c < 0 : c <= 0;
  };
  const affected = rows.filter((r) => (r.status ?? "affected") === "affected"), fine = rows.filter((r) => r.status === "unaffected");
  if (fine.some((r) => within(r) === true)) return { state: "unaffected" };
  const text = (r: VersionRow) => (r.lessThan ? `${lower(r) ?? "all versions"} before ${r.lessThan}`.replace("all versions before", "before") : r.lessThanOrEqual ? `${lower(r) ? `${lower(r)} ` : ""}up to ${r.lessThanOrEqual}` : `${r.version}`);
  // Two release lines can be listed with no starting version (for example ESR 115 and ESR 128). Only the line this install belongs to applies.
  const open = affected.filter((r) => lower(r) === null && (r.lessThan || r.lessThanOrEqual) && parseVersion((r.lessThan ?? r.lessThanOrEqual)!));
  const mine = open.filter((r) => major((r.lessThan ?? r.lessThanOrEqual)!) === major(installed));
  const pool = open.length > 1 && mine.length ? affected.filter((r) => !open.includes(r) || mine.includes(r)) : affected;
  const hit = pool.find((r) => within(r) === true);
  if (hit) {
    const otherLine = open.length > 1 && !mine.length && open.includes(hit);
    return { state: "affected", range: text(hit), fixed: hit.lessThan && hit.lessThan !== "*" ? hit.lessThan : null, sure: !otherLine, why: otherLine ? "The advisory lists several release lines and none is the one installed." : "" };
  }
  const vague = affected.find((r) => within(r) === null && !(ANY.test(r.version ?? "") && !r.lessThan && !r.lessThanOrEqual));
  if (vague) return { state: "incomparable", range: text(vague) };
  if (!affected.length && fine.length && defaultStatus === "affected") return { state: "affected", range: "versions not listed as fixed", fixed: null, sure: false, why: "The advisory lists only the versions that are safe." };
  return { state: "unaffected" };
}

const archOk = (platforms: string[], arch: string) => !platforms.length || !platforms.some((p) => /x64|arm64|32-bit/i.test(p)) || platforms.some((p) => (arch === "arm64" ? /arm64/i : arch === "386" ? /32-bit/i : /x64/i).test(p));
/** Servers and ordinary computers share a build number but not their fixes, so each is only compared with its own products. */
const appliesToWindows = (os: Os, a: AdvisoryProduct) => a.vkey === "microsoft" && /^windows (server|1[0-9]|[78])/i.test(a.product) && /^windows server/i.test(a.product) === os.server && archOk(a.platforms, os.arch);
/** Microsoft fixes one problem in two builds: the ordinary update, and a "hotpatch" with a lower number for computers that update without restarting.
 *  Being under the higher number therefore proves nothing by itself. Returns every fixed build per CVE, and which known builds are hotpatches or ordinary updates, for the installed Windows build. */
function windowsFixes(os: Os, rows: AdvisoryProduct[]) {
  const build = os.build.split(".")[2];
  const fixes = new Map<string, Set<string>>(), hotpatches = new Set<string>(), usual = new Set<string>();
  for (const a of rows) if (VENDOR_SOURCES.has(a.source) && appliesToWindows(os, a)) for (const r of a.versions.rows) if (r.lessThan && r.lessThan.split(".")[2] === build) { (fixes.get(a.cve_id) ?? fixes.set(a.cve_id, new Set()).get(a.cve_id)!).add(r.lessThan); if (r.hotpatch) hotpatches.add(r.lessThan); else if (a.source === "msrc") usual.add(r.lessThan); }
  return { fixes, hotpatches, usual };
}
export function matchOs(os: Os, rows: AdvisoryProduct[]): Match[] {
  const { fixes, hotpatches, usual } = windowsFixes(os, os.platform === "windows" ? rows : []);
  const out = new Map<string, Match>(), add = (m: Match) => { const had = out.get(m.cveId); if (!had || (had.confidence === "potential" && m.confidence === "confirmed")) out.set(m.cveId, m); };
  for (const a of rows) {
    if (os.platform === "windows" && appliesToWindows(os, a)) {
      const build = os.build.split(".")[2];
      // Windows ranges are per build, so a range only counts when its upper bound is for the installed build.
      const rows = a.versions.rows.filter((r) => (r.lessThan ?? r.lessThanOrEqual ?? "").split(".")[2] === build);
      const v = rows.length ? evaluate(os.build, rows) : null;
      if (v?.state !== "affected") continue;
      const known = [...(fixes.get(a.cve_id) ?? [])].sort((x, y) => compareVersions(x, y) ?? 0), between = known.length > 1 && !usual.has(os.build) && (compareVersions(os.build, known[0]!) ?? -1) >= 0;
      if (between && hotpatches.has(os.build)) continue; // this exact build is a published hotpatch that already holds the fix
      const fixed = known.at(-1) ?? v.fixed;
      add({ cveId: a.cve_id, softwareKey: "os", softwareName: os.name, installed: os.build, product: a.product, range: v.range, fixed, confidence: VENDOR_SOURCES.has(a.source) && !between ? "confirmed" : "potential", reason: between ? `Microsoft fixed this in build ${known[0]} for computers that use hotpatching and in ${fixed} for the rest. Check which kind of update this computer uses.` : `Windows build ${os.build} is earlier than the fixed build ${fixed ?? "in the advisory"} published for ${a.product}.`, source: a.source });
    }
    if (os.platform === "macos" && a.vkey === "apple" && a.pkey === "macos") {
      const v = evaluate(os.build, a.versions.rows), sameLine = v.state === "affected" && major(v.fixed ?? "") === major(os.build);
      if (v.state === "affected") add({ cveId: a.cve_id, softwareKey: "os", softwareName: os.name, installed: os.build, product: "macOS", range: v.range, fixed: v.fixed, confidence: v.sure && sameLine && VENDOR_SOURCES.has(a.source) ? "confirmed" : "potential", reason: v.why || (!sameLine ? "The published fix is for a different macOS release line. Check whether this line has its own update." : "") || `macOS ${os.build} falls inside the affected range published by Apple.`, source: a.source });
    }
  }
  return [...out.values()];
}
/** Linux distributions fix old version numbers in place, so comparing them with upstream advisories gives false alarms. Those are covered by the distribution's own security updates instead. */
export const isDistroPackage = (source: string) => ["dpkg", "rpm", "apk", "pacman"].includes(source);
/** Names that can be looked up for one installed item. */
export function lookupKeys(s: Installed): string[] {
  if (isDistroPackage(s.source)) return [];
  const e = identify(s.name, s.publisher);
  if (e) return targetKeys(e).map((t) => t.pkey);
  const k = key(s.name.replace(/\s+(v?\d[\d.]*|\((x64|x86|64-bit|32-bit|user)[^)]*\)).*$/i, ""));
  return k.length >= 4 ? [k] : [];
}
const RECENT = 60 * 86400_000;
export function matchSoftware(s: Installed, rows: AdvisoryProduct[], now = Date.now()): Match[] {
  if (isDistroPackage(s.source)) return [];
  const e = identify(s.name, s.publisher), keys = new Set(lookupKeys(s)), targets = e ? targetKeys(e) : null, pub = key(s.publisher), out = new Map<string, Match>(), softwareKey = `${key(s.name)}|${s.version}`;
  for (const a of rows) {
    if (!keys.has(a.pkey)) continue;
    // A different vendor with the same product name is a different product.
    const known = targets?.some((t) => t.vkey === a.vkey && t.pkey === a.pkey) ?? false;
    if (!known && (a.vkey.length < 3 || !pub || !(pub.includes(a.vkey) || a.vkey.includes(pub)))) { if (!(e && a.source !== "cve-cna" && targets!.some((t) => t.pkey === a.pkey))) continue; }
    const v = evaluate(s.version, fixRows(a.vkey, a.versions.rows), a.versions.defaultStatus);
    let m: Match | null = null;
    const base = { cveId: a.cve_id, softwareKey, softwareName: s.name, installed: s.version, product: `${a.vendor} ${a.product}`, source: a.source };
    if (v.state === "affected") {
      const vendor = VENDOR_SOURCES.has(a.source), confirmed = known && vendor && v.sure;
      m = { ...base, range: v.range, fixed: v.fixed, confidence: confirmed ? "confirmed" : "potential", reason: confirmed ? `Name, publisher and version ${s.version} all match the affected range in the published advisory.` : v.why || (!known ? "The product was matched by name only. Check that it is the same product." : "The affected range was published by a third party, not by the vendor.") };
    } else if (v.state === "incomparable" && known && a.published_at && now - new Date(a.published_at).getTime() < RECENT) {
      m = { ...base, range: v.range, fixed: null, confidence: "potential", reason: "The advisory does not give a version that can be compared. Check the vendor's page for the fixed release." };
    }
    if (m) { const had = out.get(m.cveId); if (!had || (had.confidence === "potential" && m.confidence === "confirmed")) out.set(m.cveId, m); }
  }
  return [...out.values()];
}
