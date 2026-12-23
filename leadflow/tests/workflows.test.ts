import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { decideAction, executeAction } from "@/automation/engine";
import { decryptJson, signLeadflow } from "@/lib/crypto";
import { getSettings, saveSettings, verifyAuditChain } from "@/lib/store";
import { drain, tick } from "@/jobs/runner";
import { advanceRun, cancelRun, retryRun, settleWaitingRuns, startQueued, startRun } from "@/modules/workflows/engine";
import { generateFromText, generateWorkflow } from "@/modules/workflows/generate";
import { createWorkflow, promote, restoreDraft, rollback, saveDraft, versionsOf } from "@/modules/workflows/store";
import { TEMPLATES, templateByKey } from "@/modules/workflows/templates";
import { evaluate, lookup, render, resolve } from "@/modules/workflows/template";
import { dispatchEnquiryTriggers, dispatchSchedules, handleWorkflowHook, scheduleSlot } from "@/modules/workflows/triggers";
import type { WorkflowDefinition } from "@/modules/workflows/types";
import { validateWorkflow } from "@/modules/workflows/validate";
import { syntheticLeads } from "@/modules/testing/synthetic";
import { at, cycle, enquiryFor, freshDb } from "./helpers";

const { workflows, workflowRuns, workflowRunSteps, actions, enquiries, jobs } = schema;
const wfByKey = async (db: Db, key: string) => (await db.select().from(workflows).where(eq(workflows.key, key)))[0];
const stepsOf = (db: Db, runId: string) => db.select().from(workflowRunSteps).where(eq(workflowRunSteps.runId, runId));
const [lead] = syntheticLeads(7, 1, { sales: 1, support: 0, spam: 0, incomplete: 0, duplicate: 0 });
const toProduction = async (db: Db, id: string) => { await promote(db, id, "testing", "t"); await promote(db, id, "production", "t"); };
const def = (nodes: WorkflowDefinition["nodes"], edges: WorkflowDefinition["edges"]): WorkflowDefinition => ({ nodes, edges });
const n = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } });

describe("workflow definitions", () => {
  it("accepts every built-in template", () => { for (const t of TEMPLATES.filter((t) => t.key !== "webhook-to-rest")) expect(validateWorkflow(t.definition).issues.filter((i) => i.level === "error"), t.key).toEqual([]); });
  it("rejects cycles, missing triggers, unknown steps and wrong branch labels", () => {
    const errs = (d: unknown) => validateWorkflow(d).issues.filter((i) => i.level === "error").map((i) => i.message).join(" | ");
    expect(errs(def([n("a", "lead.validate")], []))).toMatch(/trigger/i);
    expect(errs(def([n("t", "trigger.manual"), n("a", "lead.validate"), n("b", "lead.classify")], [{ from: "t", to: "a" }, { from: "a", to: "b" }, { from: "b", to: "a" }]))).toMatch(/loop|cycle/i);
    expect(errs(def([n("t", "trigger.manual"), n("a", "shell.exec")], [{ from: "t", to: "a" }]))).toMatch(/unknown|not a known/i);
    expect(errs(def([n("t", "trigger.manual"), n("c", "condition", { condition: { match: "all", rules: [{ left: "enquiry.email", op: "exists", right: "" }] } }), n("a", "lead.validate")], [{ from: "t", to: "c" }, { from: "c", to: "a", branch: "maybe" }]))).toMatch(/outputs/);
    expect(errs(def([n("t", "trigger.schedule", { mode: "interval", everyMinutes: 1 })], []))).toMatch(/5 minutes/);
  });
  it("templates are data, not code", () => {
    const scope = { enquiry: { email: "a@b.example", score: 70 }, steps: { q: { qualified: true, list: ["x"] } } };
    expect(render("Hi {{enquiry.email}} {{constructor.name}} {{enquiry.__proto__.x}}", scope)).toBe("Hi a@b.example  ");
    expect(lookup(scope, "constructor")).toBeUndefined();
    expect(resolve("{{steps.q.qualified}}", scope)).toBe(true);
    expect(evaluate({ match: "all", rules: [{ left: "enquiry.score", op: "gte", right: "60" }, { left: "steps.q.list", op: "contains", right: "x" }] }, scope).result).toBe(true);
    expect(evaluate({ match: "any", rules: [{ left: "enquiry.missing", op: "exists", right: "" }, { left: "enquiry.score", op: "lt", right: "10" }] }, scope).result).toBe(false);
  });
});

describe("run engine", () => {
  it("simulates the lead intake template end to end without side effects", async () => {
    const db = await freshDb(), wf = await wfByKey(db, "lead-intake");
    const before = (await db.select().from(actions)).length;
    const { run } = await startRun(db, { workflowId: wf.id, environment: "draft", mode: "simulation", triggerType: "test", payload: { enquiry: lead }, actor: "t" });
    const done = await advanceRun(db, run.id, { inline: true });
    expect(done.status).toBe("succeeded");
    const ctx = done.context as { steps: Record<string, Record<string, unknown>> };
    expect(ctx.steps.qualify.qualified).toBe(true);
    expect(ctx.steps.create_lead.simulated).toBe(true);
    expect(Object.keys(ctx.steps)).toEqual(expect.arrayContaining(["validate", "classify", "dedupe", "assign", "create_task", "notify"]));
    expect(ctx.steps.review).toBeUndefined();
    expect((await db.select().from(actions)).length).toBe(before); // nothing proposed
  });

  it("never runs draft or testing versions live", async () => {
    const db = await freshDb(), wf = await wfByKey(db, "lead-intake");
    const { run } = await startRun(db, { workflowId: wf.id, environment: "testing", mode: "live", triggerType: "manual", payload: { enquiry: lead }, actor: "t" });
    expect(run.mode).toBe("dry_run");
    const done = await advanceRun(db, run.id, { inline: true });
    expect(done.status).toBe("succeeded");
    expect((done.context as { steps: Record<string, { dryRun?: boolean }> }).steps.create_lead.dryRun).toBe(true);
  });

  it("is idempotent on the run key", async () => {
    const db = await freshDb(), wf = await wfByKey(db, "lead-intake");
    const a = await startQueued(db, { workflowId: wf.id, environment: "draft", triggerType: "test", payload: { enquiry: lead }, actor: "t", idempotencyKey: "k1" });
    const b = await startQueued(db, { workflowId: wf.id, environment: "draft", triggerType: "test", payload: { enquiry: lead }, actor: "t", idempotencyKey: "k1" });
    expect(a.created).toBe(true); expect(b.created).toBe(false); expect(b.run.id).toBe(a.run.id);
    expect((await db.select().from(jobs).where(eq(jobs.type, "workflow_run"))).length).toBe(1);
  });

  it("pauses a live run for approval, creates Dynamics records only through the review queue, and resumes", async () => {
    const db = await freshDb();
    await cycle(db, at(60));
    const e = (await db.select().from(enquiries)).find((x) => x.status === "missing_dynamics_record" && x.email && x.contactName)!;
    expect(e).toBeTruthy();
    // Remove the rule-based proposal so the workflow's own proposal is the one under test.
    await db.delete(actions).where(eq(actions.enquiryId, e.id));
    const wf = await createWorkflow(db, { name: "Lead then task", definition: def([n("trigger", "trigger.manual"), n("create_lead", "crm.createLead"), n("create_task", "crm.createTask", { dueInHours: 4 }), n("note", "set", { values: { outcome: "rejected" } })],
      [{ from: "trigger", to: "create_lead" }, { from: "create_lead", to: "create_task", branch: "created" }, { from: "create_lead", to: "note", branch: "rejected" }]) }, "t");
    await toProduction(db, wf.id);
    const { run } = await startRun(db, { workflowId: wf.id, environment: "production", triggerType: "manual", enquiryId: e.id, actor: "t" });
    expect(run.mode).toBe("live");
    let r = await advanceRun(db, run.id, { inline: true });
    expect(r.status).toBe("waiting_approval");
    const [proposal] = await db.select().from(actions).where(and(eq(actions.enquiryId, e.id), eq(actions.type, "create_lead")));
    expect(proposal.status).toBe("pending");
    expect((await db.select().from(schema.crmRecords).where(eq(schema.crmRecords.entity, "lead"))).some((l) => (l.data as { email?: string }).email === e.email)).toBe(false);

    // Approved while Dynamics writes are switched off: the gate holds and the run keeps waiting.
    await decideAction(db, proposal.id, "approved", "reviewer@test");
    expect((await executeAction(db, proposal.id, "reviewer@test", at(61))).status).toBe("blocked");
    await settleWaitingRuns(db, { inline: true });
    expect((await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id)))[0].status).toBe("waiting_approval");

    // Writes enabled (mock CRM): the lead is created by executeAction and the run moves on to the task proposal.
    const st = await getSettings(db);
    await saveSettings(db, { ...st, automation: { ...st.automation, writesEnabled: true } }, "admin@test");
    expect((await executeAction(db, proposal.id, "reviewer@test", at(62))).status).toBe("executed");
    await settleWaitingRuns(db, { inline: true });
    r = (await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id)))[0];
    expect(r.status).toBe("waiting_approval");
    const [task] = await db.select().from(actions).where(and(eq(actions.enquiryId, e.id), eq(actions.type, "create_task")));
    expect(task.status).toBe("pending");
    expect((task.payload as { regardingId: string }).regardingId).toBe((await db.select().from(enquiries).where(eq(enquiries.id, e.id)))[0].dynamicsLeadId);
    await decideAction(db, task.id, "rejected", "reviewer@test", "not needed");
    await settleWaitingRuns(db, { inline: true });
    r = (await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id)))[0];
    expect(r.status).toBe("succeeded");
    expect((r.context as { steps: Record<string, { branch: string }> }).steps.create_task.branch).toBe("rejected");
    expect((await verifyAuditChain(db)).ok).toBe(true);
  });

  it("resumes an approval checkpoint from the background queue", async () => {
    const db = await freshDb();
    const wf = await createWorkflow(db, { name: "Checkpoint", definition: def([n("trigger", "trigger.manual"), n("ok", "approval", { summary: "Continue?" }), n("yes", "set", { values: { went: "yes" } }), n("no", "set", { values: { went: "no" } })],
      [{ from: "trigger", to: "ok" }, { from: "ok", to: "yes", branch: "approved" }, { from: "ok", to: "no", branch: "rejected" }]) }, "t");
    await toProduction(db, wf.id);
    const { run } = await startQueued(db, { workflowId: wf.id, environment: "production", triggerType: "manual", actor: "t" });
    await drain(db);
    const [a] = await db.select().from(actions).where(eq(actions.type, "workflow_approval"));
    expect(a.status).toBe("pending");
    await decideAction(db, a.id, "approved", "reviewer@test");
    await tick(db); await drain(db);
    const [r] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id));
    expect(r.status).toBe("succeeded");
    expect((r.context as { vars: { went: string } }).vars.went).toBe("yes");
  });

  it("retries with back-off, then dead-letters, and can be re-queued", async () => {
    const db = await freshDb(), wf = await wfByKey(db, "lead-intake");
    const start = (mocks: Record<string, unknown>) => startQueued(db, { workflowId: wf.id, environment: "draft", mode: "simulation", triggerType: "test", payload: { enquiry: lead }, mocks, actor: "t" });
    const { run } = await start({ notify: { fail: 1, error: "Simulated outage" } });
    await drain(db);
    let [r] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id));
    expect(r.status).toBe("queued"); // waiting for the back-off
    const retry = (await db.select().from(jobs).where(eq(jobs.type, "workflow_run"))).find((j) => j.status === "queued")!;
    expect(retry.runAt.getTime()).toBeGreaterThan(Date.now() + 30_000);
    await drain(db, 50, new Date(Date.now() + 10 * 60_000));
    [r] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id));
    expect(r.status).toBe("succeeded");
    expect((await stepsOf(db, run.id)).find((s) => s.nodeId === "notify")!.attempts).toBe(2);

    const dead = await start({ notify: { fail: 99, error: "Simulated outage" } });
    const d = await advanceRun(db, dead.run.id, { inline: true });
    expect(d.status).toBe("dead");
    expect(d.error).toMatch(/Simulated outage/);
    expect(await retryRun(db, dead.run.id, "admin@test")).toBe(true);
    expect((await db.select().from(workflowRuns).where(eq(workflowRuns.id, dead.run.id)))[0].status).toBe("queued");
  });

  it("cancels a waiting run and withdraws its pending review item", async () => {
    const db = await freshDb();
    const wf = await createWorkflow(db, { name: "Cancel me", definition: def([n("trigger", "trigger.manual"), n("ok", "approval", { summary: "Continue?" })], []) }, "t");
    await db.update(workflows).set({ draft: def([n("trigger", "trigger.manual"), n("ok", "approval", { summary: "Continue?" })], [{ from: "trigger", to: "ok" }]) }).where(eq(workflows.id, wf.id));
    await toProduction(db, wf.id);
    const { run } = await startRun(db, { workflowId: wf.id, environment: "production", triggerType: "manual", actor: "t" });
    await advanceRun(db, run.id, { inline: true });
    expect(await cancelRun(db, run.id, "admin@test")).toBe(true);
    expect((await db.select().from(workflowRuns).where(eq(workflowRuns.id, run.id)))[0].status).toBe("cancelled");
    expect((await db.select().from(actions).where(eq(actions.type, "workflow_approval")))[0].status).toBe("superseded");
    expect(await cancelRun(db, run.id, "admin@test")).toBe(false);
  });

  it("the emergency stop blocks new live runs and halts running ones", async () => {
    const db = await freshDb(), wf = await wfByKey(db, "daily-health-check");
    const { run } = await startRun(db, { workflowId: wf.id, environment: "production", triggerType: "manual", actor: "t" });
    const st = await getSettings(db);
    await saveSettings(db, { ...st, automation: { ...st.automation, killSwitch: true } }, "admin@test");
    expect((await advanceRun(db, run.id, { inline: true })).status).toBe("cancelled");
    await expect(startRun(db, { workflowId: wf.id, environment: "production", triggerType: "manual", actor: "t" })).rejects.toThrow(/emergency stop/);
    expect(await dispatchSchedules(db, at(24 * 60))).toBe(0);
  });
});

describe("versions and environments", () => {
  it("publishes immutable versions, promotes through testing, and rolls back", async () => {
    const db = await freshDb();
    const wf = await createWorkflow(db, { name: "Versioned", definition: templateByKey("missing-task-follow-up")!.definition }, "t");
    await expect(promote(db, wf.id, "production", "t")).rejects.toThrow(/testing first/);
    expect(await promote(db, wf.id, "testing", "t", "first")).toBe(1);
    expect(await promote(db, wf.id, "production", "t")).toBe(1);
    const changed = { ...wf.draft, nodes: wf.draft.nodes.map((x) => (x.id === "create_task" ? { ...x, config: { ...x.config, dueInHours: 2 } } : x)) };
    expect((await saveDraft(db, wf.id, changed, "t")).ok).toBe(true);
    expect(await promote(db, wf.id, "testing", "t", "faster")).toBe(2);
    let [row] = await db.select().from(workflows).where(eq(workflows.id, wf.id));
    expect([row.testingVersion, row.productionVersion]).toEqual([2, 1]); // production untouched until promoted
    await promote(db, wf.id, "production", "t");
    await rollback(db, wf.id, 1, "t");
    [row] = await db.select().from(workflows).where(eq(workflows.id, wf.id));
    expect(row.productionVersion).toBe(1);
    const versions = await versionsOf(db, wf.id);
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions[1].definition.nodes.find((x) => x.id === "create_task")!.config.dueInHours).toBe(4);
    await restoreDraft(db, wf.id, 1, "t");
    expect((await db.select().from(workflows).where(eq(workflows.id, wf.id)))[0].draft.nodes.find((x) => x.id === "create_task")!.config.dueInHours).toBe(4);
    await expect(rollback(db, wf.id, 9, "t")).rejects.toThrow();
  });
  it("refuses to publish an invalid draft", async () => {
    const db = await freshDb();
    const wf = await createWorkflow(db, { name: "Broken", definition: def([n("trigger", "trigger.manual"), n("a", "agent.run", {})], [{ from: "trigger", to: "a" }]) }, "t");
    await expect(promote(db, wf.id, "testing", "t")).rejects.toThrow(/needs an agent/);
  });
});

describe("triggers", () => {
  it("computes schedule slots", () => {
    expect(scheduleSlot({ mode: "daily", time: "07:30" }, new Date("2026-11-18T07:29:00Z"))).toBeNull();
    expect(scheduleSlot({ mode: "daily", time: "07:30" }, new Date("2026-11-18T07:31:00Z"))).toBe("d2026-11-18");
    expect(scheduleSlot({ mode: "weekly", time: "07:30", weekday: 3 }, new Date("2026-11-18T09:00:00Z"))).toBe("w2026-11-18"); // a Wednesday
    expect(scheduleSlot({ mode: "weekly", time: "07:30", weekday: 4 }, new Date("2026-11-18T09:00:00Z"))).toBeNull();
    expect(scheduleSlot({ mode: "interval", everyMinutes: 15 }, new Date("2026-11-18T09:00:00Z"))).not.toBe(scheduleSlot({ mode: "interval", everyMinutes: 15 }, new Date("2026-11-18T09:16:00Z")));
  });
  it("starts a scheduled production workflow once per slot", async () => {
    const db = await freshDb(), now = new Date("2026-11-19T08:00:00Z");
    expect(await dispatchSchedules(db, now)).toBe(1); // daily-health-check is in production in the sandbox seed
    expect(await dispatchSchedules(db, new Date("2026-11-19T09:00:00Z"))).toBe(0);
    await drain(db);
    const [r] = await db.select().from(workflowRuns).where(eq(workflowRuns.triggerType, "schedule"));
    expect(r.status).toBe("succeeded");
    expect((r.context as { steps: { monitor: { engine: string } } }).steps.monitor.engine).toBe("built-in");
  });
  it("starts one lead-triggered run per new enquiry, only for production workflows", async () => {
    const db = await freshDb(), wf = await wfByKey(db, "lead-intake");
    await cycle(db, at(60));
    expect(await dispatchEnquiryTriggers(db)).toBe(0); // lead-intake is only in testing
    await promote(db, wf.id, "production", "t");
    await db.update(workflows).set({ productionSince: new Date(Date.now() - 3600_000) }).where(eq(workflows.id, wf.id));
    const total = (await db.select().from(enquiries)).length;
    expect(await dispatchEnquiryTriggers(db)).toBe(total);
    expect(await dispatchEnquiryTriggers(db)).toBe(0);
    await drain(db, 200);
    const runs = await db.select().from(workflowRuns).where(eq(workflowRuns.workflowId, wf.id));
    expect(runs.every((r) => ["succeeded", "waiting_approval"].includes(r.status)), JSON.stringify(runs.filter((r) => !["succeeded", "waiting_approval"].includes(r.status)).map((r) => r.error))).toBe(true);
    const [fd] = await enquiryFor(db, "billing");
    if (fd) expect(runs.find((r) => r.enquiryId === fd.id)?.status).toBe("succeeded");
  });
  it("accepts a signed webhook once and rejects forgeries and replays", async () => {
    const db = await freshDb();
    const wf = await createWorkflow(db, { name: "Hook", definition: def([n("trigger", "trigger.webhook"), n("keep", "set", { values: { ref: "{{trigger.body.reference}}" } })], [{ from: "trigger", to: "keep" }]) }, "t");
    await toProduction(db, wf.id);
    const secret = decryptJson((await db.select().from(workflows).where(eq(workflows.id, wf.id)))[0].webhookSecretEnc).secret;
    const body = JSON.stringify({ reference: "REF-1" }), now = new Date();
    const send = (sig: string, delivery = "d-1") => handleWorkflowHook(db, wf.key, { rawBody: body, headers: new Headers({ "x-leadflow-signature": sig, "x-leadflow-delivery": delivery }) }, now);
    expect((await send(signLeadflow(body, "wrong-secret"))).status).toBe(401);
    expect((await send(signLeadflow(body, secret, Math.floor(now.getTime() / 1000) - 3600))).status).toBe(401);
    expect((await send(signLeadflow(body, secret))).status).toBe(202);
    expect((await send(signLeadflow(body, secret))).body.duplicate).toBe(true);
    expect((await handleWorkflowHook(db, "lead-intake", { rawBody: body, headers: new Headers({ "x-leadflow-signature": signLeadflow(body, secret), "x-leadflow-delivery": "d-2" }) }, now)).status).toBe(404);
    await drain(db);
    const [r] = await db.select().from(workflowRuns).where(eq(workflowRuns.workflowId, wf.id));
    expect((r.context as { vars: { ref: string } }).vars.ref).toBe("REF-1");
  });
});

describe("natural language generation", () => {
  it("builds a valid lead workflow from a description", () => {
    const g = generateFromText("When a new lead arrives from Leadpages, validate the data, ignore spam, check for duplicates, score it, and if qualified create a Dynamics lead and a follow-up task within 4 hours, then email sales@northfield.example.");
    const v = validateWorkflow(g.definition);
    expect(v.issues.filter((i) => i.level === "error")).toEqual([]);
    const types = g.definition.nodes.map((x) => x.type);
    expect(types).toEqual(["trigger.lead", "lead.validate", "lead.classify", "condition", "lead.dedupe", "condition", "lead.qualify", "condition", "crm.createLead", "crm.createTask", "notify.email"]);
    expect(g.definition.nodes[0].config.sources).toBe("leadpages");
    expect(g.definition.nodes.find((x) => x.type === "crm.createTask")!.config.dueInHours).toBe(4);
    expect(g.definition.nodes.at(-1)!.config.to).toBe("sales@northfield.example");
  });
  it("recognises schedules and monitoring", () => {
    const g = generateFromText("Every day at 6:30 check the health of the platform and alert the team if anything is failing");
    expect(g.definition.nodes[0]).toMatchObject({ type: "trigger.schedule", config: { mode: "daily", time: "06:30" } });
    expect(g.definition.nodes.map((x) => x.id)).toEqual(["trigger", "monitor", "has_issues", "notify"]);
    expect(validateWorkflow(g.definition).ok).toBe(true);
  });
  it("discards an invalid model draft and falls back to the built-in generator", async () => {
    const db = await freshDb();
    const bad = { name: "scripted", model: "scripted", step: async () => ({ text: '{"nodes":[{"id":"x","type":"shell.exec","config":{}}],"edges":[]}', calls: [], raw: null, usage: { input: 10, output: 5 }, stop: "end" as const }) };
    const g = await generateWorkflow(db, "When a new enquiry arrives, score it and notify the team", { provider: bad });
    expect(g.method).toBe("rules");
    expect(g.notes.join(" ")).toMatch(/did not pass validation/);
    const good = { ...bad, step: async () => ({ text: 'Here you go: {"nodes":[{"id":"trigger","type":"trigger.manual","config":{}},{"id":"check","type":"lead.validate","config":{}}],"edges":[{"from":"trigger","to":"check"}]}', calls: [], raw: null, usage: { input: 10, output: 5 }, stop: "end" as const }) };
    expect((await generateWorkflow(db, "validate it", { provider: good })).method).toBe("ai");
    expect((await db.select().from(schema.usageEvents)).filter((u) => u.agentKey === "workflow-generator").length).toBe(2);
  });
});
