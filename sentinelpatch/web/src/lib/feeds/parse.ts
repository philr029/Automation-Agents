import { key } from "../match/version";
import type { VersionRow } from "../match";
/** Turns published records into one shape. Nothing is inferred: a field that is missing in the source stays missing here. */
export type Product = { source: string; vendor: string; product: string; platforms: string[]; versions: { rows: VersionRow[]; defaultStatus?: string } };
export type Advisory = { cveId: string; title: string | null; description: string; cvss: number | null; vector: string | null; scoreSource: string | null; published: string | null; modified: string | null; refs: { url: string; name?: string; tags?: string[] }[]; solution: string | null; rejected: boolean; source: string; products: Product[] };
export const CVE = /^CVE-\d{4}-\d{4,}$/;
export const severityOf = (s: number | null) => (s === null ? "unknown" : s >= 9 ? "critical" : s >= 7 ? "high" : s >= 4 ? "medium" : s > 0 ? "low" : "none");
const en = (l: any[] | undefined, f = "value") => String((l ?? []).find((x) => /^en/i.test(x.lang ?? "en"))?.[f] ?? "").slice(0, 6000);
export const safeUrl = (u: unknown) => { try { const x = new URL(String(u)); return x.protocol === "https:" || x.protocol === "http:" ? x.href.slice(0, 1000) : null; } catch { return null; } };
const score = (ms: any[] | undefined) => { for (const k of ["cvssV4_0", "cvssV3_1", "cvssV3_0"]) for (const m of ms ?? []) if (typeof m?.[k]?.baseScore === "number") return { cvss: m[k].baseScore as number, vector: String(m[k].vectorString ?? "") || null }; return null; };
const rows = (vs: any[]): VersionRow[] => (vs ?? []).slice(0, 300).map((v) => ({ version: v.version && String(v.version).slice(0, 120), status: v.status, lessThan: v.lessThan && String(v.lessThan).slice(0, 120), lessThanOrEqual: v.lessThanOrEqual && String(v.lessThanOrEqual).slice(0, 120) }));
const products = (list: any[] | undefined, source: string): Product[] => (list ?? []).filter((a) => a.vendor && a.product && key(String(a.product)).length > 1 && !/^n\/?a$/i.test(a.product)).slice(0, 400).map((a) => ({ source, vendor: String(a.vendor).slice(0, 200), product: String(a.product).slice(0, 200), platforms: (a.platforms ?? []).map(String).slice(0, 20), versions: { rows: rows(a.versions), defaultStatus: a.defaultStatus } }));

/** CVE Program record, format 5.x. "cna" is written by the assigning organisation, usually the vendor. "adp" is added by others, such as CISA. */
export function parseCveRecord(d: any): Advisory {
  const id = d?.cveMetadata?.cveId, cna = d?.containers?.cna ?? {}, adp: any[] = d?.containers?.adp ?? [];
  if (!CVE.test(id)) throw new Error("Not a CVE record");
  const own = score(cna.metrics), other = own ? null : adp.map((a) => score(a.metrics)).find(Boolean), refs = new Map<string, any>();
  for (const r of [...(cna.references ?? []), ...adp.flatMap((a) => a.references ?? [])]) { const url = safeUrl(r.url); if (url && !refs.has(url)) refs.set(url, { url, name: r.name?.slice(0, 200), tags: r.tags }); }
  return { cveId: id, title: cna.title?.slice(0, 300) ?? adp.find((a) => a.title && !/CISA ADP|CVE Program/i.test(a.title))?.title ?? null, description: en(cna.descriptions), cvss: (own ?? other)?.cvss ?? null, vector: (own ?? other)?.vector ?? null, scoreSource: own ? "CVE record" : other ? "CISA enrichment" : null, published: d.cveMetadata.datePublished ?? null, modified: d.cveMetadata.dateUpdated ?? null, refs: [...refs.values()].slice(0, 40), solution: en(cna.solutions) || null, rejected: d.cveMetadata.state === "REJECTED", source: "cve", products: [...products(cna.affected, "cve-cna"), ...adp.flatMap((a) => products(a.affected, "cve-adp"))] };
}
/** NVD API 2.0. Its version ranges are NVD's own analysis, so they never count as the vendor's word. */
export function parseNvd(d: any): Advisory[] {
  return (d?.vulnerabilities ?? []).map(({ cve }: any) => {
    const m = cve.metrics ?? {}, best = [...(m.cvssMetricV40 ?? []), ...(m.cvssMetricV31 ?? []), ...(m.cvssMetricV30 ?? [])], s = best.find((x: any) => x.type === "Primary") ?? best[0];
    const list = (cve.configurations ?? []).flatMap((c: any) => c.nodes ?? []).filter((n: any) => !n.negate).flatMap((n: any) => n.cpeMatch ?? []).filter((x: any) => x.vulnerable).slice(0, 400);
    return { cveId: cve.id, title: null, description: en(cve.descriptions), cvss: s?.cvssData?.baseScore ?? null, vector: s?.cvssData?.vectorString ?? null, scoreSource: s ? "NVD" : null, published: cve.published ?? null, modified: cve.lastModified ?? null, refs: (cve.references ?? []).flatMap((r: any) => { const url = safeUrl(r.url); return url ? [{ url, tags: r.tags }] : []; }).slice(0, 40), solution: null, rejected: cve.vulnStatus === "Rejected", source: "nvd",
      products: list.map((x: any) => { const p = String(x.criteria).split(/(?<!\\):/).map((y) => y.replace(/\\(.)/g, "$1")), v = p[5]!; return { source: "nvd", vendor: p[3]!, product: p[4]!, platforms: [], versions: { rows: [{ version: x.versionStartIncluding ?? (v === "*" ? "0" : v), status: "affected", lessThan: x.versionEndExcluding, lessThanOrEqual: x.versionEndIncluding }] }, skip: !!x.versionStartExcluding || p[2] === "h" }; }).filter((x: any) => !x.skip).map(({ skip: _s, ...x }: any) => x) } satisfies Advisory;
  });
}
/** Which monthly documents to read. Microsoft re-dates old months almost daily, so "recent" goes by the month itself. The first run takes a year, later runs take whatever changed in the last two years. */
export const msrcDue = (all: any[], cursor: string | null, now = Date.now()): any[] => all.filter((u) => /^\d{4}-[A-Z][a-z]{2}$/.test(u.ID) && +new Date(u.InitialReleaseDate) > now - (cursor ? 730 : 365) * 86400_000 && (!cursor || u.CurrentReleaseDate > cursor)).sort((a, b) => +new Date(b.InitialReleaseDate) - +new Date(a.InitialReleaseDate));
/** Microsoft Security Response Center monthly document (CVRF 3.0, JSON). Gives the fixed build and KB article for each product. */
export function parseMsrc(d: any): Advisory[] {
  const names = new Map<string, string>((d?.ProductTree?.FullProductName ?? []).map((p: any) => [String(p.ProductID), String(p.Value)]));
  return (d?.Vulnerability ?? []).filter((v: any) => CVE.test(v.CVE)).map((v: any) => {
    const products: Product[] = [], refs = new Map<string, any>([[`https://msrc.microsoft.com/update-guide/vulnerability/${v.CVE}`, { url: `https://msrc.microsoft.com/update-guide/vulnerability/${v.CVE}`, name: "Microsoft security update guide", tags: ["vendor-advisory"] }]]);
    for (const r of v.Remediations ?? []) {
      const url = safeUrl(r.URL), kb = /^\d{6,8}$/.test(r.Description?.Value ?? "") ? `KB${r.Description.Value}` : undefined; if (url && kb) refs.set(url, { url, name: kb, tags: ["patch"] });
      if (!/^\d+(\.\d+)+$/.test(r.FixedBuild ?? "")) continue;
      for (const id of r.ProductID ?? []) { const full = names.get(String(id)); if (!full) continue; const plat = full.match(/ for (x64-based|ARM64-based|32-bit) Systems.*$/i), win = r.FixedBuild.match(/^10\.0\.(\d+)\.\d+$/); products.push({ source: "msrc", vendor: "Microsoft", product: full.replace(/ for (x64-based|ARM64-based|32-bit) Systems.*$/i, ""), platforms: plat ? [`${plat[1]} Systems`] : [], versions: { rows: [{ version: win ? `10.0.${win[1]}.0` : "0", status: "affected", lessThan: r.FixedBuild, ...(/hotpatch/i.test(r.SubType ?? "") && { hotpatch: true }) }] } }); }
    }
    const best = [...(v.CVSSScoreSets ?? [])].sort((a: any, b: any) => b.BaseScore - a.BaseScore)[0];
    return { cveId: v.CVE, title: v.Title?.Value ?? null, description: "", cvss: best?.BaseScore ?? null, vector: best?.Vector ?? null, scoreSource: best ? "Microsoft" : null, published: null, modified: null, refs: [...refs.values()].slice(0, 40), solution: null, rejected: false, source: "msrc", products };
  });
}
export type Kev = { cveId: string; added: string; due: string | null; action: string; ransomware: boolean; name: string; description: string };
export const parseKev = (d: any): Kev[] => { if (!Array.isArray(d?.vulnerabilities)) throw new Error("Not a KEV catalogue"); return d.vulnerabilities.filter((v: any) => CVE.test(v.cveID)).map((v: any) => ({ cveId: v.cveID, added: v.dateAdded, due: v.dueDate || null, action: String(v.requiredAction ?? "").slice(0, 2000), ransomware: v.knownRansomwareCampaignUse === "Known", name: String(v.vulnerabilityName ?? "").slice(0, 300), description: String(v.shortDescription ?? "").slice(0, 4000) })); };
