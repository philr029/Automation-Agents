import { getDb } from "@/db/client";
import { EnquiryTable, FilterBar } from "@/components/enquiries";
import { Notice, PageHeader, Pager, Stat } from "@/components/ui";
import { crmAvailability } from "@/engine/reconcile";
import { scopeFor } from "@/lib/scope";
import { requireUser } from "@/lib/session";
import { PAGE_SIZE, dashboard, listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "Missing Leads" };

export default async function MissingLeads({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), f = { ...parseFilters(sp, { days: 30 }), scope: await scopeFor(db, user) };
  const { rows, total } = await listEnquiries(db, { ...f, status: ["missing_dynamics_record"], unresolved: true });
  // Oldest first: the longer an enquiry has gone unrecorded, the more urgent it is.
  rows.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
  const unverified = await listEnquiries(db, { ...f, status: ["source_unavailable"], unresolved: true, page: 1 }, 1);
  const waiting = await listEnquiries(db, { ...f, status: ["awaiting_processing"], unresolved: true, page: 1 }, 1);
  const d = await dashboard(db, f), crm = await crmAvailability(db, new Date());
  return (
    <>
      <PageHeader title="Missed Lead Recovery" description="Sales enquiries that were received but have no corresponding record in Dynamics 365." />
      {!crm.available && <Notice tone="bad" text={`Dynamics 365 cannot be checked right now (${crm.reason}). This list may be incomplete.`} />}
      {d.failing.length > 0 && <Notice tone="warn" text={`This list cannot include enquiries from failing sources: ${d.failing.map((s) => s.name).join(", ")}. Zero here does not mean zero missing.`} />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Missing from Dynamics" value={total} tone={total ? "bad" : "ok"} />
        <Stat label="Could not be verified" value={unverified.total} tone={unverified.total ? "bad" : undefined} hint="Dynamics unavailable" href="/enquiries?status=source_unavailable" />
        <Stat label="Recovered" value={d.recovered} tone={d.recovered ? "ok" : undefined} hint="Flagged missing, now accounted for in Dynamics" href={`/enquiries?days=${f.days}&recovered=1`} />
        <Stat label="Still inside processing allowance" value={waiting.total} href="/enquiries?status=awaiting_processing" />
      </div>
      <FilterBar f={f} departments={d.departments} statuses={false} />
      <EnquiryTable rows={rows} showAction />
      <Pager page={f.page ?? 1} total={total} size={PAGE_SIZE} params={{ days: String(f.days), source: f.source, department: f.department, q: f.q }} />
    </>
  );
}
