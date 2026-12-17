import { getDb } from "@/db/client";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { drain, tick } from "@/jobs/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called every minute by cloud infrastructure (Azure Functions timer / Logic App) with the worker secret. */
export async function POST(req: Request) {
  // Bounds both guessing of the secret and accidental hammering by a misconfigured timer.
  const rl = rateLimit(`tick:${clientIp(req.headers)}`, 12, 60_000);
  if (!rl.ok) return Response.json({ error: "too many requests" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!env.workerSecret || env.workerSecret.length < 24 || !safeEqual(token, env.workerSecret)) return Response.json({ error: "unauthorised" }, { status: 401 });
  const db = await getDb();
  await tick(db);
  return Response.json({ ran: await drain(db, 25) });
}
