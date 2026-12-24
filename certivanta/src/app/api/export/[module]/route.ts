import { audit, dbFor, needsMfaSetup, getSession } from "@/lib/auth";
import { today } from "@/lib/format";
import { moduleByKey } from "@/lib/modules";
import { exportTable, listRecords, toCsv } from "@/lib/records";
import { tableXlsx } from "@/lib/reports/office";
import { download, refuse } from "@/lib/respond";
export async function GET(req: Request, { params }: { params: Promise<{ module: string }> }) {
  const { module } = await params, p = new URL(req.url).searchParams, platform = p.get("scope") === "platform", m = moduleByKey(platform ? "platform" : "org", module), s = await getSession();
  if (!s || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return refuse(401, "Sign in first"); if (!m) return refuse(404, "Not found");
  if (platform ? !s.platformRole || (m.adminOnly && s.platformRole === "consultant") : !s.org || (s.org.role === "employee" && module !== "incidents")) return refuse(403, "You do not have permission to export this");
  const { rows, total } = await dbFor(s, async (q) => { const r = await listRecords(q, m, { all: true, q: p.get("q") ?? "", archived: !!p.get("archived"), filters: Object.fromEntries(p) }); await audit(q, s, "export", module, null, { rows: r.total }, platform); return r; });
  if (total > rows.length) return refuse(413, "That is too many rows for one export. Add a filter and try again."); const t = exportTable(m, rows), name = `${m.title} ${today()}`;
  return p.get("format") === "xlsx" ? download(await tableXlsx([{ name: m.title, ...t }]), name, "xlsx") : download(toCsv(t), name, "csv");
}
