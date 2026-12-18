import { and, desc, eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { sendMail } from "@/connectors/graphMail";
import { env } from "@/lib/env";
import { ConnectorError, assertSafeUrl, netFetch, type FetchLike } from "@/lib/http";
import { getIntegration, recordUsage } from "@/modules/integrations/store";
import { audit, getSettings } from "@/lib/store";
import { getAppToken } from "@/lib/tokens";

const { notifications } = schema;
export const NOTIFICATION_KINDS = {
  sla_breached: "SLA breached", sla_escalated: "SLA breach escalated", sla_at_risk: "SLA at risk", source_failed: "Source connection failing", job_dead: "Background job failed",
  action_failed: "Approved action failed", approval_expired: "Approval expired", test: "Test alert",
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;
export type Severity = "info" | "warning" | "critical";
const RANK: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };

export type NotifyInput = { kind: NotificationKind; severity: Severity; title: string; body?: string; link?: string; entity?: { type: string; id: string }; department?: string | null; /** Identifies the condition: one open alert per key. */ dedupeKey: string; /** Emailed in addition to the usual recipients, whatever the email severity threshold (escalations). */ extraRecipients?: string[] };
export type NotifyOutcome = "created" | "grouped" | "suppressed";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Raise an alert. If the same condition is already open the existing alert is counted up (grouping);
 * if it was acknowledged within the cooldown it stays quiet (suppression). Titles and bodies must not
 * contain customer details: they refer to records by reference and link to the page that shows them.
 */
/**
 * The message a Teams Workflows webhook ("When a Teams webhook request is received") accepts: an Adaptive Card
 * in a message envelope. Source: Microsoft Learn, "Create incoming webhooks with Workflows for Microsoft Teams".
 * It contains the alert text only (no customer details, rule 20) and a link back to the suite.
 */
export function teamsPayload(n: Pick<NotifyInput, "title" | "body" | "severity" | "link">, baseUrl: string) {
  return {
    type: "message",
    attachments: [{
      contentType: "application/vnd.microsoft.card.adaptive",
      content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4",
        body: [
          { type: "TextBlock", text: `LeadFlow ${n.severity === "critical" ? "critical alert" : n.severity === "warning" ? "warning" : "notice"}`, weight: "Bolder", size: "Small", isSubtle: true },
          { type: "TextBlock", text: n.title.slice(0, 200), weight: "Bolder", wrap: true },
          ...(n.body ? [{ type: "TextBlock", text: n.body.slice(0, 600), wrap: true }] : []),
        ],
        actions: [{ type: "Action.OpenUrl", title: "Open in LeadFlow", url: `${baseUrl}${n.link ?? "/notifications"}` }],
      },
    }],
  };
}

async function sendTeams(db: Db, key: string, n: NotifyInput, fetchImpl?: FetchLike) {
  const i = await getIntegration(db, key);
  if (i.kind !== "teams_workflow") throw new ConnectorError("config", `“${i.name}” is not a Teams workflow webhook`);
  const url = assertSafeUrl(i.secrets.url ?? ""), started = Date.now();
  let ok = false;
  try {
    const res = await (fetchImpl ?? netFetch)(url.toString(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(teamsPayload(n, env.baseUrl)), signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!res.ok) throw new ConnectorError(res.status === 429 ? "throttled" : "unavailable", `The Teams webhook answered HTTP ${res.status}`); // the URL is a secret: never put it in an error
    ok = true;
  } catch (e) { if (e instanceof ConnectorError) throw e; throw new ConnectorError("unavailable", "The Teams webhook could not be reached"); }
  finally { await recordUsage(db, { kind: "api", provider: "teams_workflow", integrationId: i.id, ok, ms: Date.now() - started }); }
}

export async function notify(db: Db, n: NotifyInput, now = new Date(), opts: { fetchImpl?: FetchLike } = {}): Promise<NotifyOutcome> {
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
  const mail = st.notifications.email, usual = mail.recipients.length ? mail.recipients : st.reports.recipients;
  const wanted = mail.enabled && RANK[n.severity] >= RANK[mail.minSeverity];
  const to = [...new Set([...(wanted ? usual : []), ...(mail.enabled ? n.extraRecipients ?? [] : [])])];
  if (wanted || (mail.enabled && n.extraRecipients?.length)) {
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
  const teams = st.notifications.teams;
  if (teams.enabled && RANK[n.severity] >= RANK[teams.minSeverity]) {
    const at = now.toISOString();
    if (!teams.integrationKey) delivery.push({ channel: "teams", at, ok: false, detail: "Not sent: no Teams webhook integration is selected" });
    else if (env.leadflowEnv === "test" && !opts.fetchImpl) delivery.push({ channel: "teams", at, ok: false, detail: "Not sent: test environment" });
    else {
      try { await sendTeams(db, teams.integrationKey, n, opts.fetchImpl); delivery.push({ channel: "teams", at, ok: true, detail: "Posted to the Teams workflow webhook" }); }
      catch (e) { delivery.push({ channel: "teams", at, ok: false, detail: (e as Error).message.slice(0, 200) }); }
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
