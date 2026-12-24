import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Badge, BarList, Card, Notice, PageHeader, Stat, StatusBadge, Table, fmt, sourceLabel } from "@/components/ui";
import { ENQUIRY_STATUSES, type EnquiryStatus } from "@/domain/types";
import type { DailyReport } from "@/reports/daily";
import { scopeFor } from "@/lib/scope";
import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/session";

export const metadata = { title: "Daily Report" };

export default async function Report({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const user = await requireUser("view");
  if ((await scopeFor(await getDb(), user)) !== null) redirect(`/?notice=${encodeURIComponent("Daily reports cover every department, so they are available only to people whose access is not limited to a department.")}`);
  const { id } = await params, { notice } = await searchParams;
  const [row] = /^[0-9a-f-]{36}$/.test(id) ? await (await getDb()).select().from(schema.reports).where(eq(schema.reports.id, id)) : [];
  if (!row) notFound();
  const r = row.data as unknown as DailyReport, s = r.byStatus;
  return (
    <>
      <PageHeader title={`Daily report · ${r.date}`} description={`Generated ${fmt(r.generatedAt)} UK time · ${row.deliveryDetail ?? row.delivery}`}>
        {can(user, "export") && <a className="btn" href={`/api/reports/${row.id}/csv`}>Export CSV</a>}<Link className="btn" href="/reports">All reports</Link>
      </PageHeader>
      <Notice text={notice} />
      {!r.complete && <Notice tone="bad" text={`This report is incomplete. These sources could not be checked: ${r.sourceFailures.map((f) => f.name).join(", ")}. Figures below exclude anything they would have supplied; zero does not mean none.`} />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Unique enquiries" value={r.totals.uniqueEnquiries} hint={`${r.totals.sourceEvents} source events`} />
        <Stat label="Duplicate notifications" value={r.totals.duplicateNotifications} />
        <Stat label="Reconciled" value={s.successfully_reconciled ?? 0} tone="ok" />
        <Stat label="Missing from Dynamics" value={s.missing_dynamics_record ?? 0} tone={s.missing_dynamics_record ? "bad" : undefined} />
        <Stat label="Without follow-up task" value={s.missing_dynamics_task ?? 0} tone={s.missing_dynamics_task ? "bad" : undefined} />
        <Stat label="Overdue follow-up" value={s.overdue_follow_up ?? 0} tone={s.overdue_follow_up ? "bad" : undefined} />
        <Stat label="Unassigned" value={s.unassigned_lead ?? 0} tone={s.unassigned_lead ? "warn" : undefined} />
        <Stat label="Potential duplicates" value={s.potential_duplicate_lead ?? 0} />
        <Stat label="Incomplete details" value={s.incomplete_information ?? 0} />
        <Stat label="Approvals pending" value={r.pendingApprovals} tone={r.pendingApprovals ? "warn" : undefined} />
        <Stat label="Automation failures" value={r.automationFailures.length} tone={r.automationFailures.length ? "bad" : undefined} />
        <Stat label="Open backlog (all days)" value={r.openBacklog} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="By original source"><BarList rows={r.bySource.map((b) => ({ label: sourceLabel(b.source), value: b.enquiries }))} /></Card>
        <Card title="By connection"><BarList rows={r.byChannel.map((b) => ({ label: b.name, value: b.events, note: b.events == null ? `not checked (${b.status})` : undefined }))} /></Card>
        <Card title="By status"><BarList rows={Object.entries(s).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: ENQUIRY_STATUSES[k as EnquiryStatus]?.label ?? k, value: v }))} /></Card>
      </div>
      {r.sourceFailures.length > 0 && <Card title="Source failures" className="mb-4"><ul className="space-y-1 text-sm">{r.sourceFailures.map((f) => <li key={f.name}><Badge tone="bad">{f.status}</Badge> <b>{f.name}</b> — {f.error ?? "no detail"} (last success {fmt(f.lastSuccessAt)})</li>)}</ul></Card>}
      {r.automationFailures.length > 0 && <Card title="Automation failures" className="mb-4"><ul className="space-y-1 text-sm">{r.automationFailures.map((f, i) => <li key={i}>{f.summary} — <span className="text-red-800">{f.error}</span></li>)}</ul></Card>}
      <h2 className="mb-2 text-sm font-semibold">Outstanding actions ({r.outstanding.length})</h2>
      <Table head={["Enquiry", "Status", "Contact", "Source", "Received (UK time)", "Why", "Recommended action"]} empty={!r.outstanding.length}>
        {r.outstanding.map((o) => (
          <tr key={o.id}><td className="td"><Link className="link" href={`/enquiries/${o.id}`}>ENQ-{o.ref}</Link></td><td className="td"><StatusBadge status={o.status} /></td><td className="td">{o.contact}</td><td className="td">{sourceLabel(o.source)}</td>
            <td className="td whitespace-nowrap">{fmt(o.submittedAt)}</td><td className="td">{o.explanation}</td><td className="td">{o.recommendation}</td></tr>
        ))}
      </Table>
    </>
  );
}
