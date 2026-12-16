import Link from "next/link";
import { getDb } from "@/db/client";
import { FilterBar } from "@/components/enquiries";
import { Badge, BarList, Card, HEALTH_TONE, PageHeader, Stat, ago, duration, sourceLabel } from "@/components/ui";
import { ENQUIRY_STATUSES, type EnquiryStatus } from "@/domain/types";
import { dashboard, parseFilters } from "@/lib/queries";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams, f = parseFilters(sp, { days: 30 });
  const d = await dashboard(await getDb(), f);
  const keep = new URLSearchParams(Object.entries({ days: String(f.days), source: f.source, department: f.department }).filter(([, v]) => v) as [string, string][]);
  const drill = (status: string) => `/enquiries?${new URLSearchParams({ ...Object.fromEntries(keep), status })}`;
  const s = (k: EnquiryStatus) => d.byStatus[k] ?? 0;
  const incomplete = d.failing.length > 0;
  return (
    <>
      <PageHeader title="Overview" description="Every enquiry channel in one place. Each figure opens the enquiries behind it." />
      <FilterBar f={f} departments={d.departments} statuses={false} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Unique enquiries" value={d.unique} href={`/enquiries?${keep}`} hint={incomplete ? "Excludes failing sources" : "After grouping duplicates"} />
        <Stat label="Source events" value={d.events} hint={`${d.duplicates} duplicate notifications grouped`} href="/duplicates" />
        <Stat label="Successfully reconciled" value={s("successfully_reconciled") + s("existing_customer_enquiry")} tone="ok" href={drill("successfully_reconciled,existing_customer_enquiry")} />
        <Stat label="Missing Dynamics records" value={s("missing_dynamics_record")} tone={s("missing_dynamics_record") ? "bad" : undefined} href={drill("missing_dynamics_record")} />
        <Stat label="Missing Dynamics tasks" value={s("missing_dynamics_task")} tone={s("missing_dynamics_task") ? "bad" : undefined} href={drill("missing_dynamics_task")} />
        <Stat label="Overdue follow-ups" value={s("overdue_follow_up")} tone={s("overdue_follow_up") ? "bad" : undefined} href={drill("overdue_follow_up")} />
        <Stat label="Unassigned leads" value={s("unassigned_lead")} tone={s("unassigned_lead") ? "warn" : undefined} href={drill("unassigned_lead")} />
        <Stat label="Invalid contact details" value={d.invalidContact} tone={d.invalidContact ? "warn" : undefined} href="/validation" />
        <Stat label="Failed synchronisations" value={d.failing.length + s("synchronisation_failure") + d.failedActions} tone={d.failing.length + d.failedActions ? "bad" : undefined} href="/monitoring" hint={`${d.failing.length} sources · ${d.failedActions} actions`} />
        <Stat label="Pending approvals" value={d.pendingApprovals} tone={d.pendingApprovals ? "warn" : undefined} href="/review" />
        <Stat label="Average CRM processing time" value={duration(d.avgProcessingMin)} hint={d.lagSample ? `Submission to Dynamics lead, ${d.lagSample} matched` : "No matched leads in range"} />
        <Stat label="Est. admin time saved" value={duration(d.minutesSaved)} hint={`Estimate: ${d.minutesPerEnquiry} min manual checking per enquiry`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Enquiries by original source">
          <BarList rows={d.bySource.map(([k, v]) => ({ label: sourceLabel(k), value: v, href: `/enquiries?${new URLSearchParams({ ...Object.fromEntries(keep), source: k })}` }))} />
        </Card>
        <Card title="Events by connection (platform)">
          <BarList rows={d.byConnection.map(({ source, events }) => ({ label: source.name, value: source.enabled && source.status === "failed" && !events ? null : events, note: "unknown" }))} />
          <p className="mt-3 text-xs text-slate-500">“Unknown” means the connection is failing, so its count cannot be stated — it is not zero.</p>
        </Card>
        <Card title="Status breakdown">
          <BarList rows={Object.entries(d.byStatus).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: ENQUIRY_STATUSES[k as EnquiryStatus]?.label ?? k, value: v, href: drill(k) }))} />
        </Card>
      </div>
      <Card title="Source connection health" className="mt-4" action={<Link className="link text-sm" href="/monitoring">Monitoring</Link>}>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {d.sources.map((x) => (
            <li key={x.id} className="rounded-md border border-slate-200 p-2.5 text-sm">
              <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{x.name}</span><Badge tone={HEALTH_TONE[x.enabled ? x.status : "disabled"]}>{x.enabled ? x.status : "disabled"}</Badge></div>
              <div className="mt-1 text-xs text-slate-500">Last success {ago(x.lastSuccessAt)}{x.lastError && x.status !== "healthy" ? ` · ${x.lastError}` : ""}</div>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
