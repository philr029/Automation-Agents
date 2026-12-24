import { eq, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { decryptJson } from "@/lib/crypto";
import { ConnectorError, assertSafeUrl, httpJson, type FetchLike } from "@/lib/http";

const { integrations, usageEvents } = schema;
export type Integration = typeof integrations.$inferSelect;
/** An integration with its decrypted secrets. Server-only: never serialise this to a page, a prompt or the audit log. */
export type Resolved = Integration & { secrets: Record<string, string> };

export async function getIntegration(db: Db, keyOrId: string): Promise<Resolved> {
  const rows = await db.select().from(integrations).where(sql`${integrations.key} = ${keyOrId} or ${integrations.id} = ${keyOrId}`);
  const row = rows[0];
  if (!row) throw new ConnectorError("config", `Integration “${keyOrId}” does not exist`);
  if (!row.enabled) throw new ConnectorError("config", `Integration “${row.name}” is disabled`);
  return { ...row, secrets: decryptJson(row.secretsEnc) };
}

export async function recordUsage(db: Db, u: Partial<typeof usageEvents.$inferInsert> & { kind: string; provider: string }) {
  await db.insert(usageEvents).values(u);
}

export async function markChecked(db: Db, id: string, r: { ok: boolean; message: string; ms: number }) {
  await db.update(integrations).set({ status: r.ok ? "healthy" : "failed", lastCheckedAt: new Date(), lastError: r.ok ? null : r.message.slice(0, 400), lastLatencyMs: r.ms }).where(eq(integrations.id, id));
}

/** RFC 6749 client-credentials grant. */
export async function oauthToken(i: Resolved, fetchImpl?: FetchLike): Promise<string> {
  const url = assertSafeUrl(i.config.tokenUrl ?? "");
  if (!i.config.clientId || !i.secrets.clientSecret) throw new ConnectorError("config", "OAuth client id and secret are required");
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: i.config.clientId, client_secret: i.secrets.clientSecret, ...(i.config.scope ? { scope: i.config.scope } : {}) });
  const { data } = await httpJson<{ access_token?: string }>(url.toString(), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body, fetchImpl });
  if (!data?.access_token) throw new ConnectorError("auth", "The token endpoint did not return an access token");
  return data.access_token;
}

export async function restHeaders(db: Db, i: Resolved, fetchImpl?: FetchLike): Promise<Record<string, string>> {
  const auth = (i.config.auth ?? "none").toLowerCase(), h: Record<string, string> = { accept: "application/json" };
  if (auth === "bearer") h.authorization = `Bearer ${i.secrets.token ?? ""}`;
  else if (auth === "header") { if (!/^[A-Za-z0-9-]{1,60}$/.test(i.config.headerName ?? "")) throw new ConnectorError("config", "Header authentication needs a valid header name"); h[i.config.headerName] = i.secrets.token ?? ""; }
  else if (auth === "basic") h.authorization = `Basic ${Buffer.from(`${i.config.username ?? ""}:${i.secrets.token ?? ""}`).toString("base64")}`;
  else if (auth === "oauth2") h.authorization = `Bearer ${await oauthToken(await getIntegration(db, i.config.oauthIntegration ?? ""), fetchImpl)}`;
  else if (auth !== "none") throw new ConnectorError("config", `Unknown authentication type “${auth}”`);
  return h;
}

/** Call a REST integration. The path is appended to the configured base URL and may not leave its origin. */
export async function restCall(db: Db, key: string, req: { method?: string; path?: string; body?: unknown; runId?: string }, fetchImpl?: FetchLike) {
  const i = await getIntegration(db, key);
  if (i.kind !== "rest") throw new ConnectorError("config", `“${i.name}” is not a REST integration`);
  const base = assertSafeUrl(i.config.baseUrl ?? "");
  const path = req.path ?? "";
  if (path && !path.startsWith("/")) throw new ConnectorError("config", "Paths must start with /");
  const url = new URL(base.pathname.replace(/\/$/, "") + path, base.origin);
  if (url.origin !== base.origin) throw new ConnectorError("config", "The request would leave the integration's host");
  const method = (req.method ?? "GET").toUpperCase(), started = Date.now();
  let ok = false;
  try {
    const headers = await restHeaders(db, i, fetchImpl);
    const r = await httpJson(url.toString(), { method, headers: { ...headers, ...(req.body !== undefined ? { "content-type": "application/json" } : {}) }, body: req.body !== undefined ? JSON.stringify(req.body) : undefined, fetchImpl });
    ok = true;
    return { status: r.status, data: r.data };
  } finally { await recordUsage(db, { kind: "api", provider: "rest", integrationId: i.id, runId: req.runId, ok, ms: Date.now() - started }); }
}

/** Signed POST to an outbound-webhook integration, using the same HMAC scheme the suite verifies inbound. */
export async function webhookSend(db: Db, i: Resolved, body: unknown, runId?: string, fetchImpl?: FetchLike) {
  const url = assertSafeUrl(i.config.url ?? "");
  if (!i.secrets.signingSecret) throw new ConnectorError("config", `“${i.name}” has no signing secret`);
  const { signLeadflow } = await import("@/lib/crypto");
  const raw = JSON.stringify(body ?? {}), started = Date.now();
  let ok = false;
  try {
    const r = await httpJson(url.toString(), { method: "POST", headers: { "content-type": "application/json", "x-leadflow-signature": signLeadflow(raw, i.secrets.signingSecret), "x-leadflow-delivery": crypto.randomUUID() }, body: raw, fetchImpl });
    ok = true;
    return { status: r.status, data: r.data };
  } finally { await recordUsage(db, { kind: "api", provider: "webhook", integrationId: i.id, runId, ok, ms: Date.now() - started }); }
}
