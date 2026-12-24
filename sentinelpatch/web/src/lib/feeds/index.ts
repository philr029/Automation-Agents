import "server-only";
import { asService, type Query } from "../db";
import { key } from "../match/version";
import { CVE, msrcDue, parseCveRecord, parseKev, parseMsrc, parseNvd, severityOf, type Advisory } from "./parse";

const RAW = "https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves";
export const feeds = {
  kev: { label: "CISA Known Exploited Vulnerabilities", url: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog" },
  cve: { label: "CVE Program records", url: "https://github.com/CVEProject/cvelistV5" },
  nvd: { label: "National Vulnerability Database", url: "https://nvd.nist.gov/" },
  msrc: { label: "Microsoft Security Response Center", url: "https://msrc.microsoft.com/update-guide" },
} as const;
export type Feed = keyof typeof feeds;

async function getJson(url: string, headers: Record<string, string> = {}, tries = 3): Promise<any> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json", "user-agent": "SentinelPatch", ...headers }, signal: AbortSignal.timeout(60_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= tries) throw new Error(`${new URL(url).hostname}: ${(e as Error).message}`, { cause: e }); await new Promise((ok) => setTimeout(ok, i * 1500)); }
  }
}
/** Merges by source. A vendor score beats an NVD score, and one source's product rows never overwrite another's. */
export async function saveAdvisories(q: Query, all: Advisory[]) {
  const once = new Map<string, Advisory>(); // Microsoft sometimes lists one CVE twice in a document
  for (const a of all) { const had = once.get(a.cveId); once.set(a.cveId, had ? { ...a, title: a.title ?? had.title, refs: [...had.refs, ...a.refs], products: [...had.products, ...a.products] } : a); }
  const list = [...once.values()];
  if (!list.length) return;
  await q(`insert into advisories as a (cve_id, title, description, cvss, severity, vector, score_source, published_at, modified_at, refs, solution, sources, rejected)
    select x.cve_id, x.title, x.description, x.cvss, x.severity, x.vector, x.score_source, x.published_at, x.modified_at, x.refs, x.solution, array[x.source], x.rejected
    from jsonb_to_recordset($1::jsonb) x(cve_id text, title text, description text, cvss numeric, severity text, vector text, score_source text, published_at timestamptz, modified_at timestamptz, refs jsonb, solution text, source text, rejected boolean)
    on conflict (cve_id) do update set title = coalesce(excluded.title, a.title), description = case when excluded.description <> '' then excluded.description else a.description end,
      cvss = case when b_rank(excluded.score_source) >= b_rank(a.score_source) then excluded.cvss else a.cvss end, severity = case when b_rank(excluded.score_source) >= b_rank(a.score_source) then excluded.severity else a.severity end, vector = case when b_rank(excluded.score_source) >= b_rank(a.score_source) then excluded.vector else a.vector end, score_source = case when b_rank(excluded.score_source) >= b_rank(a.score_source) then excluded.score_source else a.score_source end,
      published_at = coalesce(excluded.published_at, a.published_at), modified_at = greatest(excluded.modified_at, a.modified_at), solution = coalesce(excluded.solution, a.solution), rejected = excluded.rejected,
      refs = (select coalesce(jsonb_agg(r), '[]') from (select distinct on (r->>'url') r from (select r, 1 o from jsonb_array_elements(excluded.refs) r union all select r, 2 from jsonb_array_elements(a.refs) r) u order by r->>'url', o limit 60) d),
      sources = (select array_agg(distinct s order by s) from unnest(a.sources || excluded.sources) s), fetched_at = now()`,
    [JSON.stringify(list.map((a) => ({ cve_id: a.cveId, title: a.title, description: a.description, cvss: a.cvss, severity: severityOf(a.cvss), vector: a.vector, score_source: a.scoreSource, published_at: a.published, modified_at: a.modified, refs: a.refs, solution: a.solution, source: a.source, rejected: a.rejected })))]);
  const src = (s: string) => (s === "cve" ? ["cve-cna", "cve-adp"] : [s]);
  await q("delete from advisory_products p using jsonb_to_recordset($1::jsonb) x(cve_id text, sources text[]) where p.cve_id = x.cve_id and p.source = any(x.sources)", [JSON.stringify(list.map((a) => ({ cve_id: a.cveId, sources: src(a.source) })))]);
  await q("insert into advisory_products (cve_id, source, vendor, product, vkey, pkey, platforms, versions) select cve_id, source, vendor, product, vkey, pkey, platforms, versions from jsonb_to_recordset($1::jsonb) x(cve_id text, source text, vendor text, product text, vkey text, pkey text, platforms text[], versions jsonb)",
    [JSON.stringify(list.filter((a) => !a.rejected).flatMap((a) => a.products.map((p) => ({ cve_id: a.cveId, ...p, vkey: key(p.vendor), pkey: key(p.product) }))))]);
}
const recordUrl = (id: string) => { const [, y, n] = id.split("-"); return `${RAW}/${y}/${n!.slice(0, -3)}xxx/${id}.json`; };
async function fetchRecords(ids: string[], parallel = 16) {
  let saved = 0; const queue = ids.filter((i) => CVE.test(i)); let failed = 0;
  for (let i = 0; i < queue.length; i += 200) {
    const batch = queue.slice(i, i + 200), got: Advisory[] = [];
    await Promise.all(Array.from({ length: parallel }, async (_, w) => { for (let j = w; j < batch.length; j += parallel) { try { const d = await getJson(recordUrl(batch[j]!)); if (d) got.push(parseCveRecord(d)); } catch { failed++; } } }));
    await asService((q) => saveAdvisories(q, got)); saved += got.length;
  }
  if (failed > queue.length / 10 && failed > 3) throw new Error(`${failed} of ${queue.length} records could not be read`);
  return saved;
}
type Outcome = { records: number; cursor?: string };
async function kev(): Promise<Outcome> {
  // CISA publishes the same catalogue on its site and in its own GitHub repository.
  const d = await getJson("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", {}, 1).catch(() => getJson("https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json"));
  const list = parseKev(d);
  if (list.length < 1000) throw new Error("The catalogue is much smaller than expected, so nothing was changed");
  await asService((q) => q(`with x as (select * from jsonb_to_recordset($1::jsonb) x("cveId" text, added date, due date, action text, ransomware boolean, name text, description text)), gone as (update advisories set kev = false where kev and cve_id not in (select "cveId" from x))
    insert into advisories (cve_id, title, description, kev, kev_added, kev_due, kev_action, kev_ransomware, sources) select "cveId", name, description, true, added, due, action, ransomware, '{kev}' from x
    on conflict (cve_id) do update set kev = true, kev_added = excluded.kev_added, kev_due = excluded.kev_due, kev_action = excluded.kev_action, kev_ransomware = excluded.kev_ransomware, title = coalesce(advisories.title, excluded.title), sources = (select array_agg(distinct s order by s) from unnest(advisories.sources || '{kev}'::text[]) s)`, [JSON.stringify(list)]));
  const missing = await asService((q) => q("select cve_id from advisories where kev and not 'cve' = any(sources) order by kev_added desc"));
  await fetchRecords(missing.map((m) => m.cve_id));
  return { records: list.length, cursor: d.catalogVersion };
}
async function cve(cursor: string | null): Promise<Outcome> {
  // The log lists every change in the last 30 days, newest first.
  const log = cursor ? await getJson(`${RAW}/deltaLog.json`) : [await getJson(`${RAW}/delta.json`)], ids = new Set<string>();
  for (const e of log ?? []) if (!cursor || e.fetchTime > cursor) for (const c of [...(e.new ?? []), ...(e.updated ?? [])]) ids.add(c.cveId);
  const list = [...ids].slice(0, 5000);
  return { records: await fetchRecords(list), cursor: ids.size > 5000 ? cursor ?? undefined : log?.[0]?.fetchTime };
}
async function nvd(cursor: string | null): Promise<Outcome> {
  const end = new Date(), start = cursor ? new Date(Math.max(+new Date(cursor), +end - 119 * 86400_000)) : new Date(+end - 2 * 86400_000), headers: Record<string, string> = process.env.NVD_API_KEY ? { apiKey: process.env.NVD_API_KEY } : {}; let records = 0;
  for (let i = 0; ; i += 2000) {
    const d = await getJson(`https://services.nvd.nist.gov/rest/json/cves/2.0?${new URLSearchParams({ lastModStartDate: start.toISOString(), lastModEndDate: end.toISOString(), startIndex: String(i) })}`, headers);
    const list = parseNvd(d); await asService((q) => saveAdvisories(q, list)); records += list.length;
    if (i + 2000 >= (d?.totalResults ?? 0)) return { records, cursor: end.toISOString() };
    await new Promise((ok) => setTimeout(ok, process.env.NVD_API_KEY ? 700 : 6500)); // NVD's published request limits
  }
}
async function msrc(cursor: string | null): Promise<Outcome> {
  const d = await getJson("https://api.msrc.microsoft.com/cvrf/v3.0/updates"), due = msrcDue(d?.value ?? [], cursor); let records = 0;
  for (const u of due) { const list = parseMsrc(await getJson(`https://api.msrc.microsoft.com/cvrf/v3.0/cvrf/${encodeURIComponent(u.ID)}`)); await asService((q) => saveAdvisories(q, list)); records += list.length; }
  return { records, cursor: due.map((u) => u.CurrentReleaseDate).sort().at(-1) ?? cursor ?? undefined };
}
const runners: Record<Feed, (c: string | null) => Promise<Outcome>> = { kev, cve, nvd, msrc };
export async function runFeed(feed: Feed) {
  const [last] = await asService((q) => q("select cursor from feed_runs where feed = $1 and ok and cursor is not null order by id desc limit 1", [feed])), [run] = await asService((q) => q("insert into feed_runs (feed) values ($1) returning id", [feed]));
  try { const r = await runners[feed](last?.cursor ?? null); await asService((q) => q("update feed_runs set finished_at = now(), ok = true, records = $2, cursor = $3 where id = $1", [run!.id, r.records, r.cursor ?? null])); return { feed, ok: true, ...r }; }
  catch (e) { const error = (e as Error).message.slice(0, 300); await asService((q) => q("update feed_runs set finished_at = now(), ok = false, error = $2 where id = $1", [run!.id, error])); return { feed, ok: false, records: 0, error }; }
}
/** Loads named records straight from the CVE Program. Used to add history for products an organisation runs. */
export const loadCves = fetchRecords;
