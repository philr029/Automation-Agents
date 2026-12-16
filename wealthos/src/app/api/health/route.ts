import { NextResponse } from "next/server";
import { appMode, env } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness and configuration check for uptime monitors. Reveals no data and no secrets. */
export async function GET() {
  const mode = appMode();
  let database: "ok" | "error" | "not_applicable" = "not_applicable";
  if (mode === "supabase") {
    try {
      const res = await fetch(`${env.supabaseUrl()}/auth/v1/health`, { headers: { apikey: env.supabasePublishableKey()! }, signal: AbortSignal.timeout(4000), cache: "no-store" });
      database = res.ok ? "ok" : "error";
    } catch {
      database = "error";
    }
  }
  const ok = mode !== "unconfigured" && database !== "error";
  return NextResponse.json({ status: ok ? "ok" : "degraded", mode, database, scheduler: env.cronSecret() ? "configured" : "not_configured", time: new Date().toISOString() }, { status: ok ? 200 : 503 });
}
