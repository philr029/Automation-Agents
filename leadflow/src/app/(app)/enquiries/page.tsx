import { getDb } from "@/db/client";
import { EnquiryTable, FilterBar } from "@/components/enquiries";
import { PageHeader, Pager } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { PAGE_SIZE, dashboard, listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "All Enquiries" };

export default async function Enquiries({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, f = parseFilters(sp, { days: 30 }), db = await getDb();
  const { rows, total } = await listEnquiries(db, f);
  const { departments } = await dashboard(db, { from: new Date() });
  const q = new URLSearchParams(Object.entries({ days: String(f.days), source: f.source, department: f.department, status: f.status?.join(","), q: f.q }).filter(([, v]) => v) as [string, string][]);
  return (
    <>
      <PageHeader title="All Enquiries" description="One row per unique enquiry. Related source events (form entry, email notification, ticket) are grouped under it.">
        {can(user, "export") && <a className="btn" href={`/api/export/enquiries?${q}`}>Export CSV</a>}
      </PageHeader>
      <FilterBar f={f} departments={departments} />
      <EnquiryTable rows={rows} />
      <Pager page={f.page ?? 1} total={total} size={PAGE_SIZE} params={Object.fromEntries(q)} />
    </>
  );
}
