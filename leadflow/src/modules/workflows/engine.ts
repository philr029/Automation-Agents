/**
 * Persistent workflow run engine.
 *
 * A run is a database row that carries its own definition snapshot, data and frontier (the steps
 * still to execute), so any worker can pick it up after a restart. Runs are advanced by the existing
 * job queue (`workflow_run` jobs): scheduling, retries with exponential back-off and the dead state
 * all live in PostgreSQL and continue when no one is signed in.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { executeAction } from "@/automation/engine";
import { audit, getSettings } from "@/lib/store";
import { enquiryView } from "@/modules/leads/pipeline";
import { executeNode, isRetryable, type NodeOutcome } from "./nodes";
import { isTrigger, NODE_TYPES, TERMINAL, type Environment, type RunMode, type RunStatus, type WorkflowDefinition, type WorkflowNode } from "./types";
import { validateWorkflow } from "./validate";

const { workflows, workflowVersions, workflowRuns, workflowRunSteps, actions, enquiries, jobs } = schema;
export type Run = typeof workflowRuns.$inferSelect;
export type StartInput = {
  workflowId: string; environment: Environment; mode?: RunMode; triggerType: string; payload?: Record<string, unknown>; enquiryId?: string;
  idempotencyKey?: string; actor: string; mocks?: Record<string, unknown>; definition?: WorkflowDefinition;
};

const DEFAULT_RETRY: Record<string, { max: number; backoffSec: number }> = {
  "http.request": { max: 3, backoffSec: 30 }, "mcp.tool": { max: 3, backoffSec: 30 }, "agent.run": { max: 2, backoffSec: 30 }, "notify.email": { max: 3, backoffSec: 60 },
};
export const retryPolicy = (n: WorkflowNode) => n.retry ?? DEFAULT_RETRY[n.type] ?? { max: 1, backoffSec: 30 };
const nextNodes = (def: WorkflowDefinition, nodeId: string, branch?: string) => def.edges.filter((e) => e.from === nodeId && (e.branch ?? undefined) === (branch ?? undefined)).map((e) => e.to);
const enqueueRun = async (db: Db, runId: string, runAt = new Date()) => { await db.insert(jobs).values({ type: "workflow_run", payload: { runId }, runAt, maxAttempts: 3 }); };

/**
 * Create a run. Idempotent on `idempotencyKey`: a second start with the same key returns the first run.
 * Only production runs may be live; draft and testing runs are always dry runs or simulations.
 */
export async function startRun(db: Db, input: StartInput): Promise<{ run: Run; created: boolean }> {
  const [wf] = await db.select().from(workflows).where(eq(workflows.id, input.workflowId));
  if (!wf) throw new Error("Unknown workflow");
  let definition = input.definition, version: number | null = null;
  if (!definition) {
    if (input.environment === "draft") definition = wf.draft;
    else {
      version = input.environment === "testing" ? wf.testingVersion : wf.productionVersion;
      if (version == null) throw new Error(`“${wf.name}” has no ${input.environment} version yet`);
      definition = (await db.select().from(workflowVersions).where(and(eq(workflowVersions.workflowId, wf.id), eq(workflowVersions.version, version))))[0]?.definition;
    }
  }
  const v = validateWorkflow(definition);
  if (!v.ok || !v.definition) throw new Error(`The workflow cannot run: ${v.issues.find((i) => i.level === "error")?.message ?? "invalid definition"}`);
  let mode: RunMode = input.mode ?? (input.environment === "production" ? "live" : "dry_run");
  if (input.environment !== "production" && mode === "live") mode = "dry_run";
  if (mode === "live") {
    if (!wf.enabled) throw new Error(`“${wf.name}” is paused`);
    if ((await getSettings(db)).automation.killSwitch) throw new Error("The emergency stop is engaged: live workflow runs are not started");
  }
  const trigger = v.definition.nodes.find((n) => isTrigger(n.type))!;
  const [run] = await db.insert(workflowRuns).values({
    workflowId: wf.id, version, environment: input.environment, mode, triggerType: input.triggerType, idempotencyKey: input.idempotencyKey ?? `manual:${crypto.randomUUID()}`,
    enquiryId: input.enquiryId, definition: v.definition, context: { trigger: input.payload ?? {}, steps: {}, vars: {} }, frontier: [trigger.id], mocks: input.mocks, startedBy: input.actor,
  }).onConflictDoNothing().returning();
  if (!run) return { run: (await db.select().from(workflowRuns).where(eq(workflowRuns.idempotencyKey, input.idempotencyKey!)))[0], created: false };
  return { run, created: true };
}

/** Start a run and hand it to the background queue. */
export async function startQueued(db: Db, input: StartInput) {
  const r = await startRun(db, input);
  if (r.created) await enqueueRun(db, r.run.id);
  return r;
}

async function finishRun(db: Db, run: Run, status: RunStatus, error?: string) {
  await db.update(workflowRuns).set({ status, error: error?.slice(0, 500) ?? null, finishedAt: new Date(), frontier: status === "succeeded" ? [] : run.frontier }).where(eq(workflowRuns.id, run.id));
  if (status !== "failed" && status !== "dead") return;
  await audit(db, "system:workflow", `workflow.run_${status}`, { type: "workflow_run", id: run.id }, { workflowId: run.workflowId, environment: run.environment, mode: run.mode, error: error?.slice(0, 300) });
  if (run.environment !== "production" || run.mode !== "live") return;
  // Failure notification: internal recipients, through the same audited notification path as everything else.
  const st = await getSettings(db), [wf] = await db.select({ name: workflows.name }).from(workflows).where(eq(workflows.id, run.workflowId));
  if (!st.reports.recipients.length || st.automation.killSwitch) return;
  const [a] = await db.insert(actions).values({ type: "notify", summary: `Workflow “${wf?.name}” ${status === "dead" ? "exhausted its retries" : "failed"}`, payload: { to: st.reports.recipients, subject: `PR AI automation: workflow “${wf?.name}” ${status === "dead" ? "is in the dead-letter queue" : "failed"}`, body: (error ?? "").slice(0, 500), runId: run.id }, idempotencyKey: `wf-fail:${run.id}`, status: "approved", dryRun: false, decidedBy: "system:workflow", decidedAt: new Date() }).onConflictDoNothing().returning({ id: actions.id });
  if (a) await executeAction(db, a.id, "system:workflow").catch(() => undefined);
}

/**
 * Execute steps until the run finishes, waits for a person, or schedules a retry.
 * `inline` (tests, simulations) retries immediately instead of waiting for the back-off.
 */
export async function advanceRun(db: Db, runId: string, opts: { now?: Date; inline?: boolean; recover?: boolean } = {}): Promise<Run> {
  const reload = async () => (await db.select().from(workflowRuns).where(eq(workflowRuns.id, runId)))[0];
  let run = await reload();
  if (!run || TERMINAL.includes(run.status as RunStatus) || run.status === "waiting_approval") return run;
  // Claim: only one worker advances a run at a time. `recover` is set when the job queue re-delivers a
  // run whose worker died mid-step; the interrupted step is then executed again (side effects are keyed).
  const [claimed] = await db.update(workflowRuns).set({ status: "running", startedAt: run.startedAt ?? new Date() }).where(and(eq(workflowRuns.id, runId), inArray(workflowRuns.status, opts.recover ? ["queued", "running"] : ["queued"]))).returning();
  if (!claimed) return run;
  run = claimed;
  const def = run.definition, ctx = run.context as { trigger: Record<string, unknown>; steps: Record<string, Record<string, unknown>>; vars: Record<string, unknown> };
  let frontier = [...run.frontier];

  for (let guard = 0; frontier.length && guard < 500; guard++) {
    const now = opts.now ?? new Date();
    const [live] = await db.select({ cancel: workflowRuns.cancelRequested }).from(workflowRuns).where(eq(workflowRuns.id, runId));
    if (live.cancel) { await finishRun(db, { ...run, frontier }, "cancelled", "Cancelled on request."); return reload(); }
    if (run.mode === "live" && (await getSettings(db)).automation.killSwitch) { await finishRun(db, { ...run, frontier }, "cancelled", "Stopped: the emergency stop was engaged."); return reload(); }
    const nodeId = frontier[0], node = def.nodes.find((n) => n.id === nodeId);
    if (!node || ctx.steps[nodeId]) { frontier = frontier.slice(1); continue; } // each step runs at most once per run
    const [enq] = run.enquiryId ? await db.select().from(enquiries).where(eq(enquiries.id, run.enquiryId)) : [];
    const scope = { trigger: ctx.trigger, steps: ctx.steps, vars: ctx.vars, enquiry: enq ? { ...enquiryView(enq), categoryConfirmed: enq.categoryConfidence != null } : (ctx.trigger.enquiry ?? {}), run: { id: run.id, mode: run.mode, environment: run.environment } };
    const [step] = await db.insert(workflowRunSteps).values({ runId, nodeId, nodeType: node.type, status: "running", attempts: 1, startedAt: now })
      .onConflictDoUpdate({ target: [workflowRunSteps.runId, workflowRunSteps.nodeId], set: { status: "running", attempts: sql`${workflowRunSteps.attempts} + 1`, error: null } }).returning();
    let outcome: NodeOutcome;
    try { outcome = await executeNode({ db, run, node, scope, mode: run.mode as RunMode, now, attempt: step.attempts }); }
    catch (e) {
      const policy = retryPolicy(node), msg = (e as Error).message.slice(0, 500);
      if (isRetryable(e) && step.attempts < policy.max) {
        const delaySec = policy.backoffSec * 2 ** (step.attempts - 1);
        await db.update(workflowRunSteps).set({ status: "retrying", error: `Attempt ${step.attempts} failed: ${msg}. Retrying in ${delaySec}s.` }).where(eq(workflowRunSteps.id, step.id));
        if (opts.inline) continue;
        await db.update(workflowRuns).set({ status: "queued", frontier, context: ctx }).where(eq(workflowRuns.id, runId));
        await enqueueRun(db, runId, new Date(now.getTime() + delaySec * 1000));
        return reload();
      }
      await db.update(workflowRunSteps).set({ status: "failed", error: msg, finishedAt: new Date() }).where(eq(workflowRunSteps.id, step.id));
      await db.update(workflowRuns).set({ frontier, context: ctx }).where(eq(workflowRuns.id, runId));
      // Retries exhausted = dead letter (can be re-queued once the cause is fixed); anything else = failed.
      await finishRun(db, { ...run, frontier }, isRetryable(e) ? "dead" : "failed", `Step “${node.name ?? NODE_TYPES[node.type]?.label ?? node.id}”: ${msg}`);
      return reload();
    }
    const output = JSON.parse(JSON.stringify(outcome.output ?? {})) as Record<string, unknown>;
    if (outcome.wait) {
      await db.update(workflowRunSteps).set({ status: "waiting", output, actionId: outcome.wait.actionId }).where(eq(workflowRunSteps.id, step.id));
      await db.update(workflowRuns).set({ status: "waiting_approval", frontier, context: ctx }).where(eq(workflowRuns.id, runId));
      return reload();
    }
    ctx.steps[nodeId] = { ...output, ...(outcome.branch ? { branch: outcome.branch } : {}) };
    if (outcome.vars) Object.assign(ctx.vars, JSON.parse(JSON.stringify(outcome.vars)));
    frontier = [...frontier.slice(1), ...nextNodes(def, nodeId, outcome.branch).filter((n) => !ctx.steps[n] && !frontier.includes(n))];
    await db.update(workflowRunSteps).set({ status: "succeeded", output: ctx.steps[nodeId], finishedAt: new Date() }).where(eq(workflowRunSteps.id, step.id));
    await db.update(workflowRuns).set({ frontier, context: ctx }).where(eq(workflowRuns.id, runId));
  }
  await finishRun(db, { ...run, frontier }, "succeeded");
  return reload();
}

/**
 * Continue runs whose Review Queue item has been decided. Called right after a decision and on every
 * scheduler tick, so a run resumes even if the reviewer's browser closes mid-request.
 */
export async function settleWaitingRuns(db: Db, opts: { inline?: boolean } = {}): Promise<number> {
  const waiting = await db.select({ step: workflowRunSteps, action: actions }).from(workflowRunSteps).innerJoin(actions, eq(actions.id, workflowRunSteps.actionId)).where(eq(workflowRunSteps.status, "waiting"));
  let n = 0;
  for (const { step, action } of waiting) {
    const [run] = await db.select().from(workflowRuns).where(and(eq(workflowRuns.id, step.runId), eq(workflowRuns.status, "waiting_approval")));
    if (!run) continue;
    const isApproval = step.nodeType === "approval";
    let branch: string | undefined;
    if (action.status === "rejected") branch = "rejected";
    else if (action.status === "executed" || action.status === "superseded") branch = isApproval ? "approved" : "created";
    else if (action.status === "approved" && isApproval) branch = "approved";
    else if (action.status === "failed") {
      await db.update(workflowRunSteps).set({ status: "failed", error: action.error, finishedAt: new Date() }).where(eq(workflowRunSteps.id, step.id));
      await finishRun(db, run, "failed", `Step “${step.nodeId}”: the approved action failed — ${action.error ?? "no detail"}`);
      n++; continue;
    } else continue; // still pending, or approved but blocked by a write gate
    const ctx = run.context as { steps: Record<string, unknown> };
    ctx.steps[step.nodeId] = { ...(step.output ?? {}), branch, decision: action.status, decidedBy: action.decidedBy, result: action.result };
    const frontier = [...run.frontier.filter((f) => f !== step.nodeId), ...nextNodes(run.definition, step.nodeId, branch).filter((x) => !ctx.steps[x])];
    await db.update(workflowRunSteps).set({ status: "succeeded", output: ctx.steps[step.nodeId] as Record<string, unknown>, finishedAt: new Date() }).where(eq(workflowRunSteps.id, step.id));
    await db.update(workflowRuns).set({ status: "queued", frontier, context: ctx }).where(eq(workflowRuns.id, run.id));
    if (opts.inline) await advanceRun(db, run.id, { inline: true }); else await enqueueRun(db, run.id);
    n++;
  }
  return n;
}

export async function cancelRun(db: Db, runId: string, actor: string) {
  const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, runId));
  if (!run || TERMINAL.includes(run.status as RunStatus)) return false;
  await db.update(workflowRuns).set({ cancelRequested: true }).where(eq(workflowRuns.id, runId));
  // A run that is not executing right now (queued for a retry, or waiting for a person) is closed immediately.
  if (run.status !== "running") {
    await finishRun(db, run, "cancelled", `Cancelled by ${actor}.`);
    const linked = (await db.select({ id: workflowRunSteps.actionId }).from(workflowRunSteps).where(eq(workflowRunSteps.runId, runId))).map((s) => s.id).filter((x): x is string => !!x);
    if (linked.length) await db.update(actions).set({ status: "superseded", error: "The workflow run was cancelled." }).where(and(eq(actions.status, "pending"), inArray(actions.id, linked)));
  }
  await audit(db, actor, "workflow.run_cancelled", { type: "workflow_run", id: runId }, { previous: run.status });
  return true;
}

/** Put a failed or dead-lettered run back on the queue from the step that stopped it. */
export async function retryRun(db: Db, runId: string, actor: string) {
  const [run] = await db.select().from(workflowRuns).where(and(eq(workflowRuns.id, runId), inArray(workflowRuns.status, ["failed", "dead"])));
  if (!run) return false;
  await db.update(workflowRunSteps).set({ attempts: 0, status: "retrying" }).where(and(eq(workflowRunSteps.runId, runId), eq(workflowRunSteps.status, "failed")));
  await db.update(workflowRuns).set({ status: "queued", error: null, finishedAt: null, cancelRequested: false }).where(eq(workflowRuns.id, runId));
  await enqueueRun(db, runId);
  await audit(db, actor, "workflow.run_requeued", { type: "workflow_run", id: runId }, { previous: run.status });
  return true;
}
