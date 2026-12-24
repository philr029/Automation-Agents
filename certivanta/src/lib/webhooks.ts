import "server-only";
import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { appUrl } from "./brand";
import { decrypt } from "./crypto";
import { asService } from "./db";

/** True for any address that is not on the public internet. Stops webhooks being pointed at internal services. */
export function isPrivate(ip: string): boolean {
  if (isIP(ip) === 4) { const [a, b] = ip.split(".").map(Number) as [number, number]; return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)); }
  const v = ip.toLowerCase(); if (v.startsWith("::ffff:")) { const t = v.slice(7); return isIP(t) !== 4 || isPrivate(t); }
  return !/^[23]/.test(v);
}
export async function checkHook(url: string) {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.username || (u.port && u.port !== "443")) throw new Error("Use an https address on the standard port.");
  const found = isIP(u.hostname.replace(/[[\]]/g, "")) ? [{ address: u.hostname.replace(/[[\]]/g, ""), family: isIP(u.hostname.replace(/[[\]]/g, "")) }] : await lookup(u.hostname, { all: true });
  if (!found.length || found.some((a) => isPrivate(a.address))) throw new Error("That address is not on the public internet.");
  return { u, ip: found[0]! };
}
export async function sendHook(orgId: string, event: string, ref: string, href: string) {
  const [row] = await asService((q) => q("select secret from integrations where org_id = $1 and provider = 'power-automate' and status <> 'disconnected'", [orgId]));
  if (!row?.secret) return;
  const { url, key } = JSON.parse(decrypt(row.secret)) as { url: string; key: string }; let error: string | null = null;
  try {
    const { u, ip } = await checkHook(url), body = JSON.stringify({ event, ref, link: appUrl() + href, at: new Date().toISOString() }), t = Math.floor(Date.now() / 1000);
    const status = await new Promise<number>((ok, no) => {
      // Connects to the address that was checked, so DNS cannot change between the check and the call. Redirects are not followed.
      const r = request({ host: u.hostname, servername: u.hostname, path: u.pathname + u.search, method: "POST", timeout: 8000, lookup: (_h, o: any, cb: any) => (o.all ? cb(null, [ip]) : cb(null, ip.address, ip.family)), headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "x-certivanta-signature": `t=${t},v1=${createHmac("sha256", key).update(`${t}.${body}`).digest("hex")}` } }, (x) => { x.resume(); ok(x.statusCode ?? 0); });
      r.on("error", no); r.on("timeout", () => r.destroy(new Error("Timed out"))); r.end(body);
    });
    if (status >= 300) error = `The address answered with ${status}.`;
  } catch (e) { error = (e as Error).message.slice(0, 200); }
  await asService((q) => q("update integrations set last_error = $2, last_sync_at = case when $2::text is null then now() else last_sync_at end where org_id = $1 and provider = 'power-automate'", [orgId, error]));
}
