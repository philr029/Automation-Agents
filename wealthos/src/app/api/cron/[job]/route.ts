import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { DemoStore } from "@/lib/data/demo-store";
import { SupabaseStore } from "@/lib/data/supabase-store";
import type { Store } from "@/lib/data/store";
import { appMode, env } from "@/lib/env";
import { getJob } from "@/lib/jobs/registry";
import { runJob } from "@/lib/jobs/runner";
import { limit } from "@/lib/security/rate-limit";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request: NextRequest): boolean {
  const secret = env.cronSecret();
  if (!secret || secret.length < 16) return false; // No secret configured = endpoint closed.
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** Called by the scheduler (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  if (!limit("cron", "cron").allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  if (!authorised(request)) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const { job } = await params;
  if (!getJob(job)) return NextResponse.json({ error: "Unknown job" }, { status: 404 });

  const stores: Store[] = [];
  const mode = appMode();
  if (mode === "demo") stores.push(new DemoStore());
  else if (mode === "supabase") {
    if (!env.supabaseSecretKey()) return NextResponse.json({ error: "SUPABASE_SECRET_KEY is not set" }, { status: 503 });
    const db = createServiceClient();
    const ids = new Set<string>();
    for (const table of ["settings", "accounts"]) {
      const { data, error } = await db.from(table).select("user_id").limit(10_000);
      if (error) return NextResponse.json({ error: "Could not list users" }, { status: 503 });
      for (const r of data ?? []) ids.add(r.user_id as string);
    }
    for (const id of ids) stores.push(new SupabaseStore(db, id));
  } else return NextResponse.json({ error: "Not configured" }, { status: 503 });

  const results = { succeeded: 0, failed: 0, skipped: 0 };
  for (const store of stores) {
    try {
      results[(await runJob(store, job, "schedule")).status]++;
    } catch {
      results.failed++;
    }
  }
  // No financial data and no user identifiers in the response.
  return NextResponse.json({ job, users: stores.length, ...results }, { status: results.failed ? 500 : 200 });
}
