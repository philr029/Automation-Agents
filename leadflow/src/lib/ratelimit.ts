/**
 * Fixed-window rate limiter, per process. Good enough to blunt abuse of the public webhook and
 * sign-in endpoints on one instance; put Azure Front Door / API Management in front for a global limit.
 */
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfterSec: number } {
  if (buckets.size > 10_000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return { ok: true, retryAfterSec: 0 }; }
  b.n++;
  return { ok: b.n <= limit, retryAfterSec: Math.ceil((b.reset - now) / 1000) };
}
export const clientIp = (h: Headers) => (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
