import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { decideAction, executeAction, proposeActions } from "@/automation/engine";
import { enqueue, runOne } from "@/jobs/runner";
import { getSettings, saveSettings } from "@/lib/store";
import { buildDailyReport, reportCsv, reportHtml, runDailyReport } from "@/reports/daily";
import { at, cycle, enquiryFor, freshDb, sourceByKey } from "./helpers";

let db: Db;
const NOW = at(2);
const setAutomation = async (patch: Record<string, boolean>) => { const st = await getSettings(db); await saveSettings(db, { ...st, automation: { ...st.automation, ...patch } }, "test"); };
const actionFor = async (email: string, type: string) => {
  const [e] = await enquiryFor(db, email);
  const [a] = await db.select().from(schema.actions).where(and(eq(schema.actions.enquiryId, e.id), eq(schema.actions.type, type)));
  return { e, a };
};
const crmCount = async (entity: string) => (await db.select().from(schema.crmRecords).where(eq(schema.crmRecords.entity, entity))).length;
const setCrmFailure = async (mode: string | null) => {
  const crm = await sourceByKey(db, "dynamics"); const config = { ...crm.config }; if (mode) config.mockFailure = mode; else delete config.mockFailure;
  await db.update(schema.sources).set({ config }).where(eq(schema.sources.id, crm.id));
};

beforeEach(async () => { db = await freshDb(); await cycle(db, NOW); });

describe("approved write actions", () => {
  it("approval alone does not write: every gate must be open", async () => {
    const { a } = await actionFor("amara.okafor", "create_lead");
    expect(a.status).toBe("pending");
    const leads = await crmCount("lead");
    expect((await executeAction(db, a.id, "rev", NOW)).message).toMatch(/Not executed: action is pending/);
    await decideAction(db, a.id, "approved", "reviewer@example.org", "checked");
    const blocked = await executeAction(db, a.id, "reviewer@example.org", NOW);
    expect(blocked.status).toBe("blocked");
    expect(blocked.message).toMatch(/switched off/);
    expect(await crmCount("lead")).toBe(leads);
    await setAutomation({ writesEnabled: true, killSwitch: true });
    expect((await executeAction(db, a.id, "reviewer@example.org", NOW)).message).toMatch(/emergency stop/);
    expect(await crmCount("lead")).toBe(leads);
  });

  it("executes exactly once, links the new lead and reconciles the enquiry", async () => {
    await setAutomation({ writesEnabled: true });
    const { e, a } = await actionFor("amara.okafor", "create_lead");
    await decideAction(db, a.id, "approved", "reviewer@example.org");
    const leads = await crmCount("lead");
    const out = await executeAction(db, a.id, "reviewer@example.org", NOW);
    expect(out.status).toBe("executed");
    expect(await crmCount("lead")).toBe(leads + 1);
    const again = await executeAction(db, a.id, "reviewer@example.org", NOW);
    expect(again.message).toMatch(/Not executed: action is executed/);
    expect(await crmCount("lead")).toBe(leads + 1);
    const [after] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, e.id));
    expect(after.dynamicsLeadId).toBeTruthy();
    expect(after.status).not.toBe("missing_dynamics_record");
    // The same rule never proposes the same thing twice for the same enquiry.
    const before = (await db.select().from(schema.actions)).length;
    await db.update(schema.enquiries).set({ status: "missing_dynamics_record" }).where(eq(schema.enquiries.id, e.id));
    await proposeActions(db, [e.id], NOW);
    expect((await db.select().from(schema.actions)).length).toBe(before);
    const log = (await db.select().from(schema.auditLog)).filter((r) => r.entityId === a.id).map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(["action.approved", "action.executed"]));
  });

  it("a rejected action can never be executed", async () => {
    await setAutomation({ writesEnabled: true });
    const { a } = await actionFor("priya.raman", "create_lead");
    await decideAction(db, a.id, "rejected", "reviewer@example.org", "already handled by phone");
    const leads = await crmCount("lead");
    expect((await executeAction(db, a.id, "reviewer@example.org", NOW)).message).toMatch(/rejected/);
    expect(await crmCount("lead")).toBe(leads);
  });

  it("does not create a lead if one appeared between proposal and approval", async () => {
    await setAutomation({ writesEnabled: true });
    const { e, a } = await actionFor("amara.okafor", "create_lead");
    await db.insert(schema.crmRecords).values({ entity: "lead", id: "late-lead-1", emailNorm: e.emailNorm, createdOn: at(1), data: { id: "late-lead-1", fullName: e.contactName, email: e.email, createdOn: at(1).toISOString(), state: "open", ownerId: "someone" } });
    await decideAction(db, a.id, "approved", "reviewer@example.org");
    const leads = await crmCount("lead");
    const out = await executeAction(db, a.id, "reviewer@example.org", NOW);
    expect(out.status).toBe("superseded");
    expect(await crmCount("lead")).toBe(leads);
  });

  it("a temporary outage keeps the action retryable; a hard failure marks the enquiry as a synchronisation failure", async () => {
    await setAutomation({ writesEnabled: true });
    const { e, a } = await actionFor("amara.okafor", "create_lead");
    await decideAction(db, a.id, "approved", "reviewer@example.org");
    await setCrmFailure("outage");
    const soft = await executeAction(db, a.id, "reviewer@example.org", NOW);
    expect(soft).toMatchObject({ status: "approved", retryable: true });
    expect((await db.select().from(schema.actions).where(eq(schema.actions.id, a.id)))[0].status).toBe("approved");
    await setCrmFailure("auth_expired");
    const hard = await executeAction(db, a.id, "reviewer@example.org", NOW);
    expect(hard.status).toBe("failed");
    expect((await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, e.id)))[0].status).toBe("synchronisation_failure");
    await setCrmFailure(null);
  });

  it("the emergency stop also stops new proposals", async () => {
    await setAutomation({ killSwitch: true });
    const [e] = await enquiryFor(db, "priya.raman");
    await db.delete(schema.actions).where(eq(schema.actions.enquiryId, e.id));
    expect(await proposeActions(db, [e.id], NOW)).toBe(0);
  });
});

describe("outages are never reported as 'nothing missing'", () => {
  it("when Dynamics is unreachable, open enquiries become 'source unavailable', not 'missing'", async () => {
    db = await freshDb();
    await setCrmFailure("outage");
    await cycle(db, NOW);
    const crm = await sourceByKey(db, "dynamics");
    expect(crm.status).not.toBe("healthy");
    expect(crm.lastSuccessAt).toBeNull();
    const rows = await db.select().from(schema.enquiries);
    expect(rows.filter((r) => r.status === "missing_dynamics_record")).toHaveLength(0);
    expect(rows.filter((r) => r.status === "source_unavailable").length).toBeGreaterThan(5);
    expect(rows.find((r) => r.status === "source_unavailable")!.explanation).toMatch(/Dynamics/);
    expect(await db.select().from(schema.actions).where(eq(schema.actions.type, "create_lead"))).toHaveLength(0);
    // Recovery: the next successful cycle reconciles normally.
    await setCrmFailure(null);
    await cycle(db, at(4));
    const after = await db.select().from(schema.enquiries);
    expect(after.filter((r) => r.status === "source_unavailable")).toHaveLength(0);
    expect(after.filter((r) => r.status === "missing_dynamics_record").length).toBeGreaterThan(0);
  });

  it("throttling is recorded and backs off without marking the credentials as bad", async () => {
    db = await freshDb();
    const fd = await sourceByKey(db, "freshdesk");
    await db.update(schema.sources).set({ config: { ...fd.config, mockFailure: "throttled" } }).where(eq(schema.sources.id, fd.id));
    const { outcomes } = await cycle(db, NOW);
    expect(outcomes.get("freshdesk")!.ok).toBe(false);
    const after = await sourceByKey(db, "freshdesk");
    expect(after.throttleCount).toBe(1);
    expect(after.throttledUntil!.getTime()).toBeGreaterThan(NOW.getTime());
    expect(after.authStatus).not.toBe("failed");
  });
});

describe("daily report", () => {
  it("summarises the day, lists outstanding actions and is marked incomplete when a source failed", async () => {
    const r = await buildDailyReport(db, "2026-11-18", at(600));
    expect(r.complete).toBe(false);
    expect(r.sourceFailures.map((f) => f.name).join()).toMatch(/Trade website/);
    expect(r.totals.uniqueEnquiries).toBeGreaterThanOrEqual(5);
    expect(r.totals.sourceEvents).toBeGreaterThan(r.totals.uniqueEnquiries);
    expect(Object.values(r.byStatus).reduce((a, b) => a + b, 0)).toBe(r.totals.uniqueEnquiries);
    expect(r.byChannel.find((c) => /Trade website/.test(c.name))!.events).toBeNull(); // unknown, not zero
    expect(r.outstanding.every((o) => o.explanation && o.recommendation)).toBe(true);
    expect(r.pendingApprovals).toBeGreaterThan(0);
    const html = reportHtml(r);
    expect(html).toMatch(/Incomplete data/);
    expect(reportCsv(r).split("\n")[0]).toMatch(/^reference,status,contact/);
  });
  it("escapes customer text in the email body", async () => {
    const [e] = await enquiryFor(db, "amara.okafor");
    await db.update(schema.enquiries).set({ contactName: "<script>alert(1)</script>" }).where(eq(schema.enquiries.id, e.id));
    expect(reportHtml(await buildDailyReport(db, "2026-11-18", at(600)))).not.toContain("<script>alert(1)");
  });
  it("is stored once per day, records that no email left the application in mock mode, and is audited", async () => {
    const first = await runDailyReport(db, "2026-11-18", { now: at(600) });
    expect(first.delivery).toBe("mock");
    expect(first.deliveryDetail).toMatch(/No email left/);
    await runDailyReport(db, "2026-11-18", { now: at(700), send: false });
    expect(await db.select().from(schema.reports)).toHaveLength(1);
    expect((await db.select().from(schema.auditLog)).filter((a) => a.action === "report.generated")).toHaveLength(2);
  });
});

describe("background jobs", () => {
  it("de-duplicates by key, retries with backoff and finally parks a job that keeps failing", async () => {
    await db.delete(schema.jobs);
    await enqueue(db, "no_such_job", {}, { dedupeKey: "k1", maxAttempts: 2, runAt: NOW });
    await enqueue(db, "no_such_job", {}, { dedupeKey: "k1", maxAttempts: 2, runAt: NOW });
    expect(await db.select().from(schema.jobs)).toHaveLength(1);
    await runOne(db, NOW);
    let [j] = await db.select().from(schema.jobs);
    expect(j).toMatchObject({ status: "queued", attempts: 1 });
    expect(j.runAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect(await runOne(db, NOW)).toBeNull(); // not due yet
    await runOne(db, at(30));
    [j] = await db.select().from(schema.jobs);
    expect(j).toMatchObject({ status: "dead", attempts: 2 });
    expect(j.lastError).toBeTruthy();
  });
  it("retention removes old enquiries and strips personal data from old source payloads", async () => {
    const st = await getSettings(db);
    await saveSettings(db, { ...st, retention: { enquiryDays: 30, eventPayloadDays: 7, crmSnapshotDays: 1 } }, "test");
    const [old] = await enquiryFor(db, "amara.okafor");
    await db.update(schema.enquiries).set({ submittedAt: new Date(Date.now() - 40 * 86400_000) }).where(eq(schema.enquiries.id, old.id));
    const [keep] = await enquiryFor(db, "priya.raman");
    // Pin the kept enquiry to today: the sample data has fixed dates, which eventually pass the 30-day limit.
    await db.update(schema.enquiries).set({ submittedAt: new Date() }).where(eq(schema.enquiries.id, keep.id));
    await db.update(schema.sourceEvents).set({ occurredAt: new Date(Date.now() - 10 * 86400_000) }).where(eq(schema.sourceEvents.enquiryId, keep.id));
    await db.delete(schema.jobs);
    await enqueue(db, "retention", {}, { runAt: new Date(0) });
    await runOne(db, new Date());
    expect((await db.select().from(schema.jobs))[0].status).toBe("done");
    expect(await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, old.id))).toHaveLength(0);
    expect(await db.select().from(schema.sourceEvents).where(eq(schema.sourceEvents.enquiryId, old.id))).toHaveLength(0);
    const stripped = await db.select().from(schema.sourceEvents).where(eq(schema.sourceEvents.enquiryId, keep.id));
    expect(stripped.length).toBeGreaterThan(0);
    for (const ev of stripped) { expect(JSON.stringify(ev.data)).not.toContain("priya"); expect(ev.sourceRecordId).toBeTruthy(); }
  });
});
