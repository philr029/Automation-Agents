import { reconcileHistorical, reconcileNow } from "@/app/actions";
import { getDb } from "@/db/client";
import { EnquiryTable, FilterBar } from "@/components/enquiries";
import { Card, Notice, PageHeader, Pager, isoDay } from "@/components/ui";
import { EXCEPTION_STATUSES } from "@/domain/types";
import { crmAvailability } from "@/engine/reconcile";
import { PAGE_SIZE, dashboard, listEnquiries, parseFilters } from "@/lib/queries";
import { can, requireUser } from "@/lib/session";
import { scopeFor } from "@/lib/scope";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Lead Reconciliation" };

export default async function Reconciliation({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user);
  const f = parseFilters(sp, { days: 30 });
  const { rows, total } = await listEnquiries(db, { ...f, scope, status: f.status ?? [...EXCEPTION_STATUSES, "awaiting_processing"], unresolved: true });
  const { departments } = await dashboard(db, { from: new Date(), scope });
  const crm = await crmAvailability(db, new Date()), m = (await getSettings(db)).matching;
  const today = isoDay(), weekAgo = isoDay(7);
  return (
    <>
      <PageHeader title="Lead Reconciliation" description="Every open enquiry that is not yet confirmed as correctly handled in Dynamics 365, with the reason and the recommended next step.">
        {can(user, "review") && <form action={reconcileNow}><input type="hidden" name="returnTo" value="/reconciliation" /><button className="btn btn-primary">Reconcile now</button></form>}
      </PageHeader>
      <Notice text={sp.notice} />
      {!crm.available && <Notice tone="bad" text={`Dynamics 365 cannot be checked: ${crm.reason}. Enquiries are marked “Source unavailable” — they are not confirmed as present or missing.`} />}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="How matching works">
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>A shared identifier (submission id, ticket number, lead id) is conclusive.</li>
            <li>Otherwise the same person <b>and</b> a lead created between {m.crmWindowHoursBefore} h before and {m.crmWindowHoursAfter} h after the enquiry are both required. An email match alone never reconciles an enquiry.</li>
            <li>Each Dynamics lead can account for one enquiry only, so repeat customers are not hidden.</li>
            <li>Match at {Math.round(m.crmMatchThreshold * 100)}% or above; {Math.round(m.crmReviewThreshold * 100)}–{Math.round(m.crmMatchThreshold * 100)}% goes to manual review. New enquiries wait {m.processingGraceMinutes} min before being reported missing.</li>
          </ul>
        </Card>
        {can(user, "review") && (
          <Card title="Historical reconciliation">
            <p className="mb-3 text-sm text-slate-600">Re-fetch every source for a date range and reconcile it again. Existing records are not duplicated.</p>
            <form action={reconcileHistorical} className="flex flex-wrap items-end gap-3">
              <label><span className="label">From</span><input type="date" name="from" className="input" defaultValue={weekAgo} required /></label>
              <label><span className="label">To</span><input type="date" name="to" className="input" defaultValue={today} required /></label>
              <button className="btn">Queue reconciliation</button>
            </form>
          </Card>
        )}
      </div>
      <FilterBar f={f} departments={departments} />
      <EnquiryTable rows={rows} showAction />
      <Pager page={f.page ?? 1} total={total} size={PAGE_SIZE} params={{ days: String(f.days), source: f.source, department: f.department, status: f.status?.join(","), q: f.q }} />
    </>
  );
}
