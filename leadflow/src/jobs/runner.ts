import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { executeAction, proposeActions } from "@/automation/engine";
import { reconcile } from "@/engine/reconcile";
import { syncSource } from "@/engine/sync";
import { runDailyReport } from "@/reports/daily";
import { audit, getSettings, pruneAudit } from "@/lib/store";
import { advanceRun, settleWaitingRuns } from "@/modules/workflows/engine";
import { dispatchEnquiryTriggers, dispatchSchedules } from "@/modules/workflows/triggers";
import { runSla } from "@/engine/slaRun";
import { addDays, zonedParts } from "@/lib/time";
import { clearCondition, notify } from "@/modules/notifications";
import { syncCatalog } from "@/modules/connect/catalog";
import { pruneSiteData } from "@/modules/connect/sites";

const { jobs, sources, enquiries, sourceEvents, eventRefs, crmRecords, webhookDeliveries, syncRuns, actions } = schema;
type Job = typeof jobs.$inferSelect;
const WORKER = `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
const OPEN_STATUSES = ["awaiting_processing", "missing_dynamics_record", "missing_dynamics_task", "unassigned_lead", "incorrect_assignment", "incorrect_field_mapping", "overdue_follow_up", "source_unavailable", "requires_manual_review", "potential_duplicate_lead", "synchronisation_failure", "successfully_reconciled", "existing_customer_enquiry"];

export async function enqueue(db: Db, type: string, payload: Record<string, unknown> = {}, opts: { dedupeKey?: string; runAt?: Date; maxAttempts?: number } = {}) {
  const [row] = await db.insert(jobs).values({ type, payload, dedupeKey: opts.dedupeKey, runAt: opts.runAt ?? new Date(), maxAttempts: opts.maxAttempts ?? 5 }).onConflictDoNothing().returning({ id: jobs.id });
  return row?.id;
}

/** After new data arrives: re-check the affected enquiries plus everything still open, then let rules propose actions. */
export async function reconcileAndPropose(db: Db, opts: { ids?: string[]; from?: Date; to?: Date; actor?: string; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const summary = await reconcile(db, { ...opts, now });
  const targets = await db.select({ id: enquiries.id }).from(enquiries).where(and(sql`${enquiries.resolvedAt} is null`, opts.ids ? inArray(enquiries.id, opts.ids.length ? opts.ids : [""]) : sql`true`));
  // SLA clocks are brought up to date first so that rules triggered by an SLA state see the current one.
  const sla = await runSla(db, { ids: targets.map((t) => t.id), now });
  const proposed = await proposeActions(db, targets.map((t) => t.id), now);
  return { ...summary, proposed, slaAlerts: sla.alerts };
}

const handlers: Record<string, (db: Db, job: Job) => Promise<Record<string, unknown>>> = {
  async sync_source(db, job) {
    const r = await syncSource(db, String(job.payload.sourceId), { trigger: String(job.payload.trigger ?? "schedule") });
    // Transient failures are retried with backoff; auth/config failures wait for a person.
    if (!r.ok && (r.errorKind === "unavailable") && job.attempts < job.maxAttempts) throw new Error(r.error);
    if (r.ok) await enqueue(db, "reconcile_open", {}, { dedupeKey: `reconcile:${Math.floor(Date.now() / 60000)}` });
    if (r.ok) await dispatchEnquiryTriggers(db);
    return r;
  },
  async reconcile_open(db) {
    const since = new Date(Date.now() - 45 * 86400_000);
    const open = await db.select({ id: enquiries.id }).from(enquiries).where(and(sql`${enquiries.resolvedAt} is null`, inArray(enquiries.status, OPEN_STATUSES), sql`${enquiries.submittedAt} >= ${since}`));
    return reconcileAndPropose(db, { ids: open.map((o) => o.id) });
  },
  async reconcile_range(db, job) {
    // Historical reconciliation: re-pull every pollable source for the window, then reconcile it.
    const from = new Date(String(job.payload.from)), to = new Date(String(job.payload.to));
    const all = await db.select().from(sources).where(eq(sources.enabled, true));
    const failed: string[] = [];
    for (const s of all.sort((a) => (a.kind === "dataverse" ? 1 : -1))) { const r = await syncSource(db, s.id, { trigger: "historical", range: { from, to } }); if (!r.ok && r.error !== "source is disabled") failed.push(`${s.name}: ${r.error}`); }
    const summary = await reconcileAndPropose(db, { from, to, actor: String(job.payload.actor ?? "system") });
    return { ...summary, sourcesFailed: failed };
  },
  /** Move every running SLA clock forward, then let rules react to enquiries that are at risk or in breach. */
  async sla_check(db) {
    const r = await runSla(db);
    const hot = await db.select({ id: enquiries.id }).from(enquiries).where(and(sql`${enquiries.resolvedAt} is null`, inArray(sql`${enquiries.sla}->>'state'`, ["at_risk", "breached"])));
    return { ...r, proposed: await proposeActions(db, hot.map((h) => h.id)) };
  },
  async daily_report(db, job) { const row = await runDailyReport(db, String(job.payload.date)); return { reportId: row.id, delivery: row.delivery }; },
  async execute_action(db, job) {
    const r = await executeAction(db, String(job.payload.actionId), String(job.payload.actor ?? "system:worker"));
    if (r.retryable) throw new Error(r.message);
    await settleWaitingRuns(db);
    return r;
  },
  /** Advance one workflow run. A re-delivered job (worker died mid-step) recovers the run. */
  async workflow_run(db, job) {
    const run = await advanceRun(db, String(job.payload.runId), { recover: job.attempts > 1 });
    return { runId: run?.id, status: run?.status };
  },
  /** Read the mapped catalogue tables for one environment. A failure is retried, then dead-lettered. */
  async catalog_sync(db, job) {
    const r = await syncCatalog(db, String(job.payload.sourceId), "schedule");
    const failed = r.results.filter((x) => !x.ok);
    if (failed.length && job.attempts < job.maxAttempts) throw new Error(`Catalogue sync failed for ${failed.map((f) => f.entity).join(", ")}: ${failed[0].error}`);
    return r;
  },
  async retention(db) {
    const st = await getSettings(db), now = Date.now(), day = 86400_000;
    const old = await db.select({ id: enquiries.id }).from(enquiries).where(lt(enquiries.submittedAt, new Date(now - st.retention.enquiryDays * day)));
    const ids = old.map((o) => o.id);
    if (ids.length) {
      await db.delete(eventRefs).where(inArray(eventRefs.enquiryId, ids));
      await db.delete(sourceEvents).where(inArray(sourceEvents.enquiryId, ids));
      await db.delete(actions).where(inArray(actions.enquiryId, ids));
      await db.delete(enquiries).where(inArray(enquiries.id, ids));
    }
    // Older source payloads are reduced to identifiers: enough to keep de-duplication working, no personal data.
    const stripped = await db.update(sourceEvents).set({ data: sql`jsonb_build_object('sourceRecordId', ${sourceEvents.data}->'sourceRecordId', 'originalSource', ${sourceEvents.data}->'originalSource', 'ingestionChannel', ${sourceEvents.data}->'ingestionChannel', 'occurredAt', ${sourceEvents.data}->'occurredAt', 'contact', '{}'::jsonb, 'redacted', true)`, emailNorm: null, phoneNorm: null })
      .where(and(lt(sourceEvents.occurredAt, new Date(now - st.retention.eventPayloadDays * day)), sql`${sourceEvents.data}->>'redacted' is null`)).returning({ id: sourceEvents.id });
    await db.delete(crmRecords).where(lt(crmRecords.seenAt, new Date(now - st.retention.crmSnapshotDays * day)));
    await db.delete(webhookDeliveries).where(lt(webhookDeliveries.receivedAt, new Date(now - 7 * day)));
    await db.delete(syncRuns).where(lt(syncRuns.startedAt, new Date(now - 90 * day)));
    await db.delete(jobs).where(and(inArray(jobs.status, ["done", "dead", "discarded"]), lt(jobs.createdAt, new Date(now - 30 * day))));
    // Workflow run history (which can quote enquiry text) and usage metering follow the same clock as enquiries / sync history.
    const oldRuns = (await db.select({ id: schema.workflowRuns.id }).from(schema.workflowRuns).where(lt(schema.workflowRuns.createdAt, new Date(now - Math.min(st.retention.enquiryDays, 180) * day)))).map((r) => r.id);
    if (oldRuns.length) { await db.delete(schema.workflowRunSteps).where(inArray(schema.workflowRunSteps.runId, oldRuns)); await db.delete(schema.workflowRuns).where(inArray(schema.workflowRuns.id, oldRuns)); }
    // Daily reports list outstanding enquiries by contact name, so they follow the enquiry retention period.
    await db.delete(schema.reports).where(lt(schema.reports.reportDate, new Date(now - st.retention.enquiryDays * day).toISOString().slice(0, 10)));
    await db.delete(schema.notifications).where(and(eq(schema.notifications.status, "acknowledged"), lt(schema.notifications.lastAt, new Date(now - 180 * day))));
    await db.delete(schema.usageEvents).where(lt(schema.usageEvents.at, new Date(now - 400 * day)));
    await db.delete(schema.assistantMessages).where(lt(schema.assistantMessages.createdAt, new Date(now - 90 * day)));
    await db.delete(schema.incidents).where(and(sql`${schema.incidents.endedAt} is not null`, lt(schema.incidents.startedAt, new Date(now - 400 * day))));
    await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date(now - 30 * day)));
    await pruneSiteData(db);
    const pruned = await pruneAudit(db, st.retention.auditDays);
    await audit(db, "system:retention", "retention.applied", null, { enquiriesDeleted: ids.length, payloadsRedacted: stripped.length, auditEntriesRemoved: pruned.removed, ...(pruned.skipped ? { auditNote: pruned.skipped } : {}) });
    return { enquiriesDeleted: ids.length, payloadsRedacted: stripped.length, auditEntriesRemoved: pruned.removed };
  },
};

/** Decide what is due. Idempotent: time-bucketed dedupe keys mean concurrent tickers cannot double-schedule. */
export async function tick(db: Db, now = new Date()) {
  const st = await getSettings(db);
  for (const s of await db.select().from(sources).where(eq(sources.enabled, true))) {
    if (s.kind === "csv" || (s.throttledUntil && s.throttledUntil > now) || (s.circuitOpenUntil && s.circuitOpenUntil > now)) continue; // circuit open: wait, then one probe
    const every = Math.max(1, s.pollMinutes) * 60_000;
    if (s.lastAttemptAt && now.getTime() - s.lastAttemptAt.getTime() < every) continue;
    await enqueue(db, "sync_source", { sourceId: s.id }, { dedupeKey: `sync:${s.id}:${Math.floor(now.getTime() / every)}`, maxAttempts: 3 });
  }
  // Daily work follows the organisation's calendar day (Europe/London by default), so it does not drift when the clocks change.
  const local = zonedParts(now, st.scheduling.timezone), today = local.dayKey, yesterday = addDays(today, -1);
  if (local.hour >= st.reports.sendHourLocal) await enqueue(db, "daily_report", { date: yesterday }, { dedupeKey: `report:${yesterday}`, maxAttempts: 3 });
  await enqueue(db, "reconcile_open", {}, { dedupeKey: `reconcile-daily:${today}` });
  await enqueue(db, "sla_check", {}, { dedupeKey: `sla:${Math.floor(now.getTime() / (15 * 60_000))}`, maxAttempts: 2 });
  await enqueue(db, "retention", {}, { dedupeKey: `retention:${today}`, maxAttempts: 2 });
  // Catalogue: hourly for each environment that has a catalogue mapping.
  for (const sid of new Set((await db.select().from(schema.entityMappings)).filter((m) => ["course", "price", "session"].includes(m.entity)).map((m) => m.sourceId)))
    await enqueue(db, "catalog_sync", { sourceId: sid }, { dedupeKey: `catalog:${sid}:${Math.floor(now.getTime() / 3600_000)}`, maxAttempts: 3 });
  // Workflows: timetables, new-enquiry triggers, and runs whose approval has been decided.
  await dispatchSchedules(db, now);
  await dispatchEnquiryTriggers(db, now);
  await settleWaitingRuns(db);
  // Alerts: one per failing connection while it is failing; cleared when it recovers.
  for (const s of await db.select().from(sources)) {
    const key = `source:${s.id}`;
    if (s.enabled && s.status === "failed") await notify(db, { kind: "source_failed", severity: "critical", title: `${s.name} is failing`, body: "Enquiries from this connection cannot be counted until it recovers. Figures that depend on it are incomplete, not zero.", link: "/monitoring", entity: { type: "source", id: s.id }, department: s.department, dedupeKey: key }, now);
    else await clearCondition(db, key, now);
  }
  // Proposals nobody decided are set aside rather than left to be approved against out-of-date information.
  const expired = await db.update(actions).set({ status: "expired", error: `Not decided within ${st.approvals.expireAfterDays} days. Reopen it to review against the current record.` })
    .where(and(eq(actions.status, "pending"), lt(actions.createdAt, new Date(now.getTime() - st.approvals.expireAfterDays * 86400_000)))).returning({ id: actions.id, type: actions.type });
  for (const a of expired) await audit(db, "system:approvals", "action.expired", { type: "action", id: a.id }, { type: a.type, afterDays: st.approvals.expireAfterDays });
  if (expired.length) await notify(db, { kind: "approval_expired", severity: "warning", title: `${expired.length} approval request${expired.length > 1 ? "s" : ""} expired without a decision`, link: "/review?tab=expired", dedupeKey: `approvals-expired:${today}` }, now);
  // Jobs whose worker died are returned to the queue.
  await db.update(jobs).set({ status: "queued", lockedAt: null, lockedBy: null, lastError: "worker stopped responding; requeued" }).where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, new Date(now.getTime() - 15 * 60_000))));
}

/** Claim and run one due job. SKIP LOCKED lets several workers share the queue safely. */
export async function runOne(db: Db, now = new Date()): Promise<Job | null> {
  const claimed = await db.execute(sql`update jobs set status = 'running', locked_at = ${now}, locked_by = ${WORKER}, attempts = attempts + 1
    where id = (select id from jobs where status = 'queued' and run_at <= ${now} order by run_at limit 1 for update skip locked) returning id`);
  const id = (claimed as unknown as { rows: { id?: string }[] }).rows[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
  try {
    const h = handlers[job.type];
    if (!h) throw new Error(`No handler for job type ${job.type}`);
    const result = await h(db, job);
    await db.update(jobs).set({ status: "done", finishedAt: new Date(), result: JSON.parse(JSON.stringify(result ?? {})), lastError: null }).where(eq(jobs.id, id));
  } catch (e) {
    const dead = job.attempts >= job.maxAttempts, msg = (e as Error).message.slice(0, 500);
    // Exponential backoff: 1, 2, 4, 8… minutes.
    await db.update(jobs).set({ status: dead ? "dead" : "queued", lastError: msg, runAt: new Date(now.getTime() + 2 ** (job.attempts - 1) * 60_000), lockedAt: null, finishedAt: dead ? new Date() : null }).where(eq(jobs.id, id));
    if (dead) {
      await audit(db, "system:worker", "job.dead", { type: "job", id }, { type: job.type, error: msg });
      await notify(db, { kind: "job_dead", severity: "critical", title: `Background job “${job.type.replaceAll("_", " ")}” failed after ${job.attempts} attempts`, body: msg, link: "/errors", entity: { type: "job", id }, dedupeKey: `job:${job.type}` }, now);
    }
  }
  return job;
}

export async function drain(db: Db, max = 50, now = new Date()) { let n = 0; while (n < max && (await runOne(db, now))) n++; return n; }
