import { audit, dbFor, getSession, needsMfaSetup } from "@/lib/auth";
import { today } from "@/lib/format";
import { modules } from "@/lib/modules";
import { rateLimit } from "@/lib/ratelimit";
import { download, refuse } from "@/lib/respond";
const others = ["org_frameworks", "assessments", "assessment_answers", "assessment_versions", "audit_items", "risk_history", "policies", "policy_versions", "policy_acks", "record_links", "reports", "workflows", "workflow_runs", "integration_checks", "enrolments", "lesson_progress", "attempts", "certificates", "training_seats", "audit_log"];
export async function GET() {
  const s = await getSession(); if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return refuse(401, "Sign in first"); if (s.org.role !== "org_admin") return refuse(403, "Only an administrator can do this");
  try { await rateLimit(`org-export:${s.org.id}`, 5, 3600); } catch { return refuse(429, "Please wait before exporting again"); }
  // Runs as the signed-in person, so row-level security limits it to their organisation. Each query also names it.
  const out = await dbFor(s, async (q) => { const o: Record<string, unknown> = { exported: new Date().toISOString(), organisation: (await q("select id, name, industry, employee_count, plan, created_at from organisations where id = $1", [s.org!.id]))[0] }; for (const t of new Set([...modules.map((m) => m.table), ...others])) o[t] = await q(`select * from ${t} where org_id = $1`, [s.org!.id]); o.files = await q("select id, name, mime, size, sha256, scan_status, created_at from files where org_id = $1", [s.org!.id]); await audit(q, s, "organisation.exported"); return o; });
  return download(JSON.stringify(out, null, 2), `${s.org.name} export ${today()}`, "json");
}
