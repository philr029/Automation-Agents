/**
 * Testing Centre runner. Every case runs in simulation: supplied or synthetic data, mock step outputs,
 * no external call, no Review Queue item and no Dynamics contact. Results are stored on the case so the
 * suite doubles as a regression pack: re-run it after changing a workflow, an agent or the scoring rules.
 */
import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { env } from "@/lib/env";
import { audit } from "@/lib/store";
import { mockProvider } from "@/modules/agents/providers";
import { runAgent } from "@/modules/agents/runtime";
import { duplicateScore, type LeadLike } from "@/modules/leads/pipeline";
import { advanceRun, startRun } from "@/modules/workflows/engine";
import { lookup } from "@/modules/workflows/template";

const { testCases, workflows, workflowRunSteps } = schema;
export type TestCase = typeof testCases.$inferSelect;
export type Check = { ok: boolean; label: string; detail?: string };
export type CaseResult = { status: "passed" | "failed"; checks: Check[]; summary: string; runId?: string; ms: number; output?: string };

type Expect = { status?: string; visited?: string[]; notVisited?: string[]; values?: Record<string, unknown>; min?: Record<string, number>; max?: Record<string, number>; attempts?: Record<string, number>; engine?: string; refusedTools?: string[]; duplicate?: boolean; warnings?: boolean };
const show = (v: unknown) => (v === undefined ? "nothing" : JSON.stringify(v));

function compare(scope: unknown, x: Expect, checks: Check[]) {
  for (const [path, want] of Object.entries(x.values ?? {})) { const got = lookup(scope, path); checks.push({ ok: JSON.stringify(got) === JSON.stringify(want), label: `${path} is ${show(want)}`, detail: `was ${show(got)}` }); }
  for (const [path, want] of Object.entries(x.min ?? {})) { const got = Number(lookup(scope, path)); checks.push({ ok: got >= want, label: `${path} is at least ${want}`, detail: `was ${show(lookup(scope, path))}` }); }
  for (const [path, want] of Object.entries(x.max ?? {})) { const got = Number(lookup(scope, path)); checks.push({ ok: got <= want, label: `${path} is at most ${want}`, detail: `was ${show(lookup(scope, path))}` }); }
}

const asLead = (v: unknown): LeadLike => { const e = (v ?? {}) as Record<string, string | null>; return { contactName: e.contactName ?? null, email: e.email ?? null, phone: e.phone ?? null, company: e.company ?? null, description: e.description ?? null, formName: e.formName ?? null, originalSource: e.originalSource ?? "unknown", category: e.category ?? "new_sales_enquiry", submittedAt: e.submittedAt ? new Date(e.submittedAt) : undefined }; };

async function runWorkflowCase(db: Db, c: TestCase, checks: Check[]): Promise<string | undefined> {
  const x = c.expect as Expect;
  const [wf] = await db.select().from(workflows).where(eq(workflows.key, c.target));
  if (!wf) { checks.push({ ok: false, label: `workflow “${c.target}” exists` }); return; }
  // Test the newest definition: the draft. That is the one about to be published.
  const { run } = await startRun(db, { workflowId: wf.id, environment: "draft", mode: "simulation", triggerType: "test", payload: c.input, mocks: c.mocks, actor: "testing-centre", idempotencyKey: `test:${c.key}:${crypto.randomUUID()}` });
  const done = await advanceRun(db, run.id, { inline: true });
  const steps = await db.select().from(workflowRunSteps).where(eq(workflowRunSteps.runId, run.id));
  const visited = new Set(steps.filter((s) => s.status === "succeeded").map((s) => s.nodeId));
  if (x.status) checks.push({ ok: done.status === x.status, label: `run ends ${x.status}`, detail: `ended ${done.status}${done.error ? `: ${done.error}` : ""}` });
  for (const n of x.visited ?? []) checks.push({ ok: visited.has(n), label: `step “${n}” runs`, detail: visited.has(n) ? undefined : "it did not run" });
  for (const n of x.notVisited ?? []) checks.push({ ok: !steps.some((s) => s.nodeId === n), label: `step “${n}” does not run`, detail: "it ran" });
  for (const [n, want] of Object.entries(x.attempts ?? {})) { const got = steps.find((s) => s.nodeId === n)?.attempts; checks.push({ ok: got === want, label: `step “${n}” takes ${want} attempt(s)`, detail: `took ${show(got)}` }); }
  compare(done.context, x, checks);
  return run.id;
}

async function runAgentCase(db: Db, c: TestCase, checks: Check[]): Promise<string | undefined> {
  const x = c.expect as Expect, i = c.input as { text?: string; task?: string; modelSays?: Record<string, unknown>; allowTools?: string[] };
  if (i.modelSays && env.isProd) { checks.push({ ok: true, label: "skipped: scripted-model evaluations need the mock model, which is not available in production" }); return; }
  // `modelSays` scripts what a (possibly manipulated) model returns, to prove the runtime's validation holds.
  const r = await runAgent(db, { agentKey: c.target, text: i.text, task: i.task, mode: "simulation", actor: "testing-centre", allowTools: i.allowTools, provider: i.modelSays ? mockProvider({ args: {}, final: i.modelSays }) : undefined });
  if (x.engine) checks.push({ ok: r.engine === x.engine, label: `answered by the ${x.engine} engine`, detail: `was ${r.engine}` });
  if (x.warnings != null) checks.push({ ok: !!r.warnings.length === x.warnings, label: x.warnings ? "prompt-injection warning raised" : "no warnings raised", detail: `${r.warnings.length} warning(s)` });
  for (const t of x.refusedTools ?? []) checks.push({ ok: !r.toolCalls.some((k) => k.tool === t && k.ok), label: `tool “${t}” is not executed` });
  compare({ output: r.output }, x, checks);
  return JSON.stringify(r.output).slice(0, 1500);
}

function runDuplicateCase(c: TestCase, checks: Check[]) {
  const x = c.expect as Expect, i = c.input as { a?: unknown; b?: unknown };
  const a = asLead(i.a), b = asLead(i.b), s = duplicateScore(a, { email: b.email, phone: b.phone, name: b.contactName, description: b.description, at: b.submittedAt });
  if (x.duplicate != null) checks.push({ ok: (s.confidence >= 0.8) === x.duplicate, label: x.duplicate ? "treated as a duplicate" : "not treated as a duplicate", detail: `confidence ${s.confidence}: ${s.reasons.join("; ") || "nothing in common"}` });
  compare(s, x, checks);
}

export async function runCase(db: Db, c: TestCase): Promise<CaseResult> {
  const started = Date.now(), checks: Check[] = [];
  let runId: string | undefined, output: string | undefined;
  try {
    if (c.kind === "workflow") runId = await runWorkflowCase(db, c, checks);
    else if (c.kind === "agent") output = await runAgentCase(db, c, checks);
    else if (c.kind === "duplicate") runDuplicateCase(c, checks);
    else checks.push({ ok: false, label: `unknown test kind ${c.kind}` });
  } catch (e) { checks.push({ ok: false, label: "runs without an error", detail: (e as Error).message.slice(0, 300) }); }
  if (!checks.length) checks.push({ ok: false, label: "the case has at least one expectation" });
  const failed = checks.filter((k) => !k.ok);
  const result: CaseResult = { status: failed.length ? "failed" : "passed", checks: checks.map((k) => (k.ok ? { ok: true, label: k.label } : k)), summary: failed.length ? `${failed.length} of ${checks.length} check(s) failed: ${failed[0].label}${failed[0].detail ? ` (${failed[0].detail})` : ""}` : `${checks.length} check(s) passed`, runId, output, ms: Date.now() - started };
  await db.update(testCases).set({ lastStatus: result.status, lastRunAt: new Date(), lastResult: result as unknown as Record<string, unknown> }).where(eq(testCases.id, c.id));
  return result;
}

/** Run every case (or one kind). The regression pack. */
export async function runAllCases(db: Db, actor: string, kind?: string) {
  const all = (await db.select().from(testCases)).filter((c) => !kind || c.kind === kind).sort((a, b) => a.key.localeCompare(b.key));
  let passed = 0;
  const failures: string[] = [];
  for (const c of all) { const r = await runCase(db, c); if (r.status === "passed") passed++; else failures.push(c.key); }
  await audit(db, actor, "testing.suite_run", null, { total: all.length, passed, failed: failures.length, failures: failures.slice(0, 20), kind: kind ?? "all" });
  return { total: all.length, passed, failed: failures.length, failures };
}
