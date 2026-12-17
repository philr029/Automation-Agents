import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { deleteView, saveView } from "@/app/platform-actions";
import { getDb, schema } from "@/db/client";
import { EnquiryTable, FilterBar } from "@/components/enquiries";
import { Card, Notice, PageHeader, Pager } from "@/components/ui";
import { scopeFor } from "@/lib/scope";
import { requireUser } from "@/lib/session";
import { PAGE_SIZE, dashboard, listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "Search" };

export default async function Search({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user);
  const f = { ...parseFilters(sp, { days: 365 }), scope };
  const searched = !!(f.q || f.source || f.department || f.status?.length || sp.from || sp.days);
  const { rows, total } = searched ? await listEnquiries(db, f) : { rows: [], total: 0 };
  const { departments } = await dashboard(db, { from: new Date(), scope });
  const views = await db.select().from(schema.savedViews).where(eq(schema.savedViews.userId, user.id)).orderBy(desc(schema.savedViews.createdAt));
  const params = { q: f.q, days: String(f.days), source: f.source, department: f.department, status: f.status?.join(","), from: sp.from, to: sp.to };
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <>
      <PageHeader title="Search" description="Find an enquiry by name, email address, company, telephone number or reference across the last year, and keep searches you use often." />
      <Notice text={sp.notice} />
      <FilterBar f={f} departments={departments} range={{ from: sp.from, to: sp.to }} />
      <div className="grid gap-4 xl:grid-cols-4">
        <div className="min-w-0 xl:col-span-3">
          {searched ? <><h2 className="mb-2 text-sm font-semibold">{total} result{total === 1 ? "" : "s"}</h2><EnquiryTable rows={rows} /><Pager page={f.page ?? 1} total={total} size={PAGE_SIZE} params={params} /></>
            : <p className="card p-6 text-sm text-slate-600">Type a name, email address, company or a reference such as ENQ-123 and choose Apply.{scope !== null && ` Results cover ${scope.join(", ") || "no department"} only.`}</p>}
        </div>
        <div className="space-y-4">
          <Card title="Saved views">
            <ul className="space-y-1.5 text-sm">{views.map((v) => <li key={v.id} className="flex items-center justify-between gap-2"><Link className="link min-w-0 truncate" href={`/search?${v.query}`}>{v.name}</Link>
              <form action={deleteView}><input type="hidden" name="id" value={v.id} /><button className="btn btn-sm" aria-label={`Remove saved view ${v.name}`}>Remove</button></form></li>)}
              {!views.length && <li className="text-slate-500">None yet.</li>}</ul>
            {searched && <form action={saveView} className="mt-3 flex flex-wrap items-end gap-2"><input type="hidden" name="query" value={query} />
              <label className="min-w-0 flex-1"><span className="label">Save this search as</span><input className="input w-full" name="name" required maxLength={60} /></label><button className="btn">Save</button></form>}
            <p className="mt-2 text-xs text-slate-500">Saved views hold the filters, not the results, and are private to you.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
