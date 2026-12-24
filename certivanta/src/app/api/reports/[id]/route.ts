import { audit, dbFor, getSession, needsMfaSetup } from "@/lib/auth";
import { isId } from "@/lib/records";
import type { ReportDoc } from "@/lib/reports/data";
import { reportCsv, reportDocx, reportXlsx } from "@/lib/reports/office";
import { reportPdf } from "@/lib/reports/pdf";
import { download, refuse } from "@/lib/respond";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, f = new URL(req.url).searchParams.get("format") ?? "pdf", s = await getSession(); if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return refuse(401, "Sign in first"); if (!isId(id)) return refuse(404, "Not found");
  const r = await dbFor(s, async (q) => { const [x] = await q("select r.*, u.name as approver from reports r left join users u on u.id = r.approved_by where r.id = $1", [id]); if (x) await audit(q, s, "reports.downloaded", "reports", id, { format: f }); return x; }); if (!r) return refuse(404, "Not found");
  const d = r.snapshot as ReportDoc, m = { ref: r.ref, version: r.version, approvedBy: r.approver, approvedAt: r.approved_at }, name = `${r.ref} ${r.title}`;
  return f === "docx" ? download(await reportDocx(d, m), name, "docx") : f === "xlsx" ? download(await reportXlsx(d, m), name, "xlsx") : f === "csv" ? download(reportCsv(d), name, "csv") : download(await reportPdf(d, m), name, "pdf");
}
