import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { ActionCard } from "@/components/actions";
import { decideBulk } from "@/app/ops-actions";
import { EnquiryTable } from "@/components/enquiries";
import { Notice, PageHeader, Stat } from "@/components/ui";
import { writeGate } from "@/automation/engine";
import { listEnquiries } from "@/lib/queries";
import { can, requireUser } from "@/lib/session";
import { filterByEnquiryScope, scopeFor } from "@/lib/scope";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Approval Centre" };
const TABS = { pending: "Awaiting approval", approved: "Approved, not executed", failed: "Failed", executing: "Outcome unknown", expired: "Expired" } as const;

export default async function Review({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user);
  const tab = (sp.tab in TABS ? sp.tab : "pending") as keyof typeof TABS;
  const all = await filterByEnquiryScope(db, scope, await db.select().from(schema.actions).where(inArray(schema.actions.status, Object.keys(TABS))).orderBy(desc(schema.actions.createdAt)).limit(500));
  const manual = await listEnquiries(db, { scope, status: ["requires_manual_review"], unresolved: true, page: 1 }, 100);
  const st = await getSettings(db);
  const [crm] = (await db.select().from(schema.sources)).filter((s) => s.kind === "dataverse");
  const gate = writeGate(st, crm);
  const shown = all.filter((a) => a.status === tab);
  const enqIds = [...new Set(shown.map((a) => a.enquiryId).filter(Boolean))] as string[];
  const current = new Map((enqIds.length ? await db.select({ id: schema.enquiries.id, contactName: schema.enquiries.contactName, email: schema.enquiries.email, phone: schema.enquiries.phone, company: schema.enquiries.company }).from(schema.enquiries).where(inArray(schema.enquiries.id, enqIds)) : []).map((e) => [e.id, e]));
  const review = can(user, "review"), bulk = review && tab === "pending" && shown.length > 1;
  return (
    <>
      <PageHeader title="Approval Centre" description="Nothing is written to Dynamics 365 until a reviewer approves it here. Approval is recorded with your name in the audit log." />
      <Notice text={sp.notice} />
      {gate && <Notice tone="warn" text={`Dynamics writes are currently blocked: ${gate} Approved actions will wait and can be executed once writes are enabled.`} />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Object.entries(TABS).map(([k, label]) => { const n = all.filter((a) => a.status === k).length; return <Stat key={k} label={label} value={n} tone={k === tab ? "ok" : n && k !== "pending" ? "bad" : n ? "warn" : undefined} href={`/review?tab=${k}`} />; })}
        <Stat label="Enquiries needing manual review" value={manual.total} tone={manual.total ? "warn" : undefined} href="#manual" />
      </div>
      <h2 className="mb-2 text-sm font-semibold">{TABS[tab]} ({shown.length})</h2>
      {bulk && (
        <form id="bulk" action={decideBulk} className="card mb-3 flex flex-wrap items-center gap-3 p-3 text-sm">
          <span className="font-medium">Decide several at once</span>
          <span className="text-slate-600">Tick items below (up to {st.approvals.bulkLimit}). Each one is checked, gated and recorded individually.</span>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="confirm" required /> I have reviewed each selected item</label>
          <input className="input max-w-xs" name="note" placeholder="Note (optional)" maxLength={500} aria-label="Note for all selected" />
          <button className="btn btn-primary btn-sm" name="decision" value="approved">Approve selected</button>
          <button className="btn btn-sm" name="decision" value="rejected">Reject selected</button>
        </form>
      )}
      <div className="space-y-3">{shown.map((a) => <ActionCard key={a.id} a={a} canReview={review} returnTo={`/review?tab=${tab}`} showEnquiry current={a.enquiryId ? current.get(a.enquiryId) : undefined} bulkForm={bulk ? "bulk" : undefined} />)}</div>
      {!shown.length && <p className="card p-6 text-center text-sm text-slate-500">Nothing here.</p>}
      <h2 id="manual" className="mt-8 mb-2 text-sm font-semibold">Enquiries requiring manual review ({manual.total})</h2>
      <p className="mb-2 text-sm text-slate-600">The match to Dynamics or the classification is uncertain. Open the enquiry to compare the records, then resolve or reclassify it. Completed decisions are in the <Link className="link" href="/automation#log">execution log</Link>.</p>
      <EnquiryTable rows={manual.rows} showAction />
    </>
  );
}
