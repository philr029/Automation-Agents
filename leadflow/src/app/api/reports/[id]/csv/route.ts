import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { can, getUser } from "@/lib/session";
import { scopeFor } from "@/lib/scope";
import { reportCsv, type DailyReport } from "@/reports/daily";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return Response.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user, "export")) return Response.json({ error: "forbidden" }, { status: 403 });
  if ((await scopeFor(await getDb(), user)) !== null) return Response.json({ error: "forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  const [r] = /^[0-9a-f-]{36}$/.test(id) ? await (await getDb()).select().from(schema.reports).where(eq(schema.reports.id, id)) : [];
  if (!r) return Response.json({ error: "not found" }, { status: 404 });
  return new Response(reportCsv(r.data as unknown as DailyReport) || "reference\r\n", { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leadflow-report-${r.reportDate}.csv"`, "Cache-Control": "no-store" } });
}
