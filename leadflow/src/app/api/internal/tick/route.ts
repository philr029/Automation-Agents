import { getDb } from "@/db/client";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { drain, tick } from "@/jobs/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const strong = (secret: string) => secret.length >= 24;

async function run(req: Request, secrets: string[]) {
  // Bounds both guessing of the secret and accidental hammering by a misconfigured timer.
  const rl = rateLimit(`tick:${clientIp(req.headers)}`, 12, 60_000);
  if (!rl.ok) return Response.json({ error: "too many requests" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  // Every candidate is compared, so timing does not reveal which secret is configured.
  const ok = secrets.filter(strong).map((s) => safeEqual(token, s)).some(Boolean);
  if (!ok) return Response.json({ error: "unauthorised" }, { status: 401 });
  const db = await getDb();
  await tick(db);
  return Response.json({ ran: await drain(db, 25) }, { headers: { "Cache-Control": "no-store" } });
}

/** Called every minute by cloud infrastructure (Azure Functions timer / Logic App) with the worker secret. */
export async function POST(req: Request) {
  return run(req, [env.workerSecret]);
}

/**
 * Same work, for schedulers that can only send GET (Vercel scheduled jobs, see vercel.json and
 * docs/DEPLOYMENT-VERCEL.md). Accepts CRON_SECRET, which Vercel sends as a bearer token, or the worker secret.
 * A request without a valid secret does nothing.
 */
export async function GET(req: Request) {
  return run(req, [env.cronSecret, env.workerSecret]);
}
