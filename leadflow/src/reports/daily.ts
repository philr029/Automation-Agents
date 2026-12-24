import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { sendMail } from "@/connectors/graphMail";
import { ENQUIRY_STATUSES, EXCEPTION_STATUSES, ORIGINAL_SOURCES, type EnquiryStatus, type OriginalSource } from "@/domain/types";
import { env } from "@/lib/env";
import { audit, getSettings } from "@/lib/store";
import { getAppToken } from "@/lib/tokens";
import { toCsv } from "@/connectors/loose";
import { dayBounds } from "@/lib/time";

const { enquiries, sourceEvents, sources, actions, reports, syncRuns } = schema;

export type DailyReport = {
  date: string; generatedAt: string; complete: boolean;
  totals: { uniqueEnquiries: number; sourceEvents: number; duplicateNotifications: number };
  bySource: { source: string; enquiries: number }[];
  byChannel: { name: string; kind: string; events: number | null; status: string }[];
  byStatus: Record<string, number>;
  sourceFailures: { name: string; status: string; error: string | null; lastSuccessAt: string | null }[];
  automationFailures: { summary: string; error: string | null }[];
  pendingApprovals: number;
  outstanding: { ref: number; id: string; status: string; contact: string; source: string; submittedAt: string; explanation: string; recommendation: string }[];
  openBacklog: number;
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function buildDailyReport(db: Db, date: string, now = new Date()): Promise<DailyReport> {
  // "The day" is the organisation's calendar day, so it is 23 or 25 hours long when the clocks change.
  const { from, to } = dayBounds(date, (await getSettings(db)).scheduling.timezone);
  const inDay = and(gte(enquiries.submittedAt, from), lt(enquiries.submittedAt, to));
  const rows = await db.select().from(enquiries).where(inDay);
  const live = rows.filter((r) => r.resolution !== "merged");
  const evDay = and(gte(sourceEvents.occurredAt, from), lt(sourceEvents.occurredAt, to));
  const evs = await db.select({ sourceId: sourceEvents.sourceId, n: sql<number>`count(*)::int`, dup: sql<number>`count(*) filter (where ${sourceEvents.role} = 'duplicate_notification')::int` }).from(sourceEvents).where(evDay).groupBy(sourceEvents.sourceId);
  const srcs = await db.select().from(sources);
  const failedRuns = await db.select({ sourceId: syncRuns.sourceId }).from(syncRuns).where(and(gte(syncRuns.startedAt, from), lt(syncRuns.startedAt, to), eq(syncRuns.status, "failed"))).groupBy(syncRuns.sourceId);
  const failing = srcs.filter((s) => s.enabled && (s.status === "failed" || failedRuns.some((f) => f.sourceId === s.id)));
  const byStatus: Record<string, number> = {};
  for (const r of live) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const bySource = Object.entries(live.reduce<Record<string, number>>((m, r) => ((m[r.originalSource] = (m[r.originalSource] ?? 0) + 1), m), {})).map(([source, n]) => ({ source, enquiries: n })).sort((a, b) => b.enquiries - a.enquiries);
  const failedActions = await db.select().from(actions).where(and(eq(actions.status, "failed"), gte(actions.createdAt, new Date(from.getTime() - 7 * 86400_000))));
  const [{ n: pendingApprovals }] = await db.select({ n: sql<number>`count(*)::int` }).from(actions).where(eq(actions.status, "pending"));
  const [{ n: openBacklog }] = await db.select({ n: sql<number>`count(*)::int` }).from(enquiries).where(and(inArray(enquiries.status, EXCEPTION_STATUSES), sql`${enquiries.resolvedAt} is null`));
  const outstanding = live.filter((r) => EXCEPTION_STATUSES.includes(r.status as EnquiryStatus) && !r.resolvedAt).sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
  return {
    date, generatedAt: now.toISOString(), complete: failing.length === 0,
    totals: { uniqueEnquiries: live.length, sourceEvents: evs.reduce((s, e) => s + e.n, 0), duplicateNotifications: evs.reduce((s, e) => s + e.dup, 0) },
    bySource,
    // A failing source reports null, not zero: its count for the day is unknown.
    byChannel: srcs.filter((s) => s.enabled && s.kind !== "dataverse").map((s) => ({ name: s.name, kind: s.kind, status: s.status, events: failing.some((f) => f.id === s.id) && !evs.find((e) => e.sourceId === s.id) ? null : evs.find((e) => e.sourceId === s.id)?.n ?? 0 })),
    byStatus,
    sourceFailures: failing.map((s) => ({ name: s.name, status: s.status, error: s.lastError, lastSuccessAt: s.lastSuccessAt?.toISOString() ?? null })),
    automationFailures: failedActions.map((a) => ({ summary: a.summary, error: a.error })),
    pendingApprovals, openBacklog,
    outstanding: outstanding.map((r) => ({ ref: r.ref, id: r.id, status: r.status, contact: [r.contactName, r.company].filter(Boolean).join(", ") || r.email || "(unknown)", source: r.originalSource, submittedAt: r.submittedAt.toISOString(), explanation: r.explanation, recommendation: r.recommendation?.summary ?? "" })),
  };
}

export function reportHtml(r: DailyReport): string {
  const s = (k: EnquiryStatus) => r.byStatus[k] ?? 0;
  const row = (label: string, v: unknown) => `<tr><td style="padding:4px 16px 4px 0">${esc(label)}</td><td style="padding:4px 0;text-align:right"><b>${esc(v)}</b></td></tr>`;
  const queue = `${env.baseUrl}/review?date=${r.date}`;
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2933;max-width:720px">
<h2 style="margin:0 0 4px">LeadFlow daily reconciliation — ${esc(r.date)}</h2>
${r.complete ? "" : `<p style="background:#fde8e8;border-left:4px solid #b42318;padding:8px 12px"><b>Incomplete data.</b> ${r.sourceFailures.length} source(s) failed during this period, so enquiries from them may be missing from these figures: ${esc(r.sourceFailures.map((f) => f.name).join(", "))}.</p>`}
<table style="border-collapse:collapse">
${row("Unique enquiries", r.totals.uniqueEnquiries)}${row("Source events received", r.totals.sourceEvents)}${row("Duplicate notifications grouped", r.totals.duplicateNotifications)}
${row("Successfully reconciled", s("successfully_reconciled") + s("existing_customer_enquiry"))}${row("Missing Dynamics records", s("missing_dynamics_record"))}${row("Missing Dynamics tasks", s("missing_dynamics_task"))}
${row("Potential duplicates", s("potential_duplicate_lead") + s("requires_manual_review"))}${row("Unassigned leads", s("unassigned_lead"))}${row("Overdue follow-ups", s("overdue_follow_up"))}
${row("Source connection failures", r.sourceFailures.length)}${row("Automation failures", r.automationFailures.length)}${row("Approvals waiting", r.pendingApprovals)}${row("All outstanding exceptions (any date)", r.openBacklog)}
</table>
<h3>Enquiries by original source</h3><table style="border-collapse:collapse">${r.bySource.map((b) => row(ORIGINAL_SOURCES[b.source as OriginalSource] ?? b.source, b.enquiries)).join("") || row("None", 0)}</table>
<h3>Events by connection</h3><table style="border-collapse:collapse">${r.byChannel.map((c) => row(c.name, c.events == null ? "unknown — connection failed" : c.events)).join("")}</table>
${r.sourceFailures.length ? `<h3>Source connection failures</h3><ul>${r.sourceFailures.map((f) => `<li><b>${esc(f.name)}</b>: ${esc(f.error ?? f.status)} (last success ${esc(f.lastSuccessAt ?? "never")})</li>`).join("")}</ul>` : ""}
${r.automationFailures.length ? `<h3>Automation failures</h3><ul>${r.automationFailures.map((f) => `<li>${esc(f.summary)} — ${esc(f.error)}</li>`).join("")}</ul>` : ""}
<h3>Outstanding exceptions and recommended actions (${r.outstanding.length})</h3>
${r.outstanding.length ? `<table style="border-collapse:collapse;width:100%">${r.outstanding.slice(0, 50).map((o) => `<tr><td style="padding:6px 8px;border-top:1px solid #e4e7eb;vertical-align:top"><a href="${env.baseUrl}/enquiries/${o.id}">ENQ-${o.ref}</a><br><span style="color:#616e7c">${esc(ENQUIRY_STATUSES[o.status as EnquiryStatus]?.label ?? o.status)}</span></td><td style="padding:6px 8px;border-top:1px solid #e4e7eb"><b>${esc(o.contact)}</b><br>${esc(o.explanation)}<br><i>${esc(o.recommendation)}</i></td></tr>`).join("")}</table>` : "<p>None.</p>"}
<p><a href="${queue}">Open the review queue in LeadFlow</a></p>
<p style="color:#616e7c;font-size:12px">Internal use only. Generated ${esc(r.generatedAt)} UTC.</p></div>`;
}

export const reportCsv = (r: DailyReport) => toCsv(r.outstanding.map((o) => ({ reference: `ENQ-${o.ref}`, status: ENQUIRY_STATUSES[o.status as EnquiryStatus]?.label ?? o.status, contact: o.contact, original_source: o.source, submitted_at: o.submittedAt, explanation: o.explanation, recommended_action: o.recommendation, link: `${env.baseUrl}/enquiries/${o.id}` })));

/** Generate, store and (when a sender mailbox and recipients are configured) send the report for one UTC day. */
export async function runDailyReport(db: Db, date: string, opts: { send?: boolean; actor?: string; now?: Date } = {}) {
  const st = await getSettings(db), data = await buildDailyReport(db, date, opts.now);
  let delivery = "not_sent", detail = "Stored only.";
  if (opts.send !== false) {
    const [mail] = await db.select().from(sources).where(eq(sources.kind, "graph_mail"));
    if (!st.reports.recipients.length) detail = "No recipients configured.";
    else if (!st.reports.senderMailbox || mail?.mode !== "live") { delivery = "mock"; detail = `Mock mode: would be sent to ${st.reports.recipients.join(", ")}. No email left the application.`; }
    else {
      try {
        await sendMail({ sender: st.reports.senderMailbox, to: st.reports.recipients, subject: `LeadFlow daily reconciliation — ${date}${data.complete ? "" : " (INCOMPLETE: source failures)"}`, html: reportHtml(data), getToken: getAppToken });
        delivery = "sent"; detail = `Sent to ${st.reports.recipients.join(", ")}`;
      } catch (e) { delivery = "failed"; detail = (e as Error).message.slice(0, 300); }
    }
  }
  const [row] = await db.insert(reports).values({ reportDate: date, data: data as unknown as Record<string, unknown>, delivery, deliveryDetail: detail })
    .onConflictDoUpdate({ target: reports.reportDate, set: { data: data as unknown as Record<string, unknown>, generatedAt: new Date(), delivery, deliveryDetail: detail } }).returning();
  await audit(db, opts.actor ?? "system:reports", "report.generated", { type: "report", id: row.id }, { date, delivery, complete: data.complete });
  if (delivery === "failed") throw new Error(`Report stored but sending failed: ${detail}`);
  return row;
}
