import { NextResponse, type NextRequest } from "next/server";
import { loadDataset } from "@/lib/insights";
import { buildReport, isReportKey } from "@/lib/reports/build";
import { reportToCsv, reportToPdf, reportToXlsx } from "@/lib/reports/formats";
import { limit } from "@/lib/security/rate-limit";
import { getContext } from "@/lib/session";

export const dynamic = "force-dynamic";

const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ report: string }> }) {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!limit("report", ctx.store.userId).allowed) return NextResponse.json({ error: "Too many downloads. Try again in a minute." }, { status: 429 });
  const { report } = await params;
  const format = request.nextUrl.searchParams.get("format") ?? "pdf";
  if (!isReportKey(report) || !(format in TYPES)) return NextResponse.json({ error: "Unknown report or format" }, { status: 404 });

  const built = buildReport(report, await loadDataset(ctx.store), ctx.mode === "demo");
  const body: BodyInit = format === "csv" ? reportToCsv(built) : format === "xlsx" ? Buffer.from(reportToXlsx(built)) : Buffer.from(await reportToPdf(built));
  await ctx.store.insert("audit_log", { action: "export", entity: `report:${report}`, detail: format }).catch(() => {});
  return new NextResponse(body, {
    headers: {
      "Content-Type": TYPES[format as keyof typeof TYPES],
      "Content-Disposition": `attachment; filename="wealthos-${report.replace(/_/g, "-")}-${built.generatedOn}.${format}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
