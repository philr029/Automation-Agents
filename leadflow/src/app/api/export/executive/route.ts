import { getDb } from "@/db/client";
import { toCsv } from "@/connectors/loose";
import { execCsvRows, executiveReport } from "@/reports/executive";
import { can, getUser } from "@/lib/session";
import { scopeFor } from "@/lib/scope";
import { audit } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user, "export")) return Response.json({ error: "forbidden" }, { status: 403 });
  const db = await getDb(), d = Number(new URL(req.url).searchParams.get("days")), days = [7, 30, 90, 365].includes(d) ? d : 30;
  const r = await executiveReport(db, { days, scope: await scopeFor(db, user) });
  await audit(db, user.email || user.id, "export.executive_csv", null, { days });
  const rows = [...execCsvRows(r), ...r.incomplete.map((t) => ({ metric: "INCOMPLETE DATA", note: t })), ...r.assumptions.map((t) => ({ metric: "ASSUMPTION", note: t }))];
  return new Response(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leadflow-executive-${r.from}-to-${r.to}.csv"`, "Cache-Control": "no-store" } });
}
