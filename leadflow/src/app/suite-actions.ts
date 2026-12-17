"use server";

/**
 * Server actions for the workflow, agent, integration and testing modules.
 * Same contract as src/app/actions.ts: authorise on the server (gate), validate, do the work, audit.
 */
import { desc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { assertEnquiryInScope } from "@/lib/scope";
import { requireUser, type Permission } from "@/lib/session";
import { audit } from "@/lib/store";
import { BUILTIN_AGENTS } from "@/modules/agents/builtin";
import { runAgent } from "@/modules/agents/runtime";
import { saveIntegration, setIntegrationEnabled } from "@/modules/integrations/admin";
import { checkIntegration } from "@/modules/integrations/check";
import { INTEGRATION_KINDS, LLM_KINDS } from "@/modules/integrations/kinds";
import { runAllCases, runCase } from "@/modules/testing/runner";
import { syntheticLeads } from "@/modules/testing/synthetic";
import { advanceRun, cancelRun, retryRun, startQueued, startRun } from "@/modules/workflows/engine";
import { generateWorkflow } from "@/modules/workflows/generate";
import { createWorkflow, promote, restoreDraft, rollback, saveDraft, setEnabled, setWebhookSecret } from "@/modules/workflows/store";
import { templateByKey } from "@/modules/workflows/templates";
import { ENVIRONMENTS, RUN_MODES, type Environment, type RunMode } from "@/modules/workflows/types";

async function gate(p: Permission) { const user = await requireUser(p); return { user, actor: user.email || user.id, db: await getDb() }; }
const back = (path: string, notice: string): never => { revalidatePath("/", "layout"); redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice.slice(0, 300))}`); };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const uuid = (fd: FormData, k = "id") => z.string().uuid().parse(str(fd, k));
/** Run `fn`; on failure go back with the reason instead of an error page. (redirect() throws, so it stays outside.) */
async function attempt<T>(path: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { return back(path, (e as Error).message); }
}

/* ───────────── Workflows ───────────── */

export async function createWorkflowAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const template = templateByKey(str(fd, "template")), description = str(fd, "description").slice(0, 2000);
  let name = str(fd, "name"), definition = template?.definition, notes: string[] = [];
  if (!template && description) {
    const g = await generateWorkflow(db, description, { integrationKey: str(fd, "integration") || undefined });
    definition = g.definition; name ||= g.name; notes = [`Drafted by the ${g.method === "ai" ? "AI model (validated)" : "built-in generator"}.`, ...g.notes];
    await audit(db, actor, "workflow.generated", null, { method: g.method, steps: g.definition.nodes.length });
  }
  const wf = await attempt("/workflows", () => createWorkflow(db, { name: name || template?.name || "Untitled workflow", description: template?.description ?? description.slice(0, 500), module: template?.module, definition }, actor));
  back(`/workflows/${wf.id}`, notes.length ? notes.join(" ") : "Draft created. Nothing runs until it is published.");
}

/** Called from the canvas. Returns the validation result so the editor can show issues beside the steps. */
export async function saveDraftAction(id: string, raw: unknown, meta: { name?: string; description?: string }) {
  const { db, actor } = await gate("automation");
  const r = await saveDraft(db, z.string().uuid().parse(id), raw, actor, { name: meta.name?.slice(0, 80), description: meta.description?.slice(0, 500) });
  revalidatePath(`/workflows/${id}`);
  return r;
}

/** Called from the canvas: a fresh draft from a description. Returned, not saved; the editor shows it for review first. */
export async function generateDraftAction(description: string, integrationKey?: string) {
  const { db, actor } = await gate("automation");
  const g = await generateWorkflow(db, z.string().min(5).max(2000).parse(description), { integrationKey: integrationKey || undefined });
  await audit(db, actor, "workflow.generated", null, { method: g.method, steps: g.definition.nodes.length });
  return g;
}

export async function promoteAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd), to = z.enum(["testing", "production"]).parse(str(fd, "to"));
  const v = await attempt(`/workflows/${id}`, () => promote(db, id, to, actor, str(fd, "note")));
  back(`/workflows/${id}`, to === "testing" ? `Published as version ${v} to testing. Production is unchanged.` : `Version ${v} is now in production.`);
}
export async function rollbackAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd), version = z.coerce.number().int().positive().parse(str(fd, "version"));
  await attempt(`/workflows/${id}`, () => rollback(db, id, version, actor));
  back(`/workflows/${id}`, `Production rolled back to version ${version}.`);
}
export async function restoreDraftAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd), version = z.coerce.number().int().positive().parse(str(fd, "version"));
  await attempt(`/workflows/${id}`, () => restoreDraft(db, id, version, actor));
  back(`/workflows/${id}`, `Version ${version} copied into the draft.`);
}
export async function toggleWorkflowAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd), enabled = str(fd, "enabled") === "true";
  await setEnabled(db, id, enabled, actor);
  back(str(fd, "returnTo") === "list" ? "/workflows" : `/workflows/${id}`, enabled ? "Workflow resumed." : "Workflow paused: its triggers will not start new live runs.");
}
export async function setWebhookSecretAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = uuid(fd);
  await attempt(`/workflows/${id}`, () => setWebhookSecret(db, id, String(fd.get("secret") ?? ""), actor));
  back(`/workflows/${id}`, "Signing secret stored. It cannot be displayed again.");
}

/** Start a run by hand. Live runs need an administrator; dry runs and simulations need a reviewer. */
export async function runWorkflowAction(fd: FormData) {
  const environment = z.enum(ENVIRONMENTS).parse(str(fd, "environment")) as Environment;
  const mode = z.enum(Object.keys(RUN_MODES) as [RunMode, ...RunMode[]]).parse(str(fd, "mode") || (environment === "production" ? "live" : "dry_run"));
  const { db, actor, user } = await gate(mode === "live" ? "admin" : "review");
  const id = uuid(fd), path = `/workflows/${id}`;
  const ref = str(fd, "enquiry").replace(/^ENQ-/i, "");
  let enquiryId: string | undefined, payload: Record<string, unknown> = {};
  if (ref) {
    const [e] = /^\d+$/.test(ref) ? await db.select({ id: schema.enquiries.id }).from(schema.enquiries).where(eq(schema.enquiries.ref, Number(ref))) : z.string().uuid().safeParse(ref).success ? await db.select({ id: schema.enquiries.id }).from(schema.enquiries).where(eq(schema.enquiries.id, ref)) : [];
    if (!e) back(path, `No enquiry matches “${str(fd, "enquiry").slice(0, 40)}”. Use a reference such as ENQ-12.`);
    enquiryId = e.id;
    try { await assertEnquiryInScope(db, user, enquiryId); } catch (err) { back(path, (err as Error).message); }
  }
  const rawPayload = str(fd, "payload");
  if (rawPayload) { try { const p = JSON.parse(rawPayload); if (p && typeof p === "object" && !Array.isArray(p)) payload = p; else throw new Error(); } catch { back(path, "The test payload must be a JSON object."); } }
  if (mode === "simulation" && !enquiryId && !payload.enquiry) payload = { ...payload, enquiry: syntheticLeads(Date.now() % 100000, 1, { sales: 1, support: 0, spam: 0, incomplete: 0, duplicate: 0 })[0] };
  const run = await attempt(path, async () => {
    if (mode === "live") return (await startQueued(db, { workflowId: id, environment, mode, triggerType: "manual", enquiryId, payload, actor })).run;
    const r = (await startRun(db, { workflowId: id, environment, mode, triggerType: "manual", enquiryId, payload, actor })).run;
    return advanceRun(db, r.id, { inline: true });
  });
  await audit(db, actor, "workflow.run_started", { type: "workflow_run", id: run.id }, { workflowId: id, environment, mode: run.mode, enquiryId });
  redirect(`/workflows/runs/${run.id}`);
}
export async function cancelRunAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd);
  back(`/workflows/runs/${id}`, (await cancelRun(db, id, actor)) ? "Run cancelled. Any pending review item it raised was withdrawn." : "That run has already finished.");
}
export async function retryRunAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd);
  back(`/workflows/runs/${id}`, (await retryRun(db, id, actor)) ? "Run put back on the queue from the step that stopped it." : "Only failed or dead-lettered runs can be retried.");
}

/* ───────────── Agents ───────────── */

export async function saveAgentAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = uuid(fd);
  const [agent] = await db.select().from(schema.agents).where(eq(schema.agents.id, id));
  const spec = BUILTIN_AGENTS.find((a) => a.role === agent?.role);
  if (!agent || !spec) return back("/agents", "Unknown agent.");
  // An agent can never be granted a tool its role does not define.
  const allowedTools = fd.getAll("tools").map(String).filter((t) => spec.tools.includes(t));
  const integrationId = str(fd, "integrationId") || null;
  if (integrationId) { const [i] = await db.select().from(schema.integrations).where(eq(schema.integrations.id, integrationId)); if (!i || !LLM_KINDS.includes(i.kind)) return back(`/agents/${agent.key}`, "Choose a model provider from the Integration Centre."); }
  const d = z.object({ instructions: z.string().max(4000), model: z.string().max(100), maxSteps: z.coerce.number().int().min(1).max(12) }).parse({ instructions: str(fd, "instructions"), model: str(fd, "model"), maxSteps: str(fd, "maxSteps") || "6" });
  await db.update(schema.agents).set({ ...d, model: d.model || null, integrationId, allowedTools, enabled: fd.get("enabled") === "on", updatedAt: new Date() }).where(eq(schema.agents.id, id));
  await audit(db, actor, "agent.updated", { type: "agent", id: agent.key }, { integrationId, model: d.model || null, allowedTools, enabled: fd.get("enabled") === "on", instructionsChanged: d.instructions !== agent.instructions });
  back(`/agents/${agent.key}`, "Agent saved.");
}

/** Try an agent on pasted text or an enquiry. Always a dry run: tools may read, proposals are described but not created. */
export async function tryAgentAction(agentKey: string, input: { text?: string; enquiry?: string; task?: string }) {
  const { db, actor, user } = await gate("review");
  const ref = (input.enquiry ?? "").trim().replace(/^ENQ-/i, "");
  const [e] = /^\d+$/.test(ref) ? await db.select({ id: schema.enquiries.id }).from(schema.enquiries).where(eq(schema.enquiries.ref, Number(ref))) : [];
  if (ref && !e) return { error: "No enquiry matches that reference." };
  try { await assertEnquiryInScope(db, user, e?.id); } catch { return { error: "No enquiry matches that reference." }; }
  try {
    const r = await runAgent(db, { agentKey: z.string().max(60).parse(agentKey), text: input.text?.slice(0, 20_000) || undefined, task: input.task?.slice(0, 2000), enquiryId: e?.id, mode: "dry_run", actor });
    return { engine: r.engine, model: r.model, output: r.output, toolCalls: r.toolCalls, warnings: r.warnings, usage: r.usage };
  } catch (err) { return { error: (err as Error).message.slice(0, 300) }; }
}

/* ───────────── Integration Centre ───────────── */

export async function saveIntegrationAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const kind = str(fd, "kind"), spec = INTEGRATION_KINDS[kind];
  if (!spec) return back("/integrations", "Unknown integration type.");
  const config = Object.fromEntries(spec.config.map((f) => [f.key, str(fd, `config.${f.key}`)]));
  // Secrets are read from the form once, encrypted, and never echoed back.
  const secrets = Object.fromEntries(spec.secrets.map((f) => [f.key, String(fd.get(`secret.${f.key}`) ?? "")]));
  const id = await attempt("/integrations", () => saveIntegration(db, { id: str(fd, "id") || undefined, key: str(fd, "key") || undefined, name: str(fd, "name"), kind, config, secrets }, actor));
  back(`/integrations?edit=${id}`, "Saved. Run a connectivity check to confirm it works.");
}
export async function toggleIntegrationAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  await setIntegrationEnabled(db, uuid(fd), str(fd, "enabled") === "true", actor);
  back("/integrations", str(fd, "enabled") === "true" ? "Integration enabled." : "Integration disabled: workflows and agents can no longer use it.");
}
export async function checkIntegrationAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const r = await checkIntegration(db, uuid(fd), actor);
  back(str(fd, "returnTo") === "testing" ? "/testing" : "/integrations", `${r.ok ? "Connected" : "Check failed"} (${r.ms} ms): ${r.message}`);
}

/* ───────────── Testing Centre ───────────── */

export async function runCaseAction(fd: FormData) {
  const { db, actor } = await gate("review");
  const [c] = await db.select().from(schema.testCases).where(eq(schema.testCases.id, uuid(fd)));
  if (!c) return back("/testing", "Unknown test case.");
  const r = await runCase(db, c);
  await audit(db, actor, "testing.case_run", { type: "test_case", id: c.key }, { status: r.status });
  back(`/testing?case=${c.key}`, `${c.name}: ${r.status}. ${r.summary}`);
}
export async function runAllCasesAction(fd: FormData) {
  const { db, actor } = await gate("review");
  const kind = str(fd, "kind");
  const r = await runAllCases(db, actor, ["workflow", "agent", "duplicate"].includes(kind) ? kind : undefined);
  back("/testing", r.failed ? `${r.failed} of ${r.total} test(s) failed: ${r.failures.slice(0, 4).join(", ")}${r.failures.length > 4 ? "…" : ""}` : `All ${r.total} test(s) passed.`);
}
const json = (s: string, label: string) => { try { const v = JSON.parse(s || "{}"); if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(); return v as Record<string, unknown>; } catch { throw new Error(`${label} must be a JSON object`); } };
export async function saveCaseAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const row = await attempt("/testing", async () => {
    const d = z.object({ name: z.string().min(3).max(120), kind: z.enum(["workflow", "agent", "duplicate"]), target: z.string().min(1).max(60) }).parse({ name: str(fd, "name"), kind: str(fd, "kind"), target: str(fd, "target") });
    const key = `custom-${d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50)}`;
    const values = { ...d, key, input: json(str(fd, "input"), "Input"), mocks: json(str(fd, "mocks"), "Mock outputs"), expect: json(str(fd, "expect"), "Expectations") };
    const [r] = await db.insert(schema.testCases).values(values).onConflictDoUpdate({ target: schema.testCases.key, set: { ...values, lastStatus: null, lastResult: null }, setWhere: sql`${schema.testCases.builtin} = false` }).returning();
    if (!r) throw new Error("A built-in case already uses that name");
    return r;
  });
  await audit(db, actor, "testing.case_saved", { type: "test_case", id: row.key }, { kind: row.kind, target: row.target });
  back(`/testing?case=${row.key}`, "Test case saved.");
}
export async function deleteCaseAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const [c] = await db.select().from(schema.testCases).where(eq(schema.testCases.id, uuid(fd)));
  if (!c || c.builtin) return back("/testing", "Built-in cases cannot be deleted.");
  await db.delete(schema.testCases).where(eq(schema.testCases.id, c.id));
  await audit(db, actor, "testing.case_deleted", { type: "test_case", id: c.key });
  back("/testing", "Test case deleted.");
}

/** Run a workflow's draft in simulation against a batch of synthetic leads and summarise where they ended up. */
export async function runSyntheticBatchAction(fd: FormData) {
  const { db, actor } = await gate("review");
  const d = z.object({ seed: z.coerce.number().int().min(0).max(999999), count: z.coerce.number().int().min(1).max(50), workflow: z.string().max(64) }).parse({ seed: str(fd, "seed") || "1", count: str(fd, "count") || "20", workflow: str(fd, "workflow") });
  const [wf] = await db.select().from(schema.workflows).where(eq(schema.workflows.key, d.workflow));
  if (!wf) return back("/testing", "Choose a workflow.");
  const leads = syntheticLeads(d.seed, d.count, { injection: 1 }), tally: Record<string, number> = {};
  let failed = 0;
  for (const lead of leads) {
    try {
      const { run } = await startRun(db, { workflowId: wf.id, environment: "draft", mode: "simulation", triggerType: "test", payload: { enquiry: lead, syntheticKind: lead.kind }, actor });
      const done = await advanceRun(db, run.id, { inline: true });
      // The context is stored as jsonb, which does not keep key order, so the last step comes from the step log.
      const [last] = await db.select({ nodeId: schema.workflowRunSteps.nodeId }).from(schema.workflowRunSteps).where(eq(schema.workflowRunSteps.runId, run.id)).orderBy(desc(schema.workflowRunSteps.startedAt), desc(schema.workflowRunSteps.finishedAt)).limit(1);
      const end = done.status !== "succeeded" ? done.status : last?.nodeId ?? "trigger";
      tally[end] = (tally[end] ?? 0) + 1;
      if (done.status !== "succeeded") failed++;
    } catch { failed++; }
  }
  await audit(db, actor, "testing.synthetic_batch", { type: "workflow", id: wf.id }, { seed: d.seed, count: leads.length, failed, endedAt: tally });
  back(`/testing?seed=${d.seed}&count=${d.count}&workflow=${wf.key}`, `${leads.length} synthetic leads through “${wf.name}” (simulation). Last step reached — ${Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(", ")}.`);
}
