import { isDemo } from "@/lib/setup";

/** Typed connector failures so the monitor can tell "no data" from "could not ask". */
export class ConnectorError extends Error {
  constructor(public kind: "auth" | "throttled" | "unavailable" | "config" | "protocol", message: string, public retryAfterSec?: number) { super(message); }
}

export type FetchLike = typeof fetch;

/** Demo mode makes no outbound connection of any kind: every network call site goes through this check. */
export function assertOutboundAllowed() {
  if (isDemo()) throw new ConnectorError("config", "Outbound connections are switched off in demo mode. Nothing leaves this deployment.");
}
/** The only place the global fetch is used. Call sites default to this instead of `fetch`. */
export const netFetch: FetchLike = (input, init) => { assertOutboundAllowed(); return fetch(input, init); };

/** JSON request with timeout and uniform error mapping. Never logs headers or bodies. */
export async function httpJson<T = unknown>(url: string, init: RequestInit & { fetchImpl?: FetchLike; timeoutMs?: number } = {}):
  Promise<{ data: T; headers: Headers; status: number }> {
  const { fetchImpl = netFetch, timeoutMs = 30_000, ...rest } = init;
  let res: Response;
  try {
    res = await fetchImpl(url, { ...rest, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
  } catch (e) {
    throw new ConnectorError("unavailable", `Request to ${new URL(url).host} failed: ${(e as Error).message}`);
  }
  if (res.status === 401 || res.status === 403)
    throw new ConnectorError("auth", `${new URL(url).host} rejected the credentials (HTTP ${res.status}). Check that they have not expired or been revoked.`);
  if (res.status === 429) {
    const ra = Number(res.headers.get("retry-after"));
    throw new ConnectorError("throttled", `${new URL(url).host} is rate limiting requests (HTTP 429)`, Number.isFinite(ra) && ra > 0 ? ra : 60);
  }
  if (res.status >= 500) throw new ConnectorError("unavailable", `${new URL(url).host} returned HTTP ${res.status}`);
  if (!res.ok) throw new ConnectorError("protocol", `${new URL(url).host} returned HTTP ${res.status}`);
  const text = await res.text();
  try { return { data: (text ? JSON.parse(text) : null) as T, headers: res.headers, status: res.status }; }
  catch { throw new ConnectorError("protocol", `${new URL(url).host} returned a non-JSON response`); }
}

/** Connector URLs must be https and must not point at private address space (SSRF guard for admin-entered hosts). */
export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ConnectorError("config", "Not a valid URL"); }
  if (u.protocol !== "https:") throw new ConnectorError("config", "Only https URLs are allowed");
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1|\[?f[cd])/.test(h))
    throw new ConnectorError("config", "Private or loopback addresses are not allowed");
  return u;
}
