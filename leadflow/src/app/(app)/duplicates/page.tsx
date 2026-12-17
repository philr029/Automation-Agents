import Link from "next/link";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { ActionCard } from "@/components/actions";
import { EnquiryTable } from "@/components/enquiries";
import { Badge, Card, Notice, PageHeader, Stat, Table, fmt, sourceLabel } from "@/components/ui";
import { listEnquiries, parseFilters } from "@/lib/queries";
import { can, requireUser } from "@/lib/session";
import { filterByEnquiryScope, scopeFor } from "@/lib/scope";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Duplicate Detection" };

export default async function Duplicates({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user), f = { ...parseFilters(sp, { days: 30 }), scope };
  const { sourceEvents: ev, enquiries: en, actions } = schema;
  const groups = await db.select({ id: en.id, ref: en.ref, contact: en.contactName, email: en.email, source: en.originalSource, submittedAt: en.submittedAt, n: sql<number>`count(*)::int`, channels: sql<string[]>`array_agg(distinct ${ev.ingestionChannel})` })
    .from(ev).innerJoin(en, eq(ev.enquiryId, en.id)).where(sql`${en.submittedAt} >= ${f.from!.toISOString()}`).groupBy(en.id).having(sql`count(*) > 1`).orderBy(desc(en.submittedAt)).limit(200);
  const merges = await filterByEnquiryScope(db, scope, await db.select().from(actions).where(inArray(actions.status, ["pending"])).orderBy(desc(actions.createdAt)).then((r) => r.filter((a) => a.type === "merge_enquiries")));
  const dupLeads = await listEnquiries(db, { ...f, status: ["potential_duplicate_lead"], unresolved: true, page: 1 }, 100);
  const flagged = await listEnquiries(db, { ...f, flag: "possible_duplicate", unresolved: true, page: 1 }, 100);
  const m = (await getSettings(db)).matching;
  const suppressed = groups.reduce((s, g) => s + g.n - 1, 0);
  return (
    <>
      <PageHeader title="Duplicate Detection" description="One website submission can arrive as a form entry, a notification email, a ticket and a webhook. They are grouped so each enquiry is counted once. Dynamics records are never merged or deleted by LeadFlow." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Enquiries seen through several channels" value={groups.length} />
        <Stat label="Duplicate notifications suppressed" value={suppressed} />
        <Stat label="Uncertain groupings to review" value={merges.length} tone={merges.length ? "warn" : undefined} />
        <Stat label="Potential duplicate Dynamics leads" value={dupLeads.total} tone={dupLeads.total ? "warn" : undefined} />
      </div>
      <Card title="Grouping rules" className="mb-4"><p className="text-sm text-slate-700">Events sharing an exact identifier are grouped automatically. Otherwise the same email or telephone within {m.correlationWindowMinutes} minutes with similar content is grouped at {Math.round(m.correlationAutoThreshold * 100)}% confidence or above; between {Math.round(m.correlationReviewThreshold * 100)}% and {Math.round(m.correlationAutoThreshold * 100)}% a person decides. Two enquiries from the same customer at different times or about different things stay separate.</p></Card>

      {merges.length > 0 && <><h2 className="mb-2 text-sm font-semibold">Uncertain groupings awaiting a decision</h2><div className="mb-6 space-y-3">{merges.map((a) => <ActionCard key={a.id} a={a} canReview={can(user, "review")} returnTo="/duplicates" showEnquiry />)}</div></>}

      {dupLeads.total > 0 && <><h2 className="mb-2 text-sm font-semibold">More than one Dynamics lead may exist for these enquiries</h2><div className="mb-6"><EnquiryTable rows={dupLeads.rows} showAction /></div></>}
      {flagged.total > 0 && <><h2 className="mb-2 text-sm font-semibold">Flagged as possible duplicates of another enquiry</h2><div className="mb-6"><EnquiryTable rows={flagged.rows} /></div></>}

      <h2 className="mb-2 text-sm font-semibold">Grouped enquiries (last {f.days} days)</h2>
      <Table head={["Enquiry", "Contact", "Original source", "Received (UK time)", "Events", "Arrived through"]} empty={!groups.length}>
        {groups.map((g) => (
          <tr key={g.id}><td className="td"><Link className="link" href={`/enquiries/${g.id}`}>ENQ-{g.ref}</Link></td><td className="td">{g.contact ?? "—"}<div className="text-xs text-slate-500">{g.email}</div></td>
            <td className="td">{sourceLabel(g.source)}</td><td className="td whitespace-nowrap">{fmt(g.submittedAt)}</td><td className="td">{g.n}</td><td className="td"><div className="flex flex-wrap gap-1">{g.channels.map((c) => <Badge key={c}>{c}</Badge>)}</div></td></tr>
        ))}
      </Table>
    </>
  );
}
