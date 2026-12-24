import "server-only";
import { asService } from "./db";
export class RateLimited extends Error { constructor() { super("Too many attempts. Please wait a few minutes and try again."); } }
/** Fixed window, stored in PostgreSQL so it holds across server instances. */
export async function rateLimit(key: string, max: number, seconds: number) {
  const [r] = await asService((q) => q<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, now(), 1)
     on conflict (key) do update set count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
     returning count`, [key, seconds]));
  if (r!.count > max) throw new RateLimited();
}
