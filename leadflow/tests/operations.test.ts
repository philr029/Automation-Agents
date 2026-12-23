import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { basisOf, decideAction, proposeActions } from "@/automation/engine";
import { parseSettings } from "@/domain/settings";
import type { CrmOwner } from "@/domain/types";
import { recommendOwner } from "@/engine/allocation";
import { addBusinessMinutes, businessMinutesBetween, DEFAULT_CALENDAR, parseHolidays } from "@/engine/calendar";
import { buildJourney } from "@/engine/journey";
import { evaluateSla, pickPolicy } from "@/engine/sla";
import { runSla } from "@/engine/slaRun";
import { tick } from "@/jobs/runner";
import { can } from "@/lib/session";
import { getSettings, saveSettings } from "@/lib/store";
import { dayBounds, localDay, offsetMinutes, zonedToUtc } from "@/lib/time";
import { acknowledge, clearCondition, notify } from "@/modules/notifications";
import { at, cycle, freshDb } from "./helpers";

const utc = (s: string) => new Date(`${s}Z`);
const cal = { ...DEFAULT_CALENDAR, holidays: ["2026-12-25", "2026-12-28"] };

describe("Europe/London time", () => {
  it("applies British Summer Time from the time-zone database", () => {
    expect(offsetMinutes(utc("2026-01-15T12:00:00"))).toBe(0);
    expect(offsetMinutes(utc("2026-07-15T12:00:00"))).toBe(60);
    expect(zonedToUtc("2026-07-15", 9, 0).toISOString()).toBe("2026-07-15T08:00:00.000Z");
    expect(zonedToUtc("2026-01-15", 9, 0).toISOString()).toBe("2026-01-15T09:00:00.000Z");
    expect(localDay(utc("2026-07-15T23:30:00"))).toBe("2026-07-16"); // 00:30 BST the next day
  });
  it("makes the clock-change days 23 and 25 hours long", () => {
    const hours = (d: string) => { const b = dayBounds(d); return (b.to.getTime() - b.from.getTime()) / 3600_000; };
    expect(hours("2026-03-29")).toBe(23); // clocks go forward
    expect(hours("2026-10-25")).toBe(25); // clocks go back
    expect(hours("2026-11-18")).toBe(24);
  });
});

describe("business calendar", () => {
  it("carries time over evenings, weekends and holidays", () => {
    // Friday 16:30 UK + 120 working minutes = Monday 10:00 (60 on Friday, 60 on Monday)
    expect(addBusinessMinutes(utc("2026-11-20T16:30:00"), 120, cal).toISOString()).toBe("2026-11-23T10:00:00.000Z");
    // Christmas Eve 17:00 + 60: 30 that day, then 25th (holiday), 26th–27th (weekend), 28th (holiday) skipped
    expect(addBusinessMinutes(utc("2026-12-24T17:00:00"), 60, cal).toISOString()).toBe("2026-12-29T09:30:00.000Z");
    // Submitted on a Saturday: the clock starts Monday 09:00
    expect(addBusinessMinutes(utc("2026-11-21T11:00:00"), 30, cal).toISOString()).toBe("2026-11-23T09:30:00.000Z");
  });
  it("uses local working hours in summer", () => {
    // 09:00 BST is 08:00 UTC
    expect(addBusinessMinutes(utc("2026-07-14T20:00:00"), 60, cal).toISOString()).toBe("2026-07-15T09:00:00.000Z");
  });
  it("measures working minutes between two instants", () => {
    expect(businessMinutesBetween(utc("2026-11-20T16:30:00"), utc("2026-11-23T10:00:00"), cal)).toBe(120);
    expect(businessMinutesBetween(utc("2026-11-21T08:00:00"), utc("2026-11-22T20:00:00"), cal)).toBe(0);
    expect(businessMinutesBetween(utc("2026-11-23T10:00:00"), utc("2026-11-23T09:00:00"), cal)).toBe(0);
  });
  it("reads pasted holiday dates and rejects nonsense", () => {
    expect(parseHolidays("2027-01-01 New Year\n26/03/2027\nnot a date\n2027-02-30")).toEqual({ dates: ["2027-01-01", "2027-03-26"], rejected: ["not a date", "2027-02-30"] });
    const json = JSON.stringify({ "england-and-wales": { events: [{ date: "2027-05-03" }] }, scotland: { events: [{ date: "2027-01-04" }] } });
    expect(parseHolidays(json).dates).toEqual(["2027-05-03"]);
    expect(parseHolidays(json, "scotland").dates).toEqual(["2027-01-04"]);
  });
});

describe("SLA evaluation", () => {
  const st = parseSettings({ sla: { policies: [{ id: "commercial", name: "Commercial", department: "Commercial", leadMinutes: 30, taskMinutes: 60 }] } });
  const base = { settings: st, existingCustomer: false, tasks: [], crmAvailable: true };
  const enq = (o: Record<string, unknown> = {}) => ({ submittedAt: utc("2026-11-18T10:00:00"), category: "new_sales_enquiry", status: "awaiting_processing", department: null, originalSource: "leadpages", ...o });
  it("picks the most specific policy and falls back to the default", () => {
    expect(pickPolicy(st.sla.policies, { department: "Commercial" }).id).toBe("commercial");
    expect(pickPolicy(st.sla.policies, { department: "Residential" }).id).toBe("default");
  });
  it("moves from on track to at risk to breached as working time passes", () => {
    const s = (now: string) => evaluateSla({ ...base, now: utc(now), enquiry: enq() }).state;
    expect(s("2026-11-18T10:30:00")).toBe("on_track");
    expect(s("2026-11-18T11:31:00")).toBe("at_risk"); // 91 of 120 working minutes
    expect(s("2026-11-18T12:01:00")).toBe("breached");
  });
  it("does not run the clock overnight", () => {
    const r = evaluateSla({ ...base, now: utc("2026-11-19T08:00:00"), enquiry: enq({ submittedAt: utc("2026-11-18T17:00:00") }) });
    expect(r.state).toBe("on_track");
    expect(r.milestones[0].elapsedMinutes).toBe(30);
  });
  it("reports met, met late, and both milestones", () => {
    const r = evaluateSla({ ...base, now: utc("2026-11-19T10:00:00"), enquiry: enq(), lead: { createdOn: "2026-11-18T10:20:00Z" }, tasks: [{ createdOn: "2026-11-18T16:00:00Z", state: "open" }] });
    expect(r.milestones.map((m) => m.state)).toEqual(["met", "met_late"]);
    expect(r.state).toBe("met_late");
    expect(r.dueAt).toBeUndefined();
  });
  it("never reports an unreadable Dynamics as met or breached", () => {
    expect(evaluateSla({ ...base, crmAvailable: false, now: utc("2026-11-20T10:00:00"), enquiry: enq() }).state).toBe("unknown");
  });
  it("does not apply to support requests or switched-off monitoring", () => {
    expect(evaluateSla({ ...base, now: utc("2026-11-20T10:00:00"), enquiry: enq({ category: "support_request" }) }).state).toBe("not_applicable");
    expect(evaluateSla({ ...base, settings: parseSettings({ sla: { enabled: false } }), now: utc("2026-11-20T10:00:00"), enquiry: enq() }).state).toBe("not_applicable");
  });
  it("expects a task but not a new lead for an existing customer", () => {
    const r = evaluateSla({ ...base, existingCustomer: true, now: utc("2026-11-18T10:10:00"), enquiry: enq() });
    expect(r.milestones.map((m) => m.key)).toEqual(["task"]);
  });
});

describe("owner recommendation", () => {
  const owners = new Map<string, CrmOwner>([["a", { id: "a", name: "Asha", type: "systemuser" }], ["b", { id: "b", name: "Ben", type: "systemuser" }], ["c", { id: "c", name: "Cal", type: "systemuser", disabled: true }], ["i", { id: "i", name: "Integration", type: "systemuser" }]]);
  const st = parseSettings({ crm: { unassignedOwnerIds: ["i"] }, allocation: { rules: [
    { id: "vinyl", name: "Vinyl specialists", keywords: ["vinyl"], ownerIds: ["c", "b"], strategy: "round_robin" },
    { id: "all", name: "Everyone", ownerIds: ["a", "b", "c", "i"], strategy: "least_open_leads" },
  ] } });
  it("never suggests a disabled or placeholder owner and explains itself", () => {
    const r = recommendOwner({ ref: 7, description: "Quote for vinyl flooring" }, st, owners, new Map());
    expect(r.ownerId).toBe("b");
    expect(r.skipped.join(" ")).toContain("Cal (account disabled)");
    expect(r.reasons.join(" ")).toContain("mentions “vinyl”");
  });
  it("balances by open leads and is deterministic", () => {
    const open = new Map([["a", 5], ["b", 2]]);
    expect(recommendOwner({ ref: 1, description: "carpet" }, st, owners, open).ownerId).toBe("b");
    expect(recommendOwner({ ref: 1, description: "carpet" }, st, owners, open)).toEqual(recommendOwner({ ref: 1, description: "carpet" }, st, owners, open));
  });
  it("says so when nobody can be recommended", () => {
    const r = recommendOwner({ ref: 1 }, parseSettings({}), owners, new Map());
    expect(r.ownerId).toBeUndefined();
    expect(r.reasons[0]).toContain("A person needs to choose");
  });
});

describe("journey", () => {
  it("separates observed, inferred and overdue steps in time order", () => {
    const sla = evaluateSla({ settings: parseSettings({}), existingCustomer: false, tasks: [], crmAvailable: true, now: utc("2026-11-19T10:00:00"), enquiry: { submittedAt: utc("2026-11-18T10:00:00"), category: "new_sales_enquiry", status: "missing_dynamics_record" } });
    const j = buildJourney({ enquiry: { submittedAt: utc("2026-11-18T10:00:00"), ingestedAt: utc("2026-11-18T10:05:00"), inferred: [] }, events: [{ id: "1", occurredAt: utc("2026-11-18T10:00:00"), role: "primary", ingestionChannel: "flamingo", sourceName: "Website" }, { id: "2", occurredAt: utc("2026-11-18T10:01:00"), role: "duplicate_notification", ingestionChannel: "graph_mail", sourceName: "Mailbox" }], tasks: [], actions: [], sla });
    expect(j.map((s) => `${s.key}:${s.kind}`)).toEqual(["submitted:observed", "event:2:observed", "ingested:observed", "lead:missing", "task:missing"]);
    const withLead = buildJourney({ enquiry: { submittedAt: utc("2026-11-18T10:00:00"), ingestedAt: utc("2026-11-18T10:05:00"), inferred: ["submittedAt"] }, events: [], lead: { id: "L", createdOn: "2026-11-18T10:30:00Z", state: "open" }, ownerName: "Asha", tasks: [], actions: [] });
    expect(withLead[0].kind).toBe("inferred");
    const i = withLead.findIndex((s) => s.key === "lead");
    expect(withLead[i + 1]).toMatchObject({ key: "owner", kind: "inferred" });
    expect(withLead[i + 1].at).toBeUndefined();
  });
});

describe("with the mock deployment", () => {
  let db: Db;
  beforeEach(async () => { db = await freshDb(); });

  it("evaluates SLA for every enquiry, alerts once per breach, and does not repeat", async () => {
    await cycle(db, at(2));
    const later = at(3 * 24 * 60);
    const first = await runSla(db, { now: later });
    expect(first.evaluated).toBeGreaterThan(0);
    const rows = await db.select().from(schema.enquiries);
    expect(rows.every((r) => r.sla)).toBe(true);
    const breached = rows.filter((r) => r.sla!.state === "breached");
    expect(breached.length).toBeGreaterThan(0);
    const alerts = await db.select().from(schema.notifications).where(eq(schema.notifications.kind, "sla_breached"));
    expect(alerts.length).toBe(breached.length);
    expect(alerts.every((a) => !/@/.test(a.title + a.body))).toBe(true); // no customer email addresses in alerts
    const again = await runSla(db, { now: new Date(later.getTime() + 3600_000) });
    expect(again.alerts).toBe(0);
    expect((await db.select().from(schema.notifications).where(eq(schema.notifications.kind, "sla_breached"))).length).toBe(alerts.length);
    // A support request is outside SLA altogether.
    expect(rows.filter((r) => r.category === "support_request").every((r) => r.sla!.state === "not_applicable")).toBe(true);
  });

  it("marks enquiries from an unreadable Dynamics as unknown rather than breached", async () => {
    await cycle(db, at(2));
    const [crm] = await db.select().from(schema.sources).where(eq(schema.sources.kind, "dataverse"));
    await db.update(schema.sources).set({ status: "failed", lastSuccessAt: null, lastError: "token expired" }).where(eq(schema.sources.id, crm.id));
    await db.update(schema.enquiries).set({ sla: null });
    await runSla(db, { now: at(3 * 24 * 60) });
    const rows = await db.select().from(schema.enquiries);
    expect(rows.some((r) => r.sla!.state === "unknown")).toBe(true);
    expect(rows.some((r) => r.sla!.state === "breached")).toBe(false);
  });

  it("groups repeats, holds back during cooldown, and alerts again after it", async () => {
    const n = { kind: "source_failed" as const, severity: "critical" as const, title: "Freshdesk is failing", dedupeKey: "source:x" };
    expect(await notify(db, n, at(0))).toBe("created");
    expect(await notify(db, n, at(5))).toBe("grouped");
    let [row] = await db.select().from(schema.notifications);
    expect(row.count).toBe(2);
    expect(await acknowledge(db, row.id, "reviewer@test", at(6))).toBeTruthy();
    expect(await notify(db, n, at(30))).toBe("suppressed");
    [row] = await db.select().from(schema.notifications);
    expect(row.suppressed).toBe(1);
    expect(await notify(db, n, at(6 + 241))).toBe("created");
    // A condition that cleared by itself alerts again straight away if it returns.
    await clearCondition(db, "source:x", at(300));
    expect(await notify(db, n, at(301))).toBe("created");
    expect((await db.select().from(schema.notifications)).length).toBe(3);
  });

  it("refuses to approve a proposal when the enquiry has changed since it was made", async () => {
    await cycle(db, at(2));
    const [a] = await db.select().from(schema.actions).where(and(eq(schema.actions.status, "pending"), eq(schema.actions.type, "create_lead")));
    expect(a.basis).toBeTruthy();
    await db.update(schema.enquiries).set({ email: "changed@example.org" }).where(eq(schema.enquiries.id, a.enquiryId!));
    const res = await decideAction(db, a.id, "approved", "reviewer@test");
    expect(res?.stale).toContain("has changed since this was proposed");
    const [still] = await db.select().from(schema.actions).where(eq(schema.actions.id, a.id));
    expect(still.status).toBe("pending");
    const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, a.enquiryId!));
    expect(still.basis).toBe(basisOf(e));
    // After the second look the same approval goes through.
    expect((await decideAction(db, a.id, "approved", "reviewer@test"))?.row?.status).toBe("approved");
  });

  it("never lets a rule approve its own Dynamics write", async () => {
    await cycle(db, at(2));
    await db.delete(schema.actions);
    await db.update(schema.automationRules).set({ requiresApproval: false, dryRun: false });
    const open = await db.select({ id: schema.enquiries.id }).from(schema.enquiries);
    await proposeActions(db, open.map((o) => o.id), at(3));
    const writes = await db.select().from(schema.actions).where(eq(schema.actions.type, "create_lead"));
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((w) => w.status === "pending")).toBe(true);
  });

  it("puts an explained owner recommendation on assign-owner proposals", async () => {
    await cycle(db, at(2));
    const [a] = await db.select().from(schema.actions).where(eq(schema.actions.type, "assign_owner"));
    expect(a).toBeTruthy();
    expect(String(a.payload.reasoning).length).toBeGreaterThan(10);
  });

  it("expires undecided approvals, raises alerts for failing sources, and schedules on UK time", async () => {
    await cycle(db, at(2));
    const pending = (await db.select().from(schema.actions).where(eq(schema.actions.status, "pending"))).length;
    expect(pending).toBeGreaterThan(0);
    await tick(db, at(15 * 24 * 60));
    expect((await db.select().from(schema.actions).where(eq(schema.actions.status, "pending"))).length).toBe(0);
    expect((await db.select().from(schema.actions).where(eq(schema.actions.status, "expired"))).length).toBe(pending);
    const kinds = (await db.select().from(schema.notifications)).map((n) => n.kind);
    expect(kinds).toContain("approval_expired");
    expect(kinds).toContain("source_failed"); // the mock trade website has expired credentials
    await tick(db, at(15 * 24 * 60 + 1));
    expect((await db.select().from(schema.notifications).where(eq(schema.notifications.kind, "source_failed"))).every((n) => n.count >= 2)).toBe(true);

    // 05:30 UTC on 15 July is 06:30 in the UK: before the 07:00 report hour. 06:30 UTC is 07:30: after it.
    const fresh = await freshDb(), reports = async () => (await fresh.select().from(schema.jobs).where(eq(schema.jobs.type, "daily_report"))).map((j) => j.payload.date);
    await tick(fresh, utc("2026-07-15T05:30:00"));
    expect(await reports()).toEqual([]);
    await tick(fresh, utc("2026-07-15T06:30:00"));
    expect(await reports()).toEqual(["2026-07-14"]);
  });

  it("tracks recovered enquiries", async () => {
    await cycle(db, at(2));
    const missing = (await db.select().from(schema.enquiries)).filter((e) => e.status === "missing_dynamics_record");
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((m) => m.everMissingAt)).toBe(true);
  });

  it("carries an old report hour over to the UK-time setting", async () => {
    expect(parseSettings({ reports: { sendHourUtc: 9 } }).reports.sendHourLocal).toBe(9);
    const st = await getSettings(db);
    expect((await saveSettings(db, st, "test")).sla.policies.filter((p) => p.id === "default").length).toBe(1);
  });
});

describe("roles", () => {
  const u = (role: string) => ({ id: "x", name: "", email: "", roles: [role] }) as never;
  it("separates automation, audit, export and administration", () => {
    expect(can(u("automation_admin"), "automation")).toBe(true);
    expect(can(u("automation_admin"), "admin")).toBe(false);
    expect(can(u("auditor"), "audit")).toBe(true);
    expect(can(u("auditor"), "review")).toBe(false);
    expect(can(u("reviewer"), "export")).toBe(false);
    expect(can(u("manager"), "export")).toBe(true);
    expect(can(u("viewer"), "review")).toBe(false);
    expect(["viewer", "auditor", "reviewer", "manager", "automation_admin", "admin"].every((r) => can(u(r), "view"))).toBe(true);
  });
});
