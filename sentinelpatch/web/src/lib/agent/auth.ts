import "server-only";
import { createHash, createPublicKey, verify } from "node:crypto";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import { asService } from "../db";
import { rateLimit, RateLimited } from "../ratelimit";
/**
 * Device requests are signed with the device's own key, on top of TLS. This works behind any proxy or load balancer, and a copied request is useless:
 * the signature covers the path, time, body and a one-time value.
 */
export class AgentError extends Error { constructor(public status: number, message: string) { super(message); } }
export const MAX_BODY = 4 * 1024 * 1024, MAX_INFLATED = 24 * 1024 * 1024, SKEW = 300;
export const signingText = (method: string, path: string, ts: string, nonce: string, body: Uint8Array) => ["SP1", method, path, ts, nonce, createHash("sha256").update(body).digest("hex")].join("\n");
export async function readBody(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw new AgentError(413, "The request is too large.");
  const parts: Uint8Array[] = []; let n = 0;
  if (req.body) for await (const c of req.body as any) { n += c.length; if (n > MAX_BODY) throw new AgentError(413, "The request is too large."); parts.push(c); }
  return Buffer.concat(parts);
}
export async function json(req: Request, raw: Buffer): Promise<any> {
  try { const b = req.headers.get("content-encoding") === "gzip" ? await promisify(gunzip)(raw, { maxOutputLength: MAX_INFLATED }) : raw; return JSON.parse(b.toString("utf8")); } catch { throw new AgentError(400, "The request could not be read."); }
}
export type Device = { deviceId: string; orgId: string; serial: string };
export async function verifyDevice(req: Request, raw: Buffer): Promise<Device> {
  const h = (k: string) => req.headers.get(`x-sp-${k}`) ?? "", serial = h("serial").toLowerCase(), ts = h("timestamp"), nonce = h("nonce"), sig = h("signature"), no = new AgentError(401, "This device is not recognised.");
  if (!/^[0-9a-f]{32}$/.test(serial) || !/^\d{10}$/.test(ts) || !/^[A-Za-z0-9_-]{22,64}$/.test(nonce) || !sig) throw no;
  const [c] = await asService((q) => q("select c.*, d.status from device_certs c join devices d on d.id = c.device_id where c.serial = $1", [serial]));
  if (!c) throw no;
  let ok = false;
  try { ok = verify("sha256", Buffer.from(signingText(req.method, new URL(req.url).pathname, ts, nonce, raw)), { key: createPublicKey({ key: Buffer.from(c.public_key, "base64"), format: "der", type: "spki" }), dsaEncoding: "der" }, Buffer.from(sig, "base64")); } catch { /* malformed signature */ }
  if (!ok) throw no;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > SKEW) throw new AgentError(401, "The device clock is wrong by more than five minutes.");
  if (c.status !== "active" || c.revoked_at) throw new AgentError(403, "This device has been removed. Enrol it again to continue.");
  if (new Date(c.not_after) < new Date()) throw new AgentError(403, "The device certificate has expired. Enrol the device again.");
  const fresh = await asService(async (q) => {
    const r = await q("insert into device_nonces (device_id, nonce) values ($1,$2) on conflict do nothing returning 1", [c.device_id, nonce]);
    if (r.length && !c.first_used_at) { // First use of a new certificate retires the ones before it.
      await q("update device_certs set first_used_at = now() where serial = $1", [serial]);
      await q("update device_certs set revoked_at = now(), revoked_reason = 'replaced' where device_id = $1 and serial <> $2 and revoked_at is null and created_at < $3", [c.device_id, serial, c.created_at]);
    }
    return r.length;
  });
  if (!fresh) throw new AgentError(401, "This request has already been used.");
  await rateLimit(`device:${c.device_id}`, 60, 3600);
  return { deviceId: c.device_id, orgId: c.org_id, serial };
}
/** Wraps every device route: known problems become short JSON messages and everything else is hidden. */
export const agentRoute = (fn: (req: Request) => Promise<unknown>) => async (req: Request) => {
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  try { return reply(200, await fn(req)); } catch (e) {
    if (e instanceof AgentError) return reply(e.status, { error: e.message });
    if (e instanceof RateLimited) return reply(429, { error: "Too many requests. Try again later." });
    console.error("agent request failed", (e as any).code ?? "", (e as Error).message); return reply(500, { error: "The server could not process this. Try again later." });
  }
};
