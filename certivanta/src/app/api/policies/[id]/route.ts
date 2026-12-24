import { dbFor, getSession, needsMfaSetup } from "@/lib/auth";
import { fmtDate, today } from "@/lib/format";
import { isId, toCsv } from "@/lib/records";
import { documentDocx } from "@/lib/reports/office";
import { documentPdf } from "@/lib/reports/pdf";
import { download, refuse } from "@/lib/respond";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, p = new URL(req.url).searchParams, s = await getSession(); if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return refuse(401, "Sign in first");
  if (id === "register") { if (s.org.role === "employee") return refuse(403, "You do not have permission to export this"); const rows = await dbFor(s, (q) => q("select p.ref, p.title, p.category, p.status, p.version, o.name as owner, p.review_date, (select count(*) from policy_acks a where a.policy_id = p.id and a.version = p.version) as acks from policies p left join people o on o.id = p.owner_id where p.archived_at is null order by p.ref")); return download(toCsv({ header: ["Ref", "Title", "Category", "Status", "Version", "Owner", "Review date", "Read by"], rows: rows.map((r) => [r.ref, r.title, r.category ?? "", r.status, r.version, r.owner ?? "", r.review_date ?? "", r.acks]) }), `Policies ${today()}`, "csv"); }
  if (!isId(id)) return refuse(404, "Not found"); const v = Number(p.get("version")) || null;
  const x = await dbFor(s, async (q) => { const [a] = await q("select p.*, o.name as owner, u.name as approver from policies p left join people o on o.id = p.owner_id left join users u on u.id = p.approved_by where p.id = $1", [id]); if (!a) return null; if (!v) return a; const [b] = await q("select v.title, v.body, v.version, v.created_at as approved_at, u.name as approver from policy_versions v left join users u on u.id = v.approved_by where policy_id = $1 and version = $2", [id, v]); return b ? { ...a, ...b, status: "approved" } : null; }); if (!x) return refuse(404, "Not found");
  const doc = { title: x.title, org: s.org.name, body: x.body, demo: s.org.isDemo, meta: [`${x.ref}, version ${x.version}`, `Status: ${x.status.replace("_", " ")}`, x.owner && `Owner: ${x.owner}`, x.approver && `Approved by ${x.approver} on ${fmtDate(x.approved_at)}`, x.review_date && `Review by ${fmtDate(x.review_date)}`].filter(Boolean) as string[] };
  return p.get("format") === "docx" ? download(await documentDocx(doc), x.title, "docx") : download(await documentPdf(doc), x.title, "pdf");
}
