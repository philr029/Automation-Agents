import { getDb } from "@/db/client";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { drain, tick } from "@/jobs/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called every minute by cloud infrastructure (Azure Functions timer / Logic App) with the worker secret. */
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!env.workerSecret || env.workerSecret.length < 24 || !safeEqual(token, env.workerSecret)) return Response.json({ error: "unauthorised" }, { status: 401 });
  const db = await getDb();
  await tick(db);
  return Response.json({ ran: await drain(db, 25) });
}
