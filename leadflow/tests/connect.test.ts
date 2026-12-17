import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { dataverseSchemaProvider } from "@/connectors/dataverseDiscovery";
import type { SyncContext } from "@/connectors/types";
import { schema, type Db } from "@/db/client";
import { drain, enqueue, runOne } from "@/jobs/runner";
import { verifyAuditChain } from "@/lib/store";
import { deadLetters, discardJob, queueDepth, replayJob } from "@/modules/connect/deadLetters";
import { discoverTables, inspectTable, mappingHealth, mappingProblems, saveMapping } from "@/modules/connect/discovery";
import { createSite, handshake, publicSite, rotateSiteSecret, setSiteEnabled, signRequest, storeReports, verifySiteRequest } from "@/modules/connect/sites";
import { PLUGINS } from "@/modules/connect/plugins";
import { ENTITIES } from "@/modules/connect/types";
import { proxy } from "@/proxy";
import { _resetRegistry, manifestProblems, registerConnector, type ManifestInput } from "@/sdk";
import { CATALOG_KEYS, connectorCatalog } from "@/sdk/catalog";
import { echoManifest, listMessages } from "@/sdk/examples/echo";
import { checkManifest, fakeFetch } from "@/sdk/testing";
import { freshDb, sourceByKey } from "./helpers";

let db: Db, envId: string;
beforeAll(async () => { db = await freshDb(); envId = (await db.select().from(schema.sources).where(eq(schema.sources.kind, "dataverse")))[0].id; });

describe("connector SDK", () => {
  const good: ManifestInput = { ...echoManifest, key: "t_good" };
  it("accepts the example connector and every catalogue entry", () => {
    expect(checkManifest(echoManifest)).toEqual([]);
    const all = connectorCatalog();
    expect(all.map((m) => m.key).sort()).toEqual([...CATALOG_KEYS].sort());
    for (const m of all) expect(checkManifest(m), m.key).toEqual([]);
  });
  it("nothing in the catalogue claims to be verified live, and planned entries declare nothing", () => {
    for (const m of connectorCatalog()) { expect(m.verifiedLive, m.key).toBe(false); if (m.status === "planned") expect(m.actions.length + m.triggers.length, m.key).toBe(0); }
  });
  it("has no action that writes without approval", () => {
    for (const m of connectorCatalog()) for (const a of m.actions) expect(["read", "propose", "notify"], `${m.key}.${a.key}`).toContain(a.effect);
    expect(manifestProblems({ ...good, actions: [{ key: "wr", label: "Write", effect: "write", description: "x" }] }).join(" ")).toMatch(/effect/);
  });
  it("rejects dishonest or unsafe manifests", () => {
    expect(manifestProblems({ ...good, status: "planned" }).join(" ")).toMatch(/planned connector must not declare/);
    expect(manifestProblems({ ...good, category: "CRM" }).join(" ")).toMatch(/official documentation/);
    expect(manifestProblems({ ...good, config: [{ key: "apiToken", label: "Token" }] }).join(" ")).toMatch(/credential/);
    expect(manifestProblems({ ...good, secrets: [] }).join(" ")).toMatch(/needs at least one declared secret/);
    expect(manifestProblems({ ...good, status: "limited", limitations: [] }).join(" ")).toMatch(/state its limitations/);
    expect(manifestProblems({ ...good, requires: { connect: "9.0.0" } }).join(" ")).toMatch(/Needs Connect SDK/);
    expect(manifestProblems({ ...good, sources: [{ title: "Docs", url: "http://insecure.example/x" }] }).length).toBeGreaterThan(0);
    expect(manifestProblems({ ...good, key: "Bad Key" }).length).toBeGreaterThan(0);
  });
  it("refuses a duplicate registration and a bad manifest", () => {
    connectorCatalog();
    expect(() => registerConnector({ ...good, key: "dataverse" })).toThrow(/already registered/);
    expect(() => registerConnector({ ...good, version: "one" })).toThrow(/rejected/);
    expect(_resetRegistry).toBeTypeOf("function");
  });
  it("example connector sends its key in a header only and never returns [] for a failure", async () => {
    const f = fakeFetch({ "GET /messages": { json: { messages: [{ id: "m1", text: "hi", at: "2026-11-18T10:00:00Z" }] } } });
    const r = await listMessages({ baseUrl: "https://echo.example.com", apiKey: "k-123", fetchImpl: f.fetch });
    expect(r.messages).toHaveLength(1); expect(r.cursor).toBe("m1");
    expect(f.calls[0].headers["x-api-key"]).toBe("k-123"); expect(f.calls[0].url).not.toContain("k-123");
    const down = fakeFetch({ "GET /messages": { status: 503 } });
    await expect(listMessages({ baseUrl: "https://echo.example.com", apiKey: "k", fetchImpl: down.fetch })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(listMessages({ baseUrl: "https://echo.example.com", apiKey: "", fetchImpl: f.fetch })).rejects.toMatchObject({ kind: "config" });
  });
  it("every plugin listed as available exists in the repository at the listed version", () => {
    for (const p of PLUGINS.filter((x) => x.state === "available")) {
      const main = readFileSync(join(process.cwd(), "wordpress-plugin", p.slug, `${p.slug}.php`), "utf8");
      expect(main.match(/^\s*\*\s*Version:\s*(\S+)/m)?.[1], p.slug).toBe(p.version);
      for (const f of p.slug.startsWith("pr-ai-") ? ["readme.txt", "uninstall.php"] : []) expect(existsSync(join(process.cwd(), "wordpress-plugin", p.slug, f)), `${p.slug}/${f}`).toBe(true);
    }
    expect(PLUGINS.filter((p) => p.state === "available")).toHaveLength(9);
  });
});

describe("Dataverse schema discovery (live provider against documented response shapes)", () => {
  const lbl = (s: string) => ({ UserLocalizedLabel: { Label: s }, LocalizedLabels: [{ Label: s }] });
  const routes = {
    "GET /api/data/v9.2/EntityDefinitions?$select": { json: { value: [
      { LogicalName: "zz_course", DisplayName: lbl("Course"), EntitySetName: "zz_courses", IsCustomEntity: true, PrimaryIdAttribute: "zz_courseid", PrimaryNameAttribute: "zz_name" },
      { LogicalName: "account", DisplayName: lbl("Account"), EntitySetName: "accounts", IsCustomEntity: false, PrimaryIdAttribute: "accountid", PrimaryNameAttribute: "name" },
      { LogicalName: "virtualthing", DisplayName: null, EntitySetName: null, IsCustomEntity: false },
    ] } },
    "GET /api/data/v9.2/EntityDefinitions(LogicalName='zz_course')/Attributes?$select": { json: { value: [
      { LogicalName: "zz_name", DisplayName: lbl("Name"), AttributeType: "String", RequiredLevel: { Value: "ApplicationRequired" }, IsCustomAttribute: true, IsValidForRead: true },
      { LogicalName: "zz_mode", DisplayName: lbl("Mode"), AttributeType: "Picklist", RequiredLevel: { Value: "None" }, IsCustomAttribute: true, IsValidForRead: true },
      { LogicalName: "zz_hidden", DisplayName: { UserLocalizedLabel: null, LocalizedLabels: [] }, AttributeType: "String", RequiredLevel: { Value: "None" }, IsCustomAttribute: true, IsValidForRead: false },
    ] } },
    "GET /api/data/v9.2/EntityDefinitions(LogicalName='zz_course')/Attributes/Microsoft.Dynamics.CRM.PicklistAttributeMetadata": { json: { value: [{ LogicalName: "zz_mode", OptionSet: { Options: [{ Value: 1, Label: lbl("Classroom") }, { Value: 2, Label: lbl("Online") }] } }] } },
    "GET /api/data/v9.2/EntityDefinitions(LogicalName='zz_course')/ManyToOneRelationships": { json: { value: [{ SchemaName: "zz_account_course", ReferencingAttribute: "zz_accountid", ReferencedEntity: "account", ReferencingEntityNavigationPropertyName: "zz_AccountId" }] } },
  };
  const ctx = (f: typeof fetch, url = "https://org.crm11.dynamics.com"): SyncContext => ({ source: { config: { environmentUrl: url } } as never, secrets: {}, settings: {} as never, now: new Date(), fetchImpl: f, getToken: async () => "tok-abc" });

  it("lists tables with labels and skips tables that cannot be queried", async () => {
    const f = fakeFetch(routes), t = await dataverseSchemaProvider.listTables(ctx(f.fetch));
    expect(t.map((x) => x.logicalName)).toEqual(["account", "zz_course"]);
    expect(t[1]).toMatchObject({ displayName: "Course", entitySetName: "zz_courses", custom: true, primaryId: "zz_courseid" });
    expect(f.calls.every((c) => c.method === "GET")).toBe(true);
    expect(f.calls[0].headers.authorization).toBe("Bearer tok-abc");
    expect(f.calls[0].headers["odata-version"]).toBe("4.0");
  });
  it("reads columns, choices and relationships with GET requests only", async () => {
    const f = fakeFetch(routes), d = await dataverseSchemaProvider.describeTable(ctx(f.fetch), "zz_course");
    expect(d.columns.map((c) => c.name)).toEqual(["zz_hidden", "zz_mode", "zz_name"]);
    expect(d.columns.find((c) => c.name === "zz_name")).toMatchObject({ required: true, type: "String", label: "Name" });
    expect(d.columns.find((c) => c.name === "zz_hidden")).toMatchObject({ readable: false, label: undefined });
    expect(d.choices).toEqual([{ column: "zz_mode", options: [{ value: 1, label: "Classroom" }, { value: 2, label: "Online" }] }]);
    expect(d.relations[0]).toMatchObject({ column: "zz_accountid", target: "account" });
    expect(f.calls).toHaveLength(3); expect(f.calls.every((c) => c.method === "GET")).toBe(true);
  });
  it("refuses hostile table names and non-Dynamics hosts, and surfaces auth failures", async () => {
    const f = fakeFetch(routes);
    await expect(dataverseSchemaProvider.describeTable(ctx(f.fetch), "lead')/x")).rejects.toThrow(/valid table/);
    await expect(dataverseSchemaProvider.listTables(ctx(f.fetch, "https://evil.example.com"))).rejects.toThrow(/dynamics\.com/);
    expect(f.calls).toHaveLength(0);
    const denied = fakeFetch({ "GET /api/data/v9.2/EntityDefinitions": { status: 403 } });
    await expect(dataverseSchemaProvider.listTables(ctx(denied.fetch))).rejects.toMatchObject({ kind: "auth" });
  });
});

describe("discovery and mapping (mock environment)", () => {
  it("stores discovered tables and removes ones that disappear", async () => {
    await db.insert(schema.dataverseTables).values({ sourceId: envId, logicalName: "old_gone", custom: true });
    const r = await discoverTables(db, envId, "tester");
    expect(r.tables).toBeGreaterThan(8); expect(r.custom).toBe(4); expect(r.removed).toEqual(["old_gone"]);
    const names = (await db.select().from(schema.dataverseTables).where(eq(schema.dataverseTables.sourceId, envId))).map((t) => t.logicalName);
    expect(names).toContain("nfx_programme"); expect(names).not.toContain("old_gone");
    // No standard name is assumed for courses: the synthetic environment has no table called "course".
    expect(names.some((n) => /course/.test(n))).toBe(false);
  });
  it("will not inspect a table discovery did not find, nor a non-Dynamics source", async () => {
    await expect(inspectTable(db, envId, "nfx_secret", "tester")).rejects.toThrow(/Run discovery first/);
    const fd = await sourceByKey(db, "freshdesk");
    await expect(discoverTables(db, fd.id, "tester")).rejects.toThrow(/Not a Dynamics/);
  });
  it("saves a mapping only for columns that exist and have a suitable type", async () => {
    const d = await inspectTable(db, envId, "nfx_programme", "tester");
    expect(d.columns.length).toBe(12);
    const base = { sourceId: envId, entity: "course", tableName: "nfx_programme", mode: "read" };
    await expect(saveMapping(db, { ...base, columns: { id: "nfx_programmeid" } }, "tester")).rejects.toThrow(/Title is required/);
    await expect(saveMapping(db, { ...base, columns: { id: "nfx_programmeid", title: "nfx_nope" } }, "tester")).rejects.toThrow(/does not exist/);
    await expect(saveMapping(db, { ...base, columns: { id: "nfx_programmeid", title: "nfx_durationdays" } }, "tester")).rejects.toThrow(/is Decimal, expected/);
    await expect(saveMapping(db, { ...base, tableName: "nfx_undiscovered", columns: {} }, "tester")).rejects.toThrow(/not in the discovered list/);
    await saveMapping(db, { ...base, columns: { id: "nfx_programmeid", title: "nfx_title", code: "nfx_code", deliveryMethod: "nfx_delivery", approvedForWeb: "nfx_webapproved", duration: "" } }, "tester");
    await saveMapping(db, { ...base, mode: "anything", columns: { id: "nfx_programmeid", title: "nfx_title" } }, "tester"); // update in place; unknown mode falls back to read
    const [m] = await db.select().from(schema.entityMappings).where(eq(schema.entityMappings.sourceId, envId));
    expect(m).toMatchObject({ entity: "course", tableName: "nfx_programme", mode: "read", columns: { id: "nfx_programmeid", title: "nfx_title" } });
  });
  it("flags a saved mapping when the schema later changes", async () => {
    expect((await mappingHealth(db, envId))[0].problems).toEqual([]);
    const [t] = await db.select().from(schema.dataverseTables).where(eq(schema.dataverseTables.logicalName, "nfx_programme"));
    await db.update(schema.dataverseTables).set({ detail: { ...t.detail!, columns: t.detail!.columns.filter((c) => c.name !== "nfx_title") } }).where(eq(schema.dataverseTables.logicalName, "nfx_programme"));
    expect((await mappingHealth(db, envId))[0].problems[0].message).toMatch(/nfx_title.*does not exist/);
    await db.delete(schema.dataverseTables).where(eq(schema.dataverseTables.logicalName, "nfx_programme"));
    expect((await mappingHealth(db, envId))[0].problems[0].message).toMatch(/no longer in this environment/);
  });
  it("every entity has an id field and rejects unknown fields", () => {
    for (const [k, e] of Object.entries(ENTITIES)) expect(e.fields.find((f) => f.key === "id")?.required, k).toBe(true);
    expect(mappingProblems("course", { id: "a", title: "b", bogus: "c" }, { columns: [{ name: "a", type: "Uniqueidentifier", required: true, custom: false, readable: true }, { name: "b", type: "String", required: false, custom: false, readable: true }], choices: [], relations: [] }).map((p) => p.field)).toEqual(["bogus"]);
    expect(mappingProblems("nope", {}, null)[0].message).toBe("Unknown entity");
  });
});

describe("WordPress site API: signed requests", () => {
  const PATH = "/api/connect/v1/handshake";
  const now = new Date("2026-12-17T12:00:00Z"), ts = String(Math.floor(now.getTime() / 1000));
  let keyId: string, secret: string, siteId: string, n = 0;
  const nonce = () => `nonce-${String(++n).padStart(4, "0")}-abcdefghij`;
  const req = (o: { body?: string; method?: string; path?: string; t?: string; nonce?: string; secret?: string; key?: string; sig?: string } = {}) => {
    const body = o.body ?? "{}", method = o.method ?? "POST", path = o.path ?? PATH, t = o.t ?? ts, nn = o.nonce ?? nonce();
    return { method, path, body, headers: new Headers({ "x-prai-key": o.key ?? keyId, "x-prai-timestamp": t, "x-prai-nonce": nn, "x-prai-signature": o.sig ?? signRequest(o.secret ?? secret, method, path, t, nn, body) }) };
  };
  beforeAll(async () => { const r = await createSite(db, { name: "Main website", url: "https://www.example.org/some/path", environment: "sandbox" }, "tester"); keyId = r.keyId; secret = r.secret; siteId = r.site.id; });

  it("issues a key and stores the secret only encrypted", async () => {
    expect(keyId).toMatch(/^pk_/); expect(secret).toMatch(/^sk_/);
    const [row] = await db.select().from(schema.wpSites).where(eq(schema.wpSites.id, siteId));
    expect(row.url).toBe("https://www.example.org"); expect(row.secretEnc).toMatch(/^v1\./); expect(row.secretEnc).not.toContain(secret);
    expect(JSON.stringify(publicSite(row))).not.toContain("secretEnc");
    await expect(createSite(db, { name: "x", url: "https://a.example", environment: "sandbox" }, "t")).rejects.toThrow();
    await expect(createSite(db, { name: "Plain", url: "http://insecure.example.org", environment: "sandbox" }, "t")).rejects.toThrow();
    await expect(createSite(db, { name: "Local", url: "https://127.0.0.1", environment: "sandbox" }, "t")).rejects.toThrow();
  });
  it("accepts a correctly signed request once, and rejects its replay", async () => {
    const r = req(); const first = await verifySiteRequest(db, r, now);
    expect(first.ok).toBe(true);
    expect(await verifySiteRequest(db, r, now)).toMatchObject({ ok: false, status: 401, reason: "replayed nonce" });
  });
  it("rejects a wrong secret, a changed body, path or method, and a stale or future timestamp", async () => {
    expect(await verifySiteRequest(db, req({ secret: "sk_wrong" }), now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    const tampered = req({ body: '{"a":1}' }); tampered.body = '{"a":2}';
    expect(await verifySiteRequest(db, tampered, now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    const moved = req(); moved.path = "/api/connect/v1/reports";
    expect(await verifySiteRequest(db, moved, now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    const verb = req(); verb.method = "GET";
    expect(await verifySiteRequest(db, verb, now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    expect(await verifySiteRequest(db, req({ t: String(Number(ts) - 301) }), now)).toMatchObject({ ok: false, reason: "timestamp outside tolerance" });
    expect(await verifySiteRequest(db, req({ t: String(Number(ts) + 301) }), now)).toMatchObject({ ok: false, reason: "timestamp outside tolerance" });
    expect((await verifySiteRequest(db, req({ t: String(Number(ts) - 299) }), now)).ok).toBe(true);
  });
  it("rejects unknown keys and malformed credentials without touching the database for a secret", async () => {
    expect(await verifySiteRequest(db, req({ key: "pk_unknownunknownunknown" }), now)).toMatchObject({ ok: false, reason: "unknown key" });
    expect(await verifySiteRequest(db, req({ key: "' or 1=1 --" }), now)).toMatchObject({ ok: false, reason: "malformed credentials" });
    expect(await verifySiteRequest(db, req({ sig: "abc" }), now)).toMatchObject({ ok: false, reason: "malformed credentials" });
    expect(await verifySiteRequest(db, req({ nonce: "short" }), now)).toMatchObject({ ok: false, reason: "malformed credentials" });
    expect(await verifySiteRequest(db, { method: "POST", path: PATH, body: "{}", headers: new Headers() }, now)).toMatchObject({ ok: false, status: 401 });
  });
  it("a disabled site is refused with 403 even with a valid signature, and works again when enabled", async () => {
    await setSiteEnabled(db, siteId, false, "tester");
    expect(await verifySiteRequest(db, req(), now)).toMatchObject({ ok: false, status: 403, reason: "site disabled" });
    await setSiteEnabled(db, siteId, true, "tester");
    expect((await verifySiteRequest(db, req(), now)).ok).toBe(true);
  });
  it("one site's secret does not open another site's key", async () => {
    const other = await createSite(db, { name: "Second site", url: "https://second.example.org", environment: "production" }, "tester");
    expect(await verifySiteRequest(db, req({ key: other.keyId }), now)).toMatchObject({ ok: false, reason: "signature mismatch" });
  });
  it("rotating the secret invalidates the old one at once", async () => {
    const old = secret, r = await rotateSiteSecret(db, siteId, "tester");
    expect(r.keyId).toBe(keyId); expect(r.secret).not.toBe(old);
    expect(await verifySiteRequest(db, req({ secret: old }), now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    secret = r.secret;
    expect((await verifySiteRequest(db, req(), now)).ok).toBe(true);
  });
  it("handshake records versions, and flags a key used from a different site address", async () => {
    const [site] = await db.select().from(schema.wpSites).where(eq(schema.wpSites.id, siteId));
    const ok = await handshake(db, site, { site_url: "https://www.example.org/", wordpress: "6.8.1", php: "8.3.6", plugins: { "pr-ai-connect-core": "1.0.0" } }, now);
    expect(ok).toMatchObject({ ok: true, api_version: "1", site: { name: "Main website", environment: "sandbox" } });
    expect(ok.capabilities).toEqual(["handshake", "status", "reports", "catalog", "leads", "availability", "bookings", "assistant"]); // "portal" only once switched on for the site
    expect(JSON.stringify(ok)).not.toMatch(/secret|sk_/);
    let [row] = await db.select().from(schema.wpSites).where(eq(schema.wpSites.id, siteId));
    expect(row).toMatchObject({ status: "healthy", info: { wordpress: "6.8.1", plugins: { "pr-ai-connect-core": "1.0.0" } } });
    const bad = await handshake(db, site, { site_url: "https://copy.example.net" }, now);
    expect(bad.ok).toBe(false); expect(bad.warning).toMatch(/issued for https:\/\/www\.example\.org/);
    [row] = await db.select().from(schema.wpSites).where(eq(schema.wpSites.id, siteId));
    expect(row.status).toBe("failed");
    await expect(handshake(db, site, { wordpress: "<script>" }, now)).rejects.toThrow();
    await expect(handshake(db, site, { plugins: { "Bad Slug": "1.0.0" } }, now)).rejects.toThrow();
  });
  it("stores reports as bounded plain text", async () => {
    const [site] = await db.select().from(schema.wpSites).where(eq(schema.wpSites.id, siteId));
    expect(await storeReports(db, site, { reports: [{ plugin: "pr-ai-connect-core", level: "error", code: "sync_failed", message: "Line one\nline two <b>x</b>" }] }, now)).toEqual({ stored: 1 });
    const [r] = await db.select().from(schema.wpReports).where(eq(schema.wpReports.siteId, siteId));
    expect(r.message).toBe("Line one line two <b>x</b>"); // stored as text; pages render it as text
    await expect(storeReports(db, site, { reports: [] }, now)).rejects.toThrow();
    await expect(storeReports(db, site, { reports: [{ plugin: "p", level: "fatal", code: "c", message: "m" }] }, now)).rejects.toThrow();
    await expect(storeReports(db, site, { reports: Array.from({ length: 51 }, () => ({ plugin: "p", level: "info", code: "c", message: "m" })) }, now)).rejects.toThrow();
    await expect(storeReports(db, site, { reports: [{ plugin: "p", level: "info", code: "c", message: "x".repeat(501) }] }, now)).rejects.toThrow();
  });
  it("the PHP plugin signs exactly as the platform verifies", () => {
    const body = '{"site_url":"https://www.example.org","plugins":{"pr-ai-connect-core":"1.0.0"},"note":"é ünïcode"}';
    let out: string;
    try { out = execFileSync("php", [join(__dirname, "../wordpress-plugin/tests/signer-cli.php"), "sk_contract_secret", "post", PATH, "1797508800", "abcdefghijklmnop0123", body], { encoding: "utf8" }); }
    catch (e) { if ((e as { code?: string }).code === "ENOENT") { console.warn("php not installed: PHP signing contract not checked"); return; } throw e; }
    const php = JSON.parse(out) as { signature: string; headers: Record<string, string> };
    expect(php.signature).toBe(signRequest("sk_contract_secret", "POST", PATH, "1797508800", "abcdefghijklmnop0123", body));
    expect(php.headers["X-PRAI-Nonce"]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(php.headers["X-PRAI-Timestamp"]).toMatch(/^\d{10}$/);
    expect(php.headers["X-PRAI-Signature"]).toMatch(/^[0-9a-f]{64}$/);
  });
  it("the API path is reachable without a session only under /api/connect/v1/", () => {
    const r = (p: string) => proxy(new NextRequest(new URL(p, "https://connect.example")));
    expect(r("/api/connect/v1/handshake").status).toBe(200);
    expect(r("/api/connect/v2/handshake").status).toBe(401);
    expect(r("/api/connectx").status).toBe(401);
    for (const p of ["/marketplace", "/dynamics", "/wordpress", "/errors"]) expect(r(p).headers.get("location"), p).toContain("/login");
  });
});

describe("dead-letter queue", () => {
  it("holds a job that failed every attempt, with backoff between attempts", async () => {
    const d = await freshDb(), t0 = new Date("2026-12-17T09:00:00Z");
    const id = await enqueue(d, "no_such_handler", { a: 1 }, { maxAttempts: 3, runAt: t0 });
    await runOne(d, t0);
    let [j] = await d.select().from(schema.jobs).where(eq(schema.jobs.id, id!));
    expect(j).toMatchObject({ status: "queued", attempts: 1 }); expect(j.runAt.getTime() - t0.getTime()).toBe(60_000);
    expect(await runOne(d, t0)).toBeNull(); // not due yet
    await runOne(d, new Date(t0.getTime() + 60_000));
    [j] = await d.select().from(schema.jobs).where(eq(schema.jobs.id, id!));
    expect(j.runAt.getTime() - (t0.getTime() + 60_000)).toBe(120_000);
    await runOne(d, new Date(t0.getTime() + 180_000));
    [j] = await d.select().from(schema.jobs).where(eq(schema.jobs.id, id!));
    expect(j).toMatchObject({ status: "dead", attempts: 3 }); expect(j.lastError).toMatch(/No handler/);
    expect((await deadLetters(d)).map((x) => x.id)).toEqual([id]);
    expect((await queueDepth(d)).dead).toBe(1);
    const alerts = await d.select().from(schema.notifications).where(eq(schema.notifications.kind, "job_dead"));
    expect(alerts[0].link).toBe("/errors");

    const again = await replayJob(d, id!, "ops@example.org", new Date(t0.getTime() + 600_000));
    expect(again).toMatchObject({ status: "queued", attempts: 0, payload: { a: 1 } });
    await expect(replayJob(d, id!, "ops@example.org")).rejects.toThrow(/not in the dead-letter queue/);
    await drain(d, 1, new Date(t0.getTime() + 600_000));
    await d.update(schema.jobs).set({ status: "dead" }).where(eq(schema.jobs.id, id!));
    await discardJob(d, id!, "ops@example.org", "handler removed in this release");
    [j] = await d.select().from(schema.jobs).where(eq(schema.jobs.id, id!));
    expect(j.status).toBe("discarded");
    await expect(discardJob(d, id!, "ops@example.org", "again")).rejects.toThrow();
    const actions = (await d.select().from(schema.auditLog)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["job.dead", "job.replayed", "job.discarded"]));
    expect((await verifyAuditChain(d)).ok).toBe(true);
  });
});
