import { basisOf } from "@/automation/engine";
/**
 * The only things an agent can do. Each tool validates its input, returns data (never credentials),
 * and is either read-only or "propose": a propose tool adds a pending item to the human Review Queue.
 * No tool writes to Dynamics, sends email or calls an external system directly.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { type Db, schema } from "@/db/client";
import { ACTION_TYPES } from "@/domain/types";
import { classifyText } from "@/engine/classify";
import { getSettings } from "@/lib/store";
import { classifyLead, enquiryView, findDuplicates, scoreLead, validateLead } from "@/modules/leads/pipeline";
import type { RunMode } from "@/modules/workflows/types";
import { sanitiseModelText } from "./guard";

const { enquiries, actions, sources, workflowRuns, workflowRunSteps, crmRecords } = schema;
export type ToolContext = { db: Db; mode: RunMode; actor: string; agentKey: string; runId?: string; nodeId?: string; enquiryId?: string };
export type AgentTool<S extends z.ZodType = z.ZodType> = { description: string; kind: "read" | "propose"; schema: S; run(ctx: ToolContext, input: z.infer<S>): Promise<unknown> };
const tool = <S extends z.ZodType>(t: AgentTool<S>) => t as unknown as AgentTool;

const enquiryId = z.object({ enquiryId: z.string().uuid() }).strict();
async function load(ctx: ToolContext, id: string) {
  // An agent working on one enquiry cannot read another one by guessing or being told an id.
  if (ctx.enquiryId && id !== ctx.enquiryId) throw new Error("This task is limited to the enquiry it was started for");
  const [e] = await ctx.db.select().from(enquiries).where(eq(enquiries.id, id));
  if (!e) throw new Error("No such enquiry");
  return e;
}

async function propose(ctx: ToolContext, e: typeof enquiries.$inferSelect, type: keyof typeof ACTION_TYPES, payload: Record<string, unknown>, reason: string) {
  const summary = `${ACTION_TYPES[type]} — ${e.contactName ?? e.email ?? "unknown contact"} (ENQ-${e.ref}) · proposed by agent “${ctx.agentKey}”: ${sanitiseModelText(reason, 240)}`;
  if (ctx.mode !== "live") return { proposed: false, dryRun: true, wouldPropose: { type, summary } };
  const [row] = await ctx.db.insert(actions).values({ enquiryId: e.id, type, basis: basisOf(e), summary, payload: { ...payload, proposedBy: `agent:${ctx.agentKey}`, runId: ctx.runId }, idempotencyKey: `agent:${ctx.agentKey}:${type}:${e.id}`, status: "pending", dryRun: false }).onConflictDoNothing().returning({ id: actions.id });
  return row ? { proposed: true, actionId: row.id, note: "Waiting in the Review Queue for a person to approve or reject." } : { proposed: false, note: "The same proposal already exists for this enquiry." };
}

export const AGENT_TOOLS: Record<string, AgentTool> = {
  enquiry_get: tool({ kind: "read", description: "Read one enquiry: contact details, message, source, category, status and score.", schema: enquiryId, run: async (ctx, i) => enquiryView(await load(ctx, i.enquiryId)) }),
  enquiry_find_similar: tool({ kind: "read", description: "Find enquiries and Dynamics leads that may be the same person and request, with a confidence and reasons.", schema: enquiryId, run: async (ctx, i) => findDuplicates(ctx.db, await load(ctx, i.enquiryId)) }),
  crm_find_matches: tool({ kind: "read", description: "List Dynamics leads, contacts and tasks already linked to or matching this enquiry (from the last synchronised snapshot).", schema: enquiryId, async run(ctx, i) {
    const e = await load(ctx, i.enquiryId);
    const ids = [e.dynamicsLeadId, e.dynamicsContactId, e.dynamicsAccountId].filter((x): x is string => !!x);
    const linked = ids.length ? await ctx.db.select().from(crmRecords).where(inArray(crmRecords.id, ids)) : [];
    const tasks = ids.length ? await ctx.db.select().from(crmRecords).where(and(eq(crmRecords.entity, "task"), inArray(crmRecords.regardingId, ids))) : [];
    const brief = (r: typeof linked[number]) => { const d = r.data as Record<string, unknown>; return { entity: r.entity, id: r.id, name: d.fullName ?? d.name ?? d.subject, state: d.state, ownerId: d.ownerId, createdOn: d.createdOn }; };
    return { linked: linked.map(brief), tasks: tasks.map(brief), matchConfidence: e.matchConfidence, status: e.status, explanation: e.explanation };
  } }),
  lead_classify: tool({ kind: "read", description: "Classify text as a sales enquiry, support request, complaint, administrative request or spam, with reasons.", schema: z.object({ text: z.string().max(8000) }).strict(), run: async (_ctx, i) => classifyText({ body: i.text }) }),
  lead_validate: tool({ kind: "read", description: "Check an enquiry's name, email, phone and message for completeness and format.", schema: enquiryId, run: async (ctx, i) => { const v = validateLead(await load(ctx, i.enquiryId)); return { valid: v.valid, contactable: v.contactable, issues: v.issues }; } }),
  lead_score: tool({ kind: "read", description: "Score an enquiry 0–100 for sales qualification, listing each reason.", schema: enquiryId, async run(ctx, i) {
    const e = await load(ctx, i.enquiryId), d = await findDuplicates(ctx.db, e);
    return scoreLead({ ...e, category: e.categoryConfidence == null ? classifyLead(e).category : e.category }, { duplicate: d.isDuplicate, possibleDuplicate: d.possibleDuplicate });
  } }),
  sources_health: tool({ kind: "read", description: "Health of every lead source connection: status, last success and last error.", schema: z.object({}).strict(), run: async (ctx) =>
    (await ctx.db.select().from(sources)).map((s) => ({ name: s.name, kind: s.kind, mode: s.mode, enabled: s.enabled, status: s.status, lastSuccessAt: s.lastSuccessAt, lastError: s.lastError, consecutiveFailures: s.consecutiveFailures })) }),
  runs_recent_failures: tool({ kind: "read", description: "The most recent failed or dead-lettered workflow runs with the step and error that stopped them.", schema: z.object({}).strict(), async run(ctx) {
    const runs = await ctx.db.select().from(workflowRuns).where(inArray(workflowRuns.status, ["failed", "dead"])).orderBy(desc(workflowRuns.createdAt)).limit(10);
    const steps = runs.length ? await ctx.db.select().from(workflowRunSteps).where(and(inArray(workflowRunSteps.runId, runs.map((r) => r.id)), eq(workflowRunSteps.status, "failed"))) : [];
    return runs.map((r) => ({ runId: r.id, status: r.status, environment: r.environment, mode: r.mode, error: r.error, at: r.createdAt, failedSteps: steps.filter((s) => s.runId === r.id).map((s) => ({ step: s.nodeId, type: s.nodeType, attempts: s.attempts, error: s.error })) }));
  } }),
  crm_propose_lead: tool({ kind: "propose", description: "Propose that a person creates a Dynamics lead for this enquiry. Adds an item to the Review Queue; creates nothing itself.", schema: z.object({ enquiryId: z.string().uuid(), reason: z.string().min(5).max(400) }).strict(), async run(ctx, i) {
    const e = await load(ctx, i.enquiryId);
    if (e.dynamicsLeadId) return { proposed: false, note: "This enquiry is already linked to a Dynamics lead." };
    const parts = (e.contactName ?? "").trim().split(/\s+/);
    return propose(ctx, e, "create_lead", { firstName: parts.length > 1 ? parts.slice(0, -1).join(" ") : undefined, lastName: parts.at(-1) || e.email || "Unknown", email: e.email, phone: e.phone, company: e.company, subject: `${e.formName ?? "Website"} enquiry (ENQ-${e.ref})`, description: (e.description ?? "").slice(0, 1900), sourceRef: `ENQ-${e.ref}` }, i.reason);
  } }),
  crm_propose_task: tool({ kind: "propose", description: "Propose a follow-up task on the Dynamics record already linked to this enquiry. Adds an item to the Review Queue.", schema: z.object({ enquiryId: z.string().uuid(), subject: z.string().min(5).max(160), reason: z.string().min(5).max(400) }).strict(), async run(ctx, i) {
    const e = await load(ctx, i.enquiryId), regardingId = e.dynamicsLeadId ?? e.dynamicsContactId;
    if (!regardingId) return { proposed: false, note: "No Dynamics lead or contact is linked yet, so a task has nothing to attach to." };
    return propose(ctx, e, "create_task", { subject: sanitiseModelText(i.subject, 160), description: (e.description ?? "").slice(0, 1500), dueInHours: 24, priority: 1, regardingId, regardingType: e.dynamicsLeadId ? "lead" : "contact" }, i.reason);
  } }),
  notify_propose: tool({ kind: "propose", description: "Propose an internal notification to the sales managers about this enquiry. A person approves before anything is sent; never emails a customer.", schema: z.object({ enquiryId: z.string().uuid(), subject: z.string().min(5).max(160), reason: z.string().min(5).max(400) }).strict(), async run(ctx, i) {
    const e = await load(ctx, i.enquiryId), st = await getSettings(ctx.db);
    return propose(ctx, e, "notify", { to: st.reports.recipients, subject: sanitiseModelText(i.subject, 160), status: e.status }, i.reason);
  } }),
};
export const TOOL_NAMES = Object.keys(AGENT_TOOLS);
export const toolSchemas = (names: string[]) => names.filter((n) => AGENT_TOOLS[n]).map((name) => {
  const { $schema: _drop, ...parameters } = z.toJSONSchema(AGENT_TOOLS[name].schema) as Record<string, unknown>;
  void _drop;
  return { name, description: AGENT_TOOLS[name].description, parameters };
});
