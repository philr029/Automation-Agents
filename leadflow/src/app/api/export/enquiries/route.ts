import { getDb } from "@/db/client";
import { toCsv } from "@/connectors/loose";
import { ENQUIRY_STATUSES, type EnquiryStatus } from "@/domain/types";
import { listEnquiries, parseFilters } from "@/lib/queries";
import { can, getUser } from "@/lib/session";
import { scopeFor } from "@/lib/scope";
import { audit } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user, "export")) return Response.json({ error: "forbidden" }, { status: 403 });
  const db = await getDb(), f = parseFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await listEnquiries(db, { ...f, scope: await scopeFor(db, user), page: 1 }, 5000);
  await audit(db, user.email || user.id, "export.enquiries_csv", null, { rows: rows.length, filters: { days: f.days, source: f.source, department: f.department, status: f.status } });
  const csv = toCsv(rows.map((e) => ({
    reference: `ENQ-${e.ref}`, submitted_at: e.submittedAt, original_source: e.originalSource, ingestion_channel: e.ingestionChannel, website: e.website, form: e.formName,
    contact_name: e.contactName, email: e.email, telephone: e.phone, company: e.company, department: e.department, category: e.category,
    status: ENQUIRY_STATUSES[e.status as EnquiryStatus]?.label ?? e.status, explanation: e.explanation, recommended_action: e.recommendation?.summary,
    match_confidence: e.matchConfidence, dynamics_lead_id: e.dynamicsLeadId, dynamics_task_ids: e.dynamicsTaskIds.join(" "), assigned_owner: e.assignedOwner, source_events: e.eventCount, last_reconciled_at: e.lastReconciledAt,
  })));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leadflow-enquiries-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
}
