import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

export const dynamic = "force-dynamic";

/** Liveness/readiness probe for the hosting platform. Reveals nothing beyond up/down. */
export async function GET() {
  try { await (await getDb()).execute(sql`select 1`); return Response.json({ ok: true }); }
  catch { return Response.json({ ok: false }, { status: 503 }); }
}
