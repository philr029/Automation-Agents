import { createHash } from "node:crypto";
import { and, desc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { type Db, schema } from "@/db/client";
import { decryptJson, encryptJson, hmacHex, randomToken, safeEqual } from "@/lib/crypto";
import { assertSafeUrl } from "@/lib/http";
import { audit } from "@/lib/store";

const { wpSites, wpNonces, wpReports } = schema;
export const CONNECT_API_VERSION = "1";
export const SIGNATURE_TOLERANCE_SEC = 300;
const KEY_ID = /^pk_[A-Za-z0-9_-]{16,40}$/, NONCE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Request signing between a WordPress site and Connect (the plugin's PHP client implements the same):
 *   X-PRAI-Key:        the site's key id (public)
 *   X-PRAI-Timestamp:  unix seconds
 *   X-PRAI-Nonce:      16–64 url-safe characters, never reused
 *   X-PRAI-Signature:  hex HMAC-SHA256(secret, METHOD "\n" PATH "\n" TIMESTAMP "\n" NONCE "\n" hex sha256(body))
 * PATH is the request path without the query string. The secret never travels.
 */
export const canonicalRequest = (method: string, path: string, timestamp: string, nonce: string, body: string) =>
  [method.toUpperCase(), path, timestamp, nonce, createHash("sha256").update(body).digest("hex")].join("\n");
export const signRequest = (secret: string, method: string, path: string, timestamp: string, nonce: string, body: string) => hmacHex(secret, canonicalRequest(method, path, timestamp, nonce, body));

export type SiteRow = typeof wpSites.$inferSelect;
export type Verified = { ok: true; site: SiteRow } | { ok: false; status: 401 | 403; reason: string };

/** Authenticate a signed request. Failures are indistinguishable to the caller; the reason is for the audit log. */
export async function verifySiteRequest(db: Db, input: { method: string; path: string; headers: Headers; body: string }, now = new Date()): Promise<Verified> {
  const keyId = input.headers.get("x-prai-key") ?? "", ts = input.headers.get("x-prai-timestamp") ?? "", nonce = input.headers.get("x-prai-nonce") ?? "", sig = input.headers.get("x-prai-signature") ?? "";
  if (!KEY_ID.test(keyId) || !/^\d{9,11}$/.test(ts) || !NONCE.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) return { ok: false, status: 401, reason: "malformed credentials" };
  const [site] = await db.select().from(wpSites).where(eq(wpSites.keyId, keyId));
  if (!site) return { ok: false, status: 401, reason: "unknown key" };
  if (Math.abs(now.getTime() / 1000 - Number(ts)) > SIGNATURE_TOLERANCE_SEC) return { ok: false, status: 401, reason: "timestamp outside tolerance" };
  const secret = decryptJson(site.secretEnc).secret ?? "";
  if (!secret || !safeEqual(signRequest(secret, input.method, input.path, ts, nonce, input.body), sig)) return { ok: false, status: 401, reason: "signature mismatch" };
  if (!site.enabled) return { ok: false, status: 403, reason: "site disabled" };
  const fresh = await db.insert(wpNonces).values({ siteId: site.id, nonce, at: now }).onConflictDoNothing().returning();
  if (!fresh.length) return { ok: false, status: 401, reason: "replayed nonce" };
  return { ok: true, site };
}

const siteInput = z.object({ name: z.string().trim().min(2).max(80), url: z.string().trim().max(300), environment: z.enum(["sandbox", "production"]) });

/** Register a site. The secret is returned once, to be pasted into the plugin; only its encrypted form is kept. */
export async function createSite(db: Db, raw: unknown, actor: string) {
  const input = siteInput.parse(raw), url = assertSafeUrl(input.url);
  const keyId = `pk_${randomToken(18)}`, secret = `sk_${randomToken(32)}`;
  const [row] = await db.insert(wpSites).values({ name: input.name, url: url.origin, environment: input.environment, keyId, secretEnc: encryptJson({ secret }), createdBy: actor }).returning();
  await audit(db, actor, "wp_site.created", { type: "wp_site", id: row.id }, { name: row.name, url: row.url, environment: row.environment });
  return { site: row, keyId, secret };
}

export async function rotateSiteSecret(db: Db, id: string, actor: string) {
  const secret = `sk_${randomToken(32)}`;
  const [row] = await db.update(wpSites).set({ secretEnc: encryptJson({ secret }), status: "unknown", lastError: null }).where(eq(wpSites.id, id)).returning();
  if (!row) throw new Error("Site not found");
  await audit(db, actor, "wp_site.secret_rotated", { type: "wp_site", id }, { name: row.name });
  return { site: row, keyId: row.keyId, secret };
}

export async function setSiteEnabled(db: Db, id: string, enabled: boolean, actor: string) {
  const [row] = await db.update(wpSites).set({ enabled }).where(eq(wpSites.id, id)).returning();
  if (!row) throw new Error("Site not found");
  await audit(db, actor, enabled ? "wp_site.enabled" : "wp_site.disabled", { type: "wp_site", id }, { name: row.name });
}

const version = z.string().regex(/^[0-9A-Za-z.+-]{1,32}$/);
/** What every enabled site may call. The customer portal is added only for sites it is switched on for. */
export const CAPABILITIES = ["handshake", "status", "reports", "catalog", "leads", "availability", "bookings", "assistant"];
export const handshakeBody = z.object({
  site_url: z.string().max(300).optional(), wordpress: version.optional(), php: version.optional(),
  plugins: z.record(z.string().regex(/^[a-z0-9-]{1,60}$/), version).refine((p) => Object.keys(p).length <= 40, "too many plugins").optional(),
});
/** What the platform tells a site about itself. Nothing here is confidential. */
export async function handshake(db: Db, site: SiteRow, raw: unknown, now = new Date()) {
  const b = handshakeBody.parse(raw ?? {});
  let mismatch: string | null = null;
  if (b.site_url) { try { if (new URL(b.site_url).origin !== site.url) mismatch = `The site reports ${new URL(b.site_url).origin} but this key was issued for ${site.url}.`; } catch { mismatch = "The site reported an invalid address."; } }
  await db.update(wpSites).set({ lastSeenAt: now, status: mismatch ? "failed" : "healthy", lastError: mismatch, info: { wordpress: b.wordpress, php: b.php, plugins: b.plugins ?? {}, siteUrl: b.site_url } }).where(eq(wpSites.id, site.id));
  return {
    ok: !mismatch, warning: mismatch, api_version: CONNECT_API_VERSION, server_time: Math.floor(now.getTime() / 1000),
    site: { id: site.id, name: site.name, environment: site.environment },
    // Later phases add capabilities here; a plugin must check for the one it needs before calling it.
    capabilities: [...CAPABILITIES, ...(site.portalEnabled ? ["portal"] : [])],
    min_plugin_versions: { "pr-ai-connect-core": "1.0.0" },
  };
}

export const reportBody = z.object({ reports: z.array(z.object({
  plugin: z.string().regex(/^[a-z0-9-]{1,60}$/), level: z.enum(["info", "warning", "error"]), code: z.string().regex(/^[a-z0-9_.-]{1,60}$/), message: z.string().max(500),
})).min(1).max(50) });
/** Centralised error reporting. Messages are stored as text and never interpreted; they must not contain visitor data. */
export async function storeReports(db: Db, site: SiteRow, raw: unknown, now = new Date()) {
  const { reports } = reportBody.parse(raw);
  await db.insert(wpReports).values(reports.map((r) => ({ siteId: site.id, at: now, plugin: r.plugin, level: r.level, code: r.code, message: r.message.replace(/[\u0000-\u001f]/g, " ") })));
  await db.update(wpSites).set({ lastSeenAt: now }).where(eq(wpSites.id, site.id));
  return { stored: reports.length };
}

export const recentReports = (db: Db, siteId: string, limit = 50) => db.select().from(wpReports).where(eq(wpReports.siteId, siteId)).orderBy(desc(wpReports.at)).limit(limit);

/** Housekeeping, called from the retention job: nonces only matter inside the signature window. */
export async function pruneSiteData(db: Db, now = new Date()) {
  await db.delete(wpNonces).where(lt(wpNonces.at, new Date(now.getTime() - 24 * 3600_000)));
  await db.delete(wpReports).where(lt(wpReports.at, new Date(now.getTime() - 90 * 86400_000)));
  await db.delete(schema.catalogSyncs).where(lt(schema.catalogSyncs.at, new Date(now.getTime() - 90 * 86400_000)));
  // Booking requests hold a name and contact details: keep them a year, then remove them.
  await db.delete(schema.bookingRequests).where(lt(schema.bookingRequests.createdAt, new Date(now.getTime() - 365 * 86400_000)));
}

export async function setSitePortal(db: Db, id: string, enabled: boolean, actor: string) {
  const [s] = await db.update(wpSites).set({ portalEnabled: enabled }).where(eq(wpSites.id, id)).returning();
  if (!s) throw new Error("Unknown site");
  await audit(db, actor, enabled ? "site.portal_enabled" : "site.portal_disabled", { type: "site", id });
  return s;
}

/** Never send the encrypted secret to a page. */
export const publicSite = (s: SiteRow): Omit<SiteRow, "secretEnc"> => { const rest: Partial<SiteRow> = { ...s }; delete rest.secretEnc; return rest as Omit<SiteRow, "secretEnc">; };
export const siteById = async (db: Db, id: string) => (await db.select().from(wpSites).where(and(eq(wpSites.id, id))))[0];
