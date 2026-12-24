/**
 * Fixed-window rate limiter held in process memory.
 *
 * Limitation: state is per server instance, so on a multi-instance or
 * serverless deployment the effective limit is (limit × instances) and resets
 * on cold start. It stops casual abuse and runaway loops; for a hard guarantee
 * swap `hit` for a shared store (e.g. Redis). Supabase Auth applies its own
 * server-side limits to sign-in attempts as well.
 */

interface Window {
  count: number;
  resetAt: number;
}

const windows = new Map<string, Window>();

export interface RateResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function hit(key: string, limit: number, windowMs: number, now = Date.now()): RateResult {
  if (windows.size > 10_000) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
  }
  let w = windows.get(key);
  if (!w || w.resetAt <= now) {
    w = { count: 0, resetAt: now + windowMs };
    windows.set(key, w);
  }
  w.count++;
  return {
    allowed: w.count <= limit,
    remaining: Math.max(0, limit - w.count),
    retryAfterSeconds: Math.ceil((w.resetAt - now) / 1000),
  };
}

export const LIMITS = {
  login: { limit: 8, windowMs: 15 * 60_000 },
  mutation: { limit: 120, windowMs: 60_000 },
  ai: { limit: 20, windowMs: 60_000 },
  report: { limit: 30, windowMs: 60_000 },
  cron: { limit: 30, windowMs: 60_000 },
} as const;

export function limit(kind: keyof typeof LIMITS, who: string): RateResult {
  const l = LIMITS[kind];
  return hit(`${kind}:${who}`, l.limit, l.windowMs);
}

export function _resetForTests(): void {
  windows.clear();
}
