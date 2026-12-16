import { getDb } from "@/db/client";
import { EnquiryTable, FilterBar } from "@/components/enquiries";
import { PageHeader, Pager, Stat } from "@/components/ui";
import { PAGE_SIZE, dashboard, listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "Validation Centre" };
const VIEWS: Record<string, { label: string; status?: string[]; flag?: string }> = {
  all: { label: "All validation issues", status: ["incomplete_information", "incorrect_field_mapping", "incorrect_assignment", "unassigned_lead"] },
  incomplete: { label: "Incomplete information", status: ["incomplete_information"] },
  mapping: { label: "Incorrect field mapping", status: ["incorrect_field_mapping"] },
  assignment: { label: "Assignment problems", status: ["incorrect_assignment", "unassigned_lead"] },
  email: { label: "Invalid email", flag: "invalid_email" },
  phone: { label: "Invalid telephone", flag: "invalid_phone" },
  extraction: { label: "Low extraction confidence", flag: "low_extraction_confidence" },
  mail_failed: { label: "Website mail failed", flag: "mail_failed" },
};

export default async function Validation({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams, db = await getDb(), f = parseFilters(sp, { days: 30 });
  const view = sp.view in VIEWS ? sp.view : "all", v = VIEWS[view];
  const counts = Object.fromEntries(await Promise.all(Object.entries(VIEWS).map(async ([k, x]) => [k, (await listEnquiries(db, { ...f, status: x.status, flag: x.flag, unresolved: true, page: 1 }, 1)).total] as const)));
  const { rows, total } = await listEnquiries(db, { ...f, status: v.status, flag: v.flag, unresolved: true });
  const { departments } = await dashboard(db, { from: new Date() });
  return (
    <>
      <PageHeader title="Validation Centre" description="Enquiries whose details are incomplete, invalid, mapped to the wrong Dynamics fields or assigned to the wrong owner." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {Object.entries(VIEWS).map(([k, x]) => <Stat key={k} label={x.label} value={counts[k]} tone={k === view ? "ok" : counts[k] ? "warn" : undefined} href={`/validation?view=${k}&days=${f.days}`} />)}
      </div>
      <FilterBar f={f} departments={departments} statuses={false} extra={<input type="hidden" name="view" value={view} />} />
      <h2 className="mb-2 text-sm font-semibold">{v.label} ({total})</h2>
      <EnquiryTable rows={rows} showAction />
      <Pager page={f.page ?? 1} total={total} size={PAGE_SIZE} params={{ view, days: String(f.days), source: f.source, department: f.department, q: f.q }} />
    </>
  );
}
