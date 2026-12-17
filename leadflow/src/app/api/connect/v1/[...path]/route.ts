import { getDb } from "@/db/client";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/store";
import { CONNECT_API_VERSION, handshake, storeReports, verifySiteRequest } from "@/modules/connect/sites";

export const dynamic = "force-dynamic";
const MAX_BODY = 64 * 1024;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/**
 * Connect API v1 for WordPress sites (docs/openapi/connect-v1.yaml). Every request is signed with the
 * site's secret (see src/modules/connect/sites.ts); there is no session and no anonymous route.
 * Failures say nothing about why. Responses contain only what the calling site is entitled to.
 */
async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params, route = `${req.method} ${path.join("/")}`, url = new URL(req.url);
  const ip = clientIp(req.headers), key = req.headers.get("x-prai-key") ?? "none";
  const rl = rateLimit(`connect:${key}:${ip}`, 120, 60_000);
  if (!rl.ok) return json({ error: "rate limited" }, 429, { "Retry-After": String(rl.retryAfterSec) });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "payload too large" }, 413);
  const body = req.method === "GET" ? "" : await req.text();
  if (Buffer.byteLength(body) > MAX_BODY) return json({ error: "payload too large" }, 413);
  const db = await getDb();
  const v = await verifySiteRequest(db, { method: req.method, path: url.pathname, headers: req.headers, body });
  if (!v.ok) {
    // Bad credentials are counted separately so a guessing client is slowed without locking the real site out.
    if (!rateLimit(`connect-fail:${ip}`, 20, 60_000).ok) return json({ error: "rate limited" }, 429);
    await audit(db, "connect-api", "connect.rejected", null, { reason: v.reason, route });
    return json({ error: v.status === 403 ? "forbidden" : "unauthorised" }, v.status);
  }
  let payload: unknown = {};
  if (body) { try { payload = JSON.parse(body); } catch { return json({ error: "invalid json" }, 400); } }
  try {
    switch (route) {
      case "POST handshake": return json(await handshake(db, v.site, payload));
      case "GET status": return json({ ok: true, api_version: CONNECT_API_VERSION, server_time: Math.floor(Date.now() / 1000), site: { id: v.site.id, name: v.site.name, environment: v.site.environment } });
      case "POST reports": return json(await storeReports(db, v.site, payload), 202);
      default: return json({ error: "not found" }, 404);
    }
  } catch (e) {
    if ((e as { name?: string }).name === "ZodError") return json({ error: "invalid request" }, 422);
    return json({ error: "server error" }, 500);
  }
}
export const GET = handle, POST = handle;
