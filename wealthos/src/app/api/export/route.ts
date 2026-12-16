import { NextResponse } from "next/server";
import { TABLES, type TableName } from "@/lib/data/schema";
import { todayISO } from "@/lib/dates";
import { limit } from "@/lib/security/rate-limit";
import { getContext } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Complete export of the signed-in user's data as JSON (data portability). */
export async function GET() {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!limit("report", ctx.store.userId).allowed) return NextResponse.json({ error: "Too many downloads. Try again in a minute." }, { status: 429 });
  const tables: Record<string, unknown[]> = {};
  for (const t of Object.keys(TABLES) as TableName[]) tables[t] = await ctx.store.list(t, { limit: 100_000, orderBy: "created_at", ascending: true });
  const payload = { app: "PR AI WealthOS", format: 1, exported_on: todayISO(), demonstration_data: ctx.mode === "demo", settings: await ctx.store.getSettings(), tables };
  await ctx.store.insert("audit_log", { action: "export", entity: "all_data", detail: "json" }).catch(() => {});
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="wealthos-export-${todayISO()}.json"`, "Cache-Control": "private, no-store" },
  });
}
