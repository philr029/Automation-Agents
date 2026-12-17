import { basisOf } from "@/automation/engine";
/**
 * Step handlers. A handler returns its output and, for branching steps, the branch taken; a step that
 * needs a person returns `wait` with the Review Queue item it is waiting on.
 *
 * Modes: live = real; dry_run = real reads and calculations, no side effects, nothing persisted;
 * simulation = supplied mock outputs, calculations on the supplied data, never an external call.
 * CRM writes are never performed here: they become Review Queue items executed by
 * automation/engine.ts#executeAction behind every existing write gate.
 */
import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { executeAction } from "@/automation/engine";
import { ACTION_TYPES } from "@/domain/types";
import { ConnectorError } from "@/lib/http";
import { getSettings } from "@/lib/store";
import { runAgent } from "@/modules/agents/runtime";
import { mcpCallTool } from "@/modules/integrations/mcp";
import { getIntegration, recordUsage, restCall, webhookSend } from "@/modules/integrations/store";
import { assignLead, classifyLead, extractLead, findDuplicates, scoreLead, validateLead, type LeadLike } from "@/modules/leads/pipeline";
import { evaluate, render, resolve } from "./template";
import { conditionSchema, NODE_TYPES, type RunMode, type WorkflowNode } from "./types";

const { actions, enquiries } = schema;
export type Run = typeof schema.workflowRuns.$inferSelect;
export type NodeContext = { db: Db; run: Run; node: WorkflowNode; scope: Record<string, unknown>; mode: RunMode; now: Date; attempt: number };
export type NodeOutcome = { output: Record<string, unknown>; branch?: string; wait?: { actionId: string }; vars?: Record<string, unknown> };

/** Raised for failures worth another attempt (outage, throttling). Anything else fails the step at once. */
export class RetryableError extends Error {}
export const isRetryable = (e: unknown) => e instanceof RetryableError || (e instanceof ConnectorError && (e.kind === "unavailable" || e.kind === "throttled"));

const jsonConfig = (v: unknown, scope: unknown): Record<string, unknown> => {
  if (v == null || v === "") return {};
  const parsed = typeof v === "string" ? JSON.parse(v) : v;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object");
  return resolve(parsed, scope) as Record<string, unknown>;
};
const str = (v: unknown) => (v == null ? "" : String(v));

function leadOf(scope: Record<string, unknown>): LeadLike {
  const e = (scope.enquiry ?? {}) as Record<string, unknown>;
  const at = e.submittedAt ? new Date(str(e.submittedAt)) : undefined;
  return {
    id: e.id ? str(e.id) : undefined, contactName: (e.contactName as string) ?? null, email: (e.email as string) ?? null, phone: (e.phone as string) ?? null, company: (e.company as string) ?? null,
    description: (e.description as string) ?? null, formName: (e.formName as string) ?? null, originalSource: str(e.originalSource || "unknown"), category: str(e.category || "new_sales_enquiry"),
    submittedAt: at && !Number.isNaN(at.getTime()) ? at : undefined,
  };
}
const stepOutputs = (scope: Record<string, unknown>) => Object.values((scope.steps ?? {}) as Record<string, Record<string, unknown>>);
const persist = (c: NodeContext) => c.mode === "live" && !!c.run.enquiryId;

async function proposeCrm(c: NodeContext, type: "create_lead" | "create_task", payload: Record<string, unknown>, label: string): Promise<NodeOutcome> {
  if (c.mode !== "live") return { output: { dryRun: true, wouldPropose: { type, ...payload }, note: "No Review Queue item was created and Dynamics was not contacted." }, branch: "created" };
  const [e] = await c.db.select().from(enquiries).where(eq(enquiries.id, c.run.enquiryId!));
  const key = `wf:${c.run.workflowId}:${e.id}:${c.node.id}`;
  const [row] = await c.db.insert(actions).values({ enquiryId: e.id, type, basis: basisOf(e), summary: `${ACTION_TYPES[type]} — ${e.contactName ?? e.email ?? "unknown contact"} (ENQ-${e.ref}) · workflow step “${label}”`, payload: { ...payload, runId: c.run.id, nodeId: c.node.id }, idempotencyKey: key, status: "pending", dryRun: false }).onConflictDoNothing().returning({ id: actions.id });
  const id = row?.id ?? (await c.db.select({ id: actions.id }).from(actions).where(eq(actions.idempotencyKey, key)))[0].id;
  return { output: { actionId: id, note: "Waiting in the Review Queue. Dynamics is written to only after a person approves and every write gate is open." }, wait: { actionId: id } };
}

const handlers: Record<string, (c: NodeContext) => Promise<NodeOutcome>> = {
  async "lead.extract"(c) {
    const text = render(c.node.config.text, c.scope).trim() || str(leadOf(c.scope).description);
    if (!text) return { output: { contact: {}, note: "There was no text to read." } };
    let contact: Record<string, unknown>, extra: Record<string, unknown>;
    if (c.node.config.agent) {
      const r = await runAgent(c.db, { agentKey: str(c.node.config.agent), text, enquiryId: c.run.enquiryId ?? undefined, runId: c.run.id, nodeId: c.node.id, mode: c.mode, actor: `workflow:${c.run.workflowId}` });
      contact = { name: r.output.name ?? undefined, email: r.output.email ?? undefined, phone: r.output.phone ?? undefined, company: r.output.company ?? undefined };
      extra = { method: r.engine === "model" ? "ai" : "heuristic", confidence: r.output.confidence, engine: r.engine, warnings: r.warnings, usage: r.usage };
    } else { const x = extractLead(text); contact = x.contact; extra = { method: x.method, confidence: x.confidence, missing: x.missing }; }
    if (persist(c)) {
      // Only blanks are filled, and each filled field is marked as inferred so reviewers can tell it from source data.
      const [e] = await c.db.select().from(enquiries).where(eq(enquiries.id, c.run.enquiryId!));
      const patch: Partial<typeof enquiries.$inferInsert> = {}, inferred = new Set(e.inferred);
      const fill = (k: "contactName" | "phone" | "company", v: unknown) => { if (!e[k] && typeof v === "string" && v) { patch[k] = v; inferred.add(k); } };
      fill("contactName", contact.name); fill("phone", contact.phone); fill("company", contact.company);
      if (Object.keys(patch).length) await c.db.update(enquiries).set({ ...patch, inferred: [...inferred] }).where(eq(enquiries.id, e.id));
      extra.filled = Object.keys(patch);
    }
    return { output: { contact, ...extra } };
  },
  async "lead.classify"(c) {
    const e = (c.scope.enquiry ?? {}) as Record<string, unknown>, r = classifyLead(leadOf(c.scope));
    // A category set by the source system or a reviewer outranks the text rules.
    if (e.category && e.categoryConfirmed) return { output: { category: e.category, confidence: 1, reasons: ["category recorded by the source system or a reviewer"], basis: "recorded" } };
    return { output: { ...r, basis: "rules" } };
  },
  async "lead.validate"(c) { const v = validateLead(leadOf(c.scope)); return { output: { valid: v.valid, contactable: v.contactable, complete: v.complete, issues: v.issues } }; },
  async "lead.dedupe"(c) { return { output: await findDuplicates(c.db, leadOf(c.scope), { windowDays: Number(c.node.config.windowDays) || 30 }) }; },
  async "lead.qualify"(c) {
    const lead = leadOf(c.scope), outs = stepOutputs(c.scope);
    const cls = outs.find((o) => typeof o.category === "string" && Array.isArray(o.reasons));
    const dup = (outs.find((o) => typeof o.isDuplicate === "boolean") ?? await findDuplicates(c.db, lead)) as { isDuplicate: boolean; possibleDuplicate: boolean };
    const qualifiedAt = Number(c.node.config.qualifiedAt) || 60;
    let out: Record<string, unknown> = scoreLead({ ...lead, category: str(cls?.category ?? lead.category) }, { duplicate: dup.isDuplicate, possibleDuplicate: dup.possibleDuplicate, qualifiedAt });
    if (c.node.config.agent && c.run.enquiryId) {
      const r = await runAgent(c.db, { agentKey: str(c.node.config.agent), enquiryId: c.run.enquiryId, runId: c.run.id, nodeId: c.node.id, mode: c.mode, actor: `workflow:${c.run.workflowId}` });
      if (typeof r.output.score === "number") out = { ...out, score: r.output.score, qualified: r.output.score >= qualifiedAt, reasons: r.output.reasons ?? out.reasons, engine: r.engine, warnings: r.warnings, usage: r.usage };
    }
    if (persist(c)) await c.db.update(enquiries).set({ score: Number(out.score), scoreReasons: out.reasons as string[] }).where(eq(enquiries.id, c.run.enquiryId!));
    return { output: out };
  },
  async "lead.assign"(c) {
    const e = (c.scope.enquiry ?? {}) as Record<string, string | null>, st = await getSettings(c.db);
    const a = assignLead({ department: e.department ?? null, description: e.description ?? null, formName: e.formName ?? null, website: e.website ?? null }, st, { department: render(c.node.config.department, c.scope).trim(), owner: render(c.node.config.owner, c.scope).trim() });
    if (persist(c) && a.department && !e.department) await c.db.update(enquiries).set({ department: a.department }).where(eq(enquiries.id, c.run.enquiryId!));
    return { output: { ...a, note: "A recommendation recorded in the suite. Lead ownership in Dynamics is not changed." } };
  },
  async condition(c) { const r = evaluate(conditionSchema.parse(c.node.config.condition), c.scope); return { output: { result: r.result, evaluated: r.detail }, branch: r.result ? "true" : "false" }; },
  async set(c) { const values = jsonConfig(c.node.config.values, c.scope); return { output: { values }, vars: values }; },
  async approval(c) {
    const summary = render(c.node.config.summary || "Approve this workflow to continue?", c.scope).slice(0, 400);
    if (c.mode !== "live") return { output: { dryRun: true, wouldAsk: summary, note: "A live run stops here until a reviewer decides." }, branch: "approved" };
    const key = `wf-approval:${c.run.id}:${c.node.id}`;
    const [row] = await c.db.insert(actions).values({ enquiryId: c.run.enquiryId, type: "workflow_approval", summary, payload: { runId: c.run.id, nodeId: c.node.id }, idempotencyKey: key, status: "pending", dryRun: false }).onConflictDoNothing().returning({ id: actions.id });
    const id = row?.id ?? (await c.db.select({ id: actions.id }).from(actions).where(eq(actions.idempotencyKey, key)))[0].id;
    return { output: { actionId: id, asked: summary }, wait: { actionId: id } };
  },
  async "crm.createLead"(c) {
    const e = (c.scope.enquiry ?? {}) as Record<string, string | null>;
    if (c.mode === "live" && !c.run.enquiryId) throw new Error("This step needs an enquiry: use a lead or email trigger, or start the run for an enquiry");
    if (e.dynamicsLeadId) return { output: { skipped: true, leadId: e.dynamicsLeadId, note: "A Dynamics lead is already linked to this enquiry; nothing was proposed." }, branch: "created" };
    const parts = str(e.contactName).trim().split(/\s+/).filter(Boolean);
    return proposeCrm(c, "create_lead", { firstName: parts.length > 1 ? parts.slice(0, -1).join(" ") : undefined, lastName: parts.at(-1) || e.email || "Unknown", email: e.email, phone: e.phone, company: e.company, subject: render(c.node.config.subject || "{{enquiry.formName}} enquiry ({{enquiry.ref}})", c.scope).trim().slice(0, 200), description: str(e.description).slice(0, 1900), sourceRef: e.ref }, NODE_TYPES[c.node.type].label);
  },
  async "crm.createTask"(c) {
    if (c.mode === "live" && !c.run.enquiryId) throw new Error("This step needs an enquiry: use a lead or email trigger, or start the run for an enquiry");
    // Read the link fresh: an earlier step in this run may have created the lead.
    const [fresh] = c.run.enquiryId ? await c.db.select().from(enquiries).where(eq(enquiries.id, c.run.enquiryId)) : [];
    const e = (c.scope.enquiry ?? {}) as Record<string, string | null>;
    const leadId = fresh?.dynamicsLeadId ?? e.dynamicsLeadId, contactId = fresh?.dynamicsContactId ?? e.dynamicsContactId, regardingId = leadId ?? contactId;
    if (!regardingId && c.mode === "live") return { output: { skipped: true, note: "No Dynamics lead or contact is linked to this enquiry yet, so there is nothing to attach a task to." }, branch: "rejected" };
    return proposeCrm(c, "create_task", { subject: render(c.node.config.subject || "Follow up {{enquiry.ref}} — {{enquiry.contactName}}", c.scope).trim().slice(0, 200), description: render(c.node.config.description || "{{enquiry.description}}", c.scope).slice(0, 1500), dueInHours: Number(c.node.config.dueInHours) || 24, priority: 1, category: str(c.node.config.category) || undefined, regardingId: regardingId ?? "(lead created earlier in the run)", regardingType: leadId || !contactId ? "lead" : "contact" }, NODE_TYPES[c.node.type].label);
  },
  async "notify.email"(c) {
    const st = await getSettings(c.db);
    const to = render(c.node.config.to, c.scope).split(",").map((s) => s.trim()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
    const payload = { to: to.length ? to : st.reports.recipients, subject: render(c.node.config.subject || "Workflow notification", c.scope).trim().slice(0, 200), body: render(c.node.config.body, c.scope).slice(0, 4000) };
    if (c.mode !== "live") return { output: { dryRun: true, wouldSend: payload } };
    if (!payload.to.length) return { output: { delivered: false, note: "No recipients: set them on the step or in the report settings." } };
    const [row] = await c.db.insert(actions).values({ enquiryId: c.run.enquiryId, type: "notify", summary: `Workflow notification: ${payload.subject}`, payload: { ...payload, runId: c.run.id }, idempotencyKey: `wf-notify:${c.run.id}:${c.node.id}`, status: "approved", dryRun: false, decidedBy: `workflow:${c.run.workflowId}`, decidedAt: c.now }).onConflictDoNothing().returning({ id: actions.id });
    if (!row) return { output: { delivered: false, note: "Already handled for this run." } };
    const r = await executeAction(c.db, row.id, `workflow:${c.run.workflowId}`, c.now);
    if (r.retryable) throw new RetryableError(r.message);
    if (r.status === "failed") throw new Error(r.message);
    return { output: { actionId: row.id, status: r.status, note: r.message, recipients: payload.to.length } };
  },
  async "http.request"(c) {
    const method = str(c.node.config.method || "GET").toUpperCase(), path = render(c.node.config.path, c.scope).trim();
    const body = method === "GET" ? undefined : jsonConfig(c.node.config.body, c.scope);
    if (c.mode !== "live" && method !== "GET") return { output: { dryRun: true, wouldCall: { integration: c.node.config.integration, method, path, body } } };
    const target = await getIntegration(c.db, str(c.node.config.integration));
    const r = target.kind === "webhook" ? await webhookSend(c.db, target, body, c.run.id) : await restCall(c.db, target.key, { method, path, body, runId: c.run.id });
    // The response is outside data: kept as data for later steps, size-limited, never interpreted.
    const text = JSON.stringify(r.data ?? null);
    return { output: { status: r.status, data: text.length > 20_000 ? { truncated: true, preview: text.slice(0, 2000) } : r.data } };
  },
  async "mcp.tool"(c) {
    const args = jsonConfig(c.node.config.arguments, c.scope), tool = str(c.node.config.tool);
    if (c.mode !== "live") return { output: { dryRun: true, wouldCall: { integration: c.node.config.integration, tool, arguments: args } } };
    const i = await getIntegration(c.db, str(c.node.config.integration)), started = Date.now();
    let ok = false;
    try { const r = await mcpCallTool(i, tool, args); ok = !r.isError; if (r.isError) throw new Error(`The MCP tool reported an error: ${JSON.stringify(r.content).slice(0, 300)}`); return { output: { content: JSON.parse(JSON.stringify(r.content ?? null).slice(0, 20_000) || "null") } }; }
    finally { await recordUsage(c.db, { kind: "mcp", provider: "mcp", integrationId: i.id, runId: c.run.id, ok, ms: Date.now() - started }); }
  },
  async "agent.run"(c) {
    const tools = Array.isArray(c.node.config.tools) ? (c.node.config.tools as unknown[]).map(str) : [];
    const r = await runAgent(c.db, { agentKey: str(c.node.config.agent), task: render(c.node.config.task, c.scope), enquiryId: c.run.enquiryId ?? undefined, runId: c.run.id, nodeId: c.node.id, mode: c.mode, actor: `workflow:${c.run.workflowId}`, allowTools: tools });
    return { output: { ...r.output, engine: r.engine, model: r.model, toolCalls: r.toolCalls, warnings: r.warnings, usage: r.usage } };
  },
};

export async function executeNode(c: NodeContext): Promise<NodeOutcome> {
  const spec = NODE_TYPES[c.node.type];
  if (!spec) throw new Error(`Unknown step type ${c.node.type}`);
  if (c.node.type.startsWith("trigger.")) return { output: { started: true } };
  if (c.mode === "simulation") {
    const mock = (c.run.mocks ?? {})[c.node.id] as { output?: Record<string, unknown>; branch?: string; fail?: number; error?: string } | undefined;
    if (mock?.fail && c.attempt <= mock.fail) throw new RetryableError(mock.error ?? `Simulated outage (attempt ${c.attempt} of ${mock.fail} failing)`);
    if (mock?.error && !mock.fail) throw new Error(mock.error);
    if (mock?.output || mock?.branch) return { output: { ...(mock.output ?? {}), simulated: true }, branch: mock.branch ?? spec.branches?.[0] };
    // Without a mock: steps that reach outside the suite or need a person are stubbed, never executed.
    if (spec.sideEffect || spec.approval || c.node.type === "agent.run" || c.node.config.agent) return { output: { simulated: true, note: "Stubbed in simulation: supply a mock output for this step to test what follows it." }, branch: spec.branches?.[0] };
  }
  return handlers[c.node.type](c);
}
