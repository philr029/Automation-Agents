import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { ActionCard } from "@/components/actions";
import { EnquiryTable } from "@/components/enquiries";
import { Notice, PageHeader, Stat } from "@/components/ui";
import { writeGate } from "@/automation/engine";
import { listEnquiries } from "@/lib/queries";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Review Queue" };
const TABS = { pending: "Awaiting approval", approved: "Approved, not executed", failed: "Failed", executing: "Outcome unknown" } as const;

export default async function Review({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb();
  const tab = (sp.tab in TABS ? sp.tab : "pending") as keyof typeof TABS;
  const all = await db.select().from(schema.actions).where(inArray(schema.actions.status, Object.keys(TABS))).orderBy(desc(schema.actions.createdAt)).limit(500);
  const manual = await listEnquiries(db, { status: ["requires_manual_review"], unresolved: true, page: 1 }, 100);
  const st = await getSettings(db);
  const [crm] = (await db.select().from(schema.sources)).filter((s) => s.kind === "dataverse");
  const gate = writeGate(st, crm);
  const shown = all.filter((a) => a.status === tab);
  return (
    <>
      <PageHeader title="Review Queue" description="Nothing is written to Dynamics 365 until a reviewer approves it here. Approval is recorded with your name in the audit log." />
      <Notice text={sp.notice} />
      {gate && <Notice tone="warn" text={`Dynamics writes are currently blocked: ${gate} Approved actions will wait and can be executed once writes are enabled.`} />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {Object.entries(TABS).map(([k, label]) => { const n = all.filter((a) => a.status === k).length; return <Stat key={k} label={label} value={n} tone={k === tab ? "ok" : n && k !== "pending" ? "bad" : n ? "warn" : undefined} href={`/review?tab=${k}`} />; })}
        <Stat label="Enquiries needing manual review" value={manual.total} tone={manual.total ? "warn" : undefined} href="#manual" />
      </div>
      <h2 className="mb-2 text-sm font-semibold">{TABS[tab]} ({shown.length})</h2>
      <div className="space-y-3">{shown.map((a) => <ActionCard key={a.id} a={a} canReview={can(user, "review")} returnTo={`/review?tab=${tab}`} showEnquiry />)}</div>
      {!shown.length && <p className="card p-6 text-center text-sm text-slate-500">Nothing here.</p>}
      <h2 id="manual" className="mt-8 mb-2 text-sm font-semibold">Enquiries requiring manual review ({manual.total})</h2>
      <p className="mb-2 text-sm text-slate-600">The match to Dynamics or the classification is uncertain. Open the enquiry to compare the records, then resolve or reclassify it. Completed decisions are in the <Link className="link" href="/automation#log">execution log</Link>.</p>
      <EnquiryTable rows={manual.rows} showAction />
    </>
  );
}
