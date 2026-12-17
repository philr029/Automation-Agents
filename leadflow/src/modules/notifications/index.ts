import { and, desc, eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { sendMail } from "@/connectors/graphMail";
import { env } from "@/lib/env";
import { audit, getSettings } from "@/lib/store";
import { getAppToken } from "@/lib/tokens";

const { notifications } = schema;
export const NOTIFICATION_KINDS = {
  sla_breached: "SLA breached", sla_at_risk: "SLA at risk", source_failed: "Source connection failing", job_dead: "Background job failed",
  action_failed: "Approved action failed", approval_expired: "Approval expired",
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;
export type Severity = "info" | "warning" | "critical";
const RANK: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };

export type NotifyInput = { kind: NotificationKind; severity: Severity; title: string; body?: string; link?: string; entity?: { type: string; id: string }; department?: string | null; /** Identifies the condition: one open alert per key. */ dedupeKey: string };
export type NotifyOutcome = "created" | "grouped" | "suppressed";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Raise an alert. If the same condition is already open the existing alert is counted up (grouping);
 * if it was acknowledged within the cooldown it stays quiet (suppression). Titles and bodies must not
 * contain customer details: they refer to records by reference and link to the page that shows them.
 */
export async function notify(db: Db, n: NotifyInput, now = new Date()): Promise<NotifyOutcome> {
  const st = await getSettings(db);
  const [last] = await db.select().from(notifications).where(eq(notifications.dedupeKey, n.dedupeKey)).orderBy(desc(notifications.lastAt)).limit(1);
  if (last?.status === "open") {
    await db.update(notifications).set({ count: last.count + 1, lastAt: now, severity: RANK[n.severity] > RANK[last.severity as Severity] ? n.severity : last.severity, body: n.body ?? last.body }).where(eq(notifications.id, last.id));
    return "grouped";
  }
  if (last?.cooldownUntil && last.cooldownUntil > now) {
    await db.update(notifications).set({ suppressed: last.suppressed + 1 }).where(eq(notifications.id, last.id));
    return "suppressed";
  }
  const delivery: { channel: string; at: string; ok: boolean; detail: string }[] = [{ channel: "in_app", at: now.toISOString(), ok: true, detail: "Shown in the Notification Centre" }];
  const mail = st.notifications.email, to = mail.recipients.length ? mail.recipients : st.reports.recipients;
  if (mail.enabled && RANK[n.severity] >= RANK[mail.minSeverity]) {
    const [crm] = await db.select({ mode: schema.sources.mode }).from(schema.sources).where(eq(schema.sources.kind, "dataverse"));
    if (!st.reports.senderMailbox || !to.length) delivery.push({ channel: "email", at: now.toISOString(), ok: false, detail: "Not sent: no sender mailbox or no recipients are configured" });
    else if (crm?.mode === "mock" || env.leadflowEnv === "test") delivery.push({ channel: "email", at: now.toISOString(), ok: false, detail: "Not sent: this deployment uses mock data" });
    else {
      try {
        await sendMail({ sender: st.reports.senderMailbox, to, subject: `LeadFlow: ${n.title}`, html: `<p>${esc(n.title)}</p>${n.body ? `<p>${esc(n.body)}</p>` : ""}<p><a href="${env.baseUrl}${n.link ?? "/notifications"}">Open in LeadFlow</a></p>`, getToken: getAppToken });
        delivery.push({ channel: "email", at: now.toISOString(), ok: true, detail: `Sent to ${to.length} recipient(s)` });
      } catch (e) { delivery.push({ channel: "email", at: now.toISOString(), ok: false, detail: (e as Error).message.slice(0, 200) }); }
    }
  }
  await db.insert(notifications).values({ kind: n.kind, severity: n.severity, title: n.title.slice(0, 200), body: (n.body ?? "").slice(0, 1000), link: n.link, entityType: n.entity?.type, entityId: n.entity?.id, department: n.department ?? null, dedupeKey: n.dedupeKey, firstAt: now, lastAt: now, delivery });
  return "created";
}

/** Acknowledge an alert and start its cooldown. */
export async function acknowledge(db: Db, id: string, actor: string, now = new Date()) {
  const st = await getSettings(db);
  const [row] = await db.update(notifications).set({ status: "acknowledged", acknowledgedBy: actor, acknowledgedAt: now, cooldownUntil: new Date(now.getTime() + st.notifications.cooldownMinutes * 60000) })
    .where(and(eq(notifications.id, id), eq(notifications.status, "open"))).returning();
  if (row) await audit(db, actor, "notification.acknowledged", { type: "notification", id }, { kind: row.kind, title: row.title, occurrences: row.count });
  return row ?? null;
}

/** The condition has cleared: close the open alert without a cooldown so a recurrence alerts again. */
export async function clearCondition(db: Db, dedupeKey: string, now = new Date()) {
  await db.update(notifications).set({ status: "acknowledged", acknowledgedBy: "system:cleared", acknowledgedAt: now, cooldownUntil: null }).where(and(eq(notifications.dedupeKey, dedupeKey), eq(notifications.status, "open")));
}
