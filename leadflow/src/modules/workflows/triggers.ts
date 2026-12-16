/** What starts production workflows on their own: timetables, new enquiries, and signed webhooks. */
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { decryptJson, verifyLeadflowSignature } from "@/lib/crypto";
import { audit, getSettings } from "@/lib/store";
import { startQueued } from "./engine";
import { isTrigger, type WorkflowDefinition, type WorkflowNode } from "./types";

const { workflows, workflowVersions, workflowRuns, enquiries, sourceEvents, webhookDeliveries } = schema;
type Workflow = typeof workflows.$inferSelect;

/** Enabled workflows with a production version, paired with that version's trigger. */
async function productionTriggers(db: Db): Promise<{ wf: Workflow; trigger: WorkflowNode; definition: WorkflowDefinition }[]> {
  const rows = await db.select({ wf: workflows, definition: workflowVersions.definition }).from(workflows)
    .innerJoin(workflowVersions, and(eq(workflowVersions.workflowId, workflows.id), eq(workflowVersions.version, workflows.productionVersion)))
    .where(and(eq(workflows.enabled, true), isNotNull(workflows.productionVersion)));
  return rows.flatMap((r) => { const trigger = r.definition.nodes.find((n) => isTrigger(n.type)); return trigger ? [{ wf: r.wf, trigger, definition: r.definition }] : []; });
}

/** The timetable slot `now` falls in, or null when the workflow is not due. Slots double as idempotency keys. */
export function scheduleSlot(config: Record<string, unknown>, now: Date): string | null {
  const mode = String(config.mode ?? "interval");
  if (mode === "interval") { const every = Math.max(5, Number(config.everyMinutes) || 60) * 60_000; return `i${Math.floor(now.getTime() / every)}`; }
  const [h, m] = String(config.time ?? "00:00").split(":").map(Number);
  const due = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m));
  // Due from the set time until the end of that UTC day, so a worker that was down at the exact minute still runs it once.
  if (now < due) return null;
  if (mode === "weekly" && now.getUTCDay() !== Number(config.weekday)) return null;
  return `${mode[0]}${now.toISOString().slice(0, 10)}`;
}

export async function dispatchSchedules(db: Db, now = new Date()): Promise<number> {
  if ((await getSettings(db)).automation.killSwitch) return 0;
  let n = 0;
  for (const { wf, trigger } of await productionTriggers(db)) {
    if (trigger.type !== "trigger.schedule") continue;
    const slot = scheduleSlot(trigger.config, now);
    if (!slot) continue;
    // A schedule published mid-slot starts with the next slot for daily/weekly timetables only if its time has not passed.
    const r = await startQueued(db, { workflowId: wf.id, environment: "production", triggerType: "schedule", payload: { scheduledFor: now.toISOString(), slot }, idempotencyKey: `sched:${wf.id}:${slot}`, actor: "system:scheduler" }).catch(() => null);
    if (r?.created) { n++; await db.update(workflows).set({ lastScheduledAt: now }).where(eq(workflows.id, wf.id)); }
  }
  return n;
}

const list = (v: unknown) => String(v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

/**
 * Start lead and email workflows for enquiries that arrived after the workflow went to production.
 * One run per workflow and enquiry, enforced by the run's idempotency key, so calling this repeatedly is safe.
 */
export async function dispatchEnquiryTriggers(db: Db, now = new Date()): Promise<number> {
  if ((await getSettings(db)).automation.killSwitch) return 0;
  let n = 0;
  for (const { wf, trigger } of await productionTriggers(db)) {
    if (trigger.type !== "trigger.lead" && trigger.type !== "trigger.email") continue;
    const since = new Date(Math.max(wf.productionSince?.getTime() ?? now.getTime(), now.getTime() - 3 * 86400_000));
    const fresh = await db.select().from(enquiries).where(and(gte(enquiries.ingestedAt, since),
      sql`not exists (select 1 from ${workflowRuns} r where r.idempotency_key = 'lead:' || ${wf.id} || ':' || ${enquiries.id})`)).limit(200);
    const cats = list(trigger.config.categories), srcs = list(trigger.config.sources);
    for (const e of fresh) {
      if (cats.length && !cats.includes(e.category)) continue;
      if (trigger.type === "trigger.lead" && srcs.length && !srcs.includes(e.originalSource)) continue;
      if (trigger.type === "trigger.email") {
        // "Email" means the enquiry reached us through a monitored mailbox, whatever its original source.
        const [viaMail] = e.ingestionChannel === "email" ? [true] : await db.select({ id: sourceEvents.id }).from(sourceEvents).where(and(eq(sourceEvents.enquiryId, e.id), sql`${sourceEvents.data}->>'ingestionChannel' = 'email'`)).limit(1);
        if (!viaMail) continue;
      }
      const r = await startQueued(db, { workflowId: wf.id, environment: "production", triggerType: trigger.type === "trigger.email" ? "email" : "lead", enquiryId: e.id, payload: { enquiryId: e.id, originalSource: e.originalSource, ingestionChannel: e.ingestionChannel }, idempotencyKey: `lead:${wf.id}:${e.id}`, actor: "system:trigger" }).catch(() => null);
      if (r?.created) n++;
    }
  }
  return n;
}

export type HookResult = { status: number; body: Record<string, unknown> };

/**
 * Signed webhook trigger. Same scheme as inbound lead webhooks: `X-LeadFlow-Signature: t=<unix>,v1=<hmac>`
 * over `<t>.<body>` with this workflow's secret, plus `X-LeadFlow-Delivery` for replay protection.
 * Failures are deliberately uninformative; the reason goes to the audit log.
 */
export async function handleWorkflowHook(db: Db, key: string, input: { rawBody: string; headers: Headers }, now = new Date()): Promise<HookResult> {
  if (Buffer.byteLength(input.rawBody) > 256 * 1024) return { status: 413, body: { error: "payload too large" } };
  const [wf] = /^[a-z0-9-]{1,64}$/.test(key) ? await db.select().from(workflows).where(eq(workflows.key, key)) : [];
  const trig = wf?.enabled ? (await productionTriggers(db)).find((t) => t.wf.id === wf.id) : undefined;
  if (!wf || trig?.trigger.type !== "trigger.webhook") return { status: 404, body: { error: "not found" } };
  const secret = decryptJson(wf.webhookSecretEnc).secret;
  if (!secret) return { status: 503, body: { error: "webhook not configured" } };
  const v = verifyLeadflowSignature(input.headers.get("x-leadflow-signature"), input.rawBody, secret, now.getTime());
  const delivery = input.headers.get("x-leadflow-delivery")?.slice(0, 200);
  if (!v.ok || !delivery) {
    await audit(db, "webhook", "workflow.webhook_rejected", { type: "workflow", id: wf.id }, { reason: v.ok ? "missing delivery id" : v.reason });
    return { status: 401, body: { error: "unauthorised" } };
  }
  const fresh = await db.insert(webhookDeliveries).values({ sourceId: `workflow:${wf.id}`, deliveryId: delivery }).onConflictDoNothing().returning();
  if (!fresh.length) return { status: 200, body: { accepted: false, duplicate: true } };
  let body: unknown;
  try { body = input.rawBody ? JSON.parse(input.rawBody) : {}; } catch { return { status: 400, body: { error: "unprocessable payload" } }; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { status: 400, body: { error: "unprocessable payload" } };
  try {
    const r = await startQueued(db, { workflowId: wf.id, environment: "production", triggerType: "webhook", payload: { body: body as Record<string, unknown>, deliveryId: delivery }, idempotencyKey: `hook:${wf.id}:${delivery}`, actor: "webhook" });
    return { status: 202, body: { accepted: true, runId: r.run.id } };
  } catch (e) {
    await audit(db, "webhook", "workflow.webhook_not_started", { type: "workflow", id: wf.id }, { reason: (e as Error).message.slice(0, 200) });
    return { status: 409, body: { accepted: false, error: "workflow cannot run right now" } };
  }
}
