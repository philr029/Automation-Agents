import { audit, dbFor, getSession, needsMfaSetup, type OrgSession } from "@/lib/auth";
import { rateLimit, RateLimited } from "@/lib/ratelimit";
import { buildReport, reportTypes, toCsv, toPdf, type ReportType } from "@/lib/reports";
export async function GET(req: Request, { params }: { params: Promise<{ type: string }> }) {
  const s = await getSession(), [type, format] = (await params).type.split(".");
  if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return new Response("Sign in first", { status: 401 });
  if (!Object.hasOwn(reportTypes, type ?? "") || (format !== "pdf" && format !== "csv")) return new Response("Not found", { status: 404 });
  try { await rateLimit(`report:${s.userId}`, 60, 3600); } catch (e) { if (e instanceof RateLimited) return new Response(e.message, { status: 429 }); throw e; }
  const r = await buildReport(s as OrgSession, type as ReportType), body = format === "csv" ? toCsv(r) : new Uint8Array(await toPdf(r, s.org.name, s.org.isDemo));
  await dbFor(s, (q) => audit(q, s, "report.downloaded", "report", `${type}.${format}`));
  return new Response(body, { headers: { "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/pdf", "content-disposition": `attachment; filename="sentinelpatch-${type}-${new Date().toISOString().slice(0, 10)}.${format}"`, "cache-control": "private, no-store" } });
}
