import Link from "next/link";
import { getDb } from "@/db/client";
import { FilterBar } from "@/components/enquiries";
import { Badge, BarList, Card, DayColumns, HEALTH_TONE, Notice, PageHeader, Stat, ago, duration, sourceLabel } from "@/components/ui";
import { ENQUIRY_STATUSES, type EnquiryStatus } from "@/domain/types";
import { scopeFor } from "@/lib/scope";
import { requireUser } from "@/lib/session";
import { dashboard, parseFilters } from "@/lib/queries";

export const metadata = { title: "Command Centre" };

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user), f = { ...parseFilters(sp, { days: 30 }), scope };
  const d = await dashboard(db, f);
  const keep = new URLSearchParams(Object.entries({ days: String(f.days), source: f.source, department: f.department }).filter(([, v]) => v) as [string, string][]);
  const drill = (status: string) => `/enquiries?${new URLSearchParams({ ...Object.fromEntries(keep), status })}`;
  const s = (k: EnquiryStatus) => d.byStatus[k] ?? 0;
  const incomplete = d.failing.length > 0;
  const slaLink = (states: string) => `/enquiries?${new URLSearchParams({ ...Object.fromEntries(keep), sla: states })}`;
  const sla = (k: string) => d.sla.counts[k] ?? 0;
  return (
    <>
      <PageHeader title="Command Centre" description="Every enquiry channel in one place. Figures marked Observed are counted from records and open the enquiries behind them; figures marked Estimate are calculated from a stated assumption." />
      <Notice text={sp.notice} />
      {incomplete && <Notice tone="bad" text={`Incomplete data: ${d.failing.map((x) => x.name).join(", ")} ${d.failing.length > 1 ? "are" : "is"} failing. Enquiries from ${d.failing.length > 1 ? "those connections" : "that connection"} are not in these figures, so totals and missing-lead counts may be too low.`} />}
      <FilterBar f={f} departments={d.departments} statuses={false} range={{ from: sp.from, to: sp.to }} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Unique enquiries" basis="observed" value={d.unique} href={`/enquiries?${keep}`} hint={incomplete ? "Excludes failing sources" : "After grouping duplicates"} />
        <Stat label="Source events" basis="observed" value={d.events} hint={`${d.duplicates} duplicate notifications grouped`} href="/duplicates" />
        <Stat label="Successfully reconciled" basis="observed" value={s("successfully_reconciled") + s("existing_customer_enquiry")} tone="ok" href={drill("successfully_reconciled,existing_customer_enquiry")} />
        <Stat label="Missing Dynamics records" basis="observed" value={s("missing_dynamics_record")} tone={s("missing_dynamics_record") ? "bad" : undefined} href={drill("missing_dynamics_record")} />
        <Stat label="Missing Dynamics tasks" basis="observed" value={s("missing_dynamics_task")} tone={s("missing_dynamics_task") ? "bad" : undefined} href={drill("missing_dynamics_task")} />
        <Stat label="Overdue follow-ups" basis="observed" value={s("overdue_follow_up")} tone={s("overdue_follow_up") ? "bad" : undefined} href={drill("overdue_follow_up")} />
        <Stat label="Unassigned leads" basis="observed" value={s("unassigned_lead")} tone={s("unassigned_lead") ? "warn" : undefined} href={drill("unassigned_lead")} />
        <Stat label="Invalid contact details" basis="observed" value={d.invalidContact} tone={d.invalidContact ? "warn" : undefined} href="/validation" />
        <Stat label="Failed synchronisations" basis="observed" value={d.failing.length + s("synchronisation_failure") + d.failedActions} tone={d.failing.length + d.failedActions ? "bad" : undefined} href="/monitoring" hint={`${d.failing.length} sources · ${d.failedActions} actions`} />
        <Stat label="Pending approvals" basis="observed" value={d.pendingApprovals} tone={d.pendingApprovals ? "warn" : undefined} href="/review" />
        <Stat label="Average CRM processing time" basis="observed" value={duration(d.avgProcessingMin)} hint={d.lagSample ? `Submission to Dynamics lead (elapsed), ${d.lagSample} matched` : "No matched leads in range"} />
        <Stat label="Recovered enquiries" basis="observed" value={d.recovered} tone={d.recovered ? "ok" : undefined} href={`/enquiries?${new URLSearchParams({ ...Object.fromEntries(keep), recovered: "1" })}`} hint="Flagged missing, later accounted for" />
        <Stat label="Open alerts" basis="observed" value={d.openAlerts} tone={d.openAlerts ? "warn" : undefined} href="/notifications" />
      </div>
      <h2 className="mt-5 mb-2 text-sm font-semibold">Service levels</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="SLA compliance" basis="observed" value={d.sla.compliance == null ? "—" : `${Math.round(d.sla.compliance * 100)}%`} href="/sla" hint={d.sla.decided ? `${sla("met")} met of ${d.sla.decided} finished or breached` : "No finished SLA clocks in range"} />
        <Stat label="SLA breached" basis="observed" value={sla("breached")} tone={sla("breached") ? "bad" : undefined} href={slaLink("breached")} hint="Still outstanding past the target" />
        <Stat label="SLA at risk" basis="observed" value={sla("at_risk")} tone={sla("at_risk") ? "warn" : undefined} href={slaLink("at_risk")} />
        <Stat label="Met late" basis="observed" value={sla("met_late")} href={slaLink("met_late")} />
        <Stat label="Cannot be measured" basis="observed" value={sla("unknown")} tone={sla("unknown") ? "warn" : undefined} href={slaLink("unknown")} hint="Dynamics unavailable — not counted as met" />
        <Stat label="Time to lead (SLA clock)" basis="observed" value={duration(d.sla.avgLeadMinutes)} hint={d.sla.leadSample ? `Average over ${d.sla.leadSample} leads, on each policy's clock` : "No leads in range"} />
      </div>
      <h2 className="mt-5 mb-2 text-sm font-semibold">Estimated benefit</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Manual checking avoided" basis="estimate" value={duration(d.saving.grossMinutes)} hint={`${d.unique} enquiries × ${d.minutesPerEnquiry} min assumed per manual check`} />
        <Stat label="Reviewer time spent" basis="estimate" value={duration(d.saving.reviewMinutes)} hint={`${d.reviews} decisions × ${d.saving.minutesPerReview} min assumed each`} href="/review" />
        <Stat label="Net time saved" basis="estimate" value={duration(d.saving.netMinutes)} hint="Avoided minus spent. Both baselines are assumptions set in Administration, not measurements." />
        <Stat label="Decisions recorded" basis="observed" value={d.reviews} hint="Approvals and rejections by people in this period" />
      </div>
      <Card title="Enquiries received per day (UK time)" className="mt-4"><DayColumns rows={d.trend} /></Card>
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
