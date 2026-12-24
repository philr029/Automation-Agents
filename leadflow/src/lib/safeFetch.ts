/**
 * Fetch a page from a host that came from untrusted data (an enquirer's email domain) without letting it reach
 * anything internal (server-side request forgery). The rules:
 *  - https on port 443 only, no credentials in the URL, GET only, no cookies or authorisation headers;
 *  - the host name is resolved first and every address it resolves to must be public;
 *  - the connection is then made to that exact validated address (so a second DNS answer cannot redirect it);
 *  - redirects are not followed automatically: each one (at most three) goes through the same checks;
 *  - a short timeout and a small cap on how much of the response is read.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { assertOutboundAllowed } from "@/lib/http";

export class UnsafeUrlError extends Error {}
export type Pinned = { status: number; location?: string; contentType?: string; body: string };
export type SafeFetchDeps = { lookup?: (host: string) => Promise<string[]>; fetchPinned?: (url: URL, address: string, opts: { timeoutMs: number; maxBytes: number }) => Promise<Pinned> };

const v4 = (ip: string) => ip.split(".").map(Number);
/** True for loopback, private, link-local, carrier-grade NAT, metadata, multicast, reserved and documentation ranges. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b, c] = v4(ip);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100)
      || (a === 203 && b === 0 && c === 113) || a >= 224;
  }
  if (kind === 6) {
    const x = ip.toLowerCase().split("%")[0];
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
    if (mapped) return isPrivateAddress(mapped);
    if (x.startsWith("::ffff:")) return true; // hex-form mapped addresses: refuse rather than decode
    return x === "::" || x === "::1" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("ff") || x.startsWith("64:ff9b") || x.startsWith("2001:db8") || x.startsWith("2002:") || x.startsWith("2001:0:") || x.startsWith("2001::");
  }
  return true; // not an IP address at all
}

export function assertPublicHttpsUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UnsafeUrlError("not a valid address"); }
  if (u.protocol !== "https:") throw new UnsafeUrlError("only https is allowed");
  if (u.port && u.port !== "443") throw new UnsafeUrlError("only the standard https port is allowed");
  if (u.username || u.password) throw new UnsafeUrlError("addresses containing credentials are not allowed");
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(h)) throw new UnsafeUrlError("numeric addresses are not allowed");
  if (!h.includes(".") || /\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|example)$/.test(h) || h === "localhost") throw new UnsafeUrlError("that host name is not a public one");
  return u;
}

async function defaultLookup(host: string): Promise<string[]> { return (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address); }

function defaultFetchPinned(url: URL, address: string, opts: { timeoutMs: number; maxBytes: number }): Promise<Pinned> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: url.hostname, servername: url.hostname, port: 443, path: `${url.pathname}${url.search}`, method: "GET", timeout: opts.timeoutMs, agent: false,
      headers: { "user-agent": "LeadFlow-website-check", accept: "text/html,*/*;q=0.1", "accept-encoding": "identity" },
      // Connect to the address that was validated, whatever DNS says now. TLS still verifies the certificate against the host name.
      lookup: (_h, _o, cb) => (cb as (e: Error | null, a: string, f: number) => void)(null, address, isIP(address)),
    }, (res) => {
      const chunks: Buffer[] = []; let size = 0;
      const done = () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, contentType: String(res.headers["content-type"] ?? ""), body: Buffer.concat(chunks).toString("utf8") });
      res.on("data", (c: Buffer) => { size += c.length; if (size <= opts.maxBytes) chunks.push(c); else { res.destroy(); done(); } });
      res.on("end", done); res.on("error", () => done());
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", (e) => reject(e));
    req.end();
  });
}

export type SafeResult = { ok: boolean; status?: number; finalHost?: string; body?: string; contentType?: string; error?: string };

export async function safeFetch(raw: string, deps: SafeFetchDeps = {}, opts: { timeoutMs?: number; maxBytes?: number; maxRedirects?: number } = {}): Promise<SafeResult> {
  if (!deps.lookup || !deps.fetchPinned) assertOutboundAllowed();
  const lookup = deps.lookup ?? defaultLookup, fetchPinned = deps.fetchPinned ?? defaultFetchPinned;
  const o = { timeoutMs: opts.timeoutMs ?? 5000, maxBytes: opts.maxBytes ?? 65536 };
  let target = raw;
  try {
    for (let hop = 0; hop <= (opts.maxRedirects ?? 3); hop++) {
      const url = assertPublicHttpsUrl(target);
      let addrs: string[];
      try { addrs = await lookup(url.hostname); } catch { return { ok: false, error: "the host name does not resolve" }; }
      if (!addrs.length) return { ok: false, error: "the host name does not resolve" };
      if (addrs.some(isPrivateAddress)) throw new UnsafeUrlError("the host resolves to a private or reserved address");
      const res = await fetchPinned(url, addrs[0], o);
      if (res.status >= 300 && res.status < 400 && res.location) { target = new URL(res.location, url).toString(); continue; }
      return { ok: res.status >= 200 && res.status < 400, status: res.status, finalHost: url.hostname, body: res.body.slice(0, o.maxBytes), contentType: res.contentType };
    }
    return { ok: false, error: "too many redirects" };
  } catch (e) {
    if (e instanceof UnsafeUrlError) return { ok: false, error: `refused: ${e.message}` };
    return { ok: false, error: "the site could not be reached" };
  }
}
