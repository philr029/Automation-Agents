import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { at, cycle, enquiryFor, eventsOf, freshDb, sourceByKey } from "./helpers";

let db: Db;
let first: Awaited<ReturnType<typeof cycle>>;
beforeAll(async () => { db = await freshDb(); first = await cycle(db, at(2)); });
const one = async (email: string) => { const r = await enquiryFor(db, email); expect(r).toHaveLength(1); return r[0]; };

describe("synthetic reconciliation scenarios", () => {
  it("Leadpages submission missing from Dynamics: one enquiry, two events, reported missing", async () => {
    const e = await one("amara.okafor");
    expect(e.status).toBe("missing_dynamics_record");
    expect(e.originalSource).toBe("leadpages"); // not "email", although an email notification also arrived
    expect(e.campaign?.utm_campaign).toBe("commercial-flooring-q4");
    const evs = await eventsOf(db, e.id);
    expect(evs.map((x) => x.ingestionChannel).sort()).toEqual(["graph_mail", "leadpages_webhook"]);
    expect(evs.find((x) => x.ingestionChannel === "graph_mail")!.role).toBe("duplicate_notification");
    expect(e.recommendation?.action).toBe("create_lead");
  });

  it("Flamingo submission with no email notification is flagged and reported missing", async () => {
    const e = await one("tomasz.zielinski");
    expect(e.status).toBe("missing_dynamics_record");
    expect(e.flags).toEqual(expect.arrayContaining(["no_email_notification", "mail_failed"]));
  });

  it("Freshdesk sales enquiry without a CRM record is missing; non-sales tickets are not leads", async () => {
    expect((await one("priya.raman")).status).toBe("missing_dynamics_record");
    expect((await one("ruth.bennett")).status).toBe("not_a_sales_lead");
    expect((await one("marcus.bell")).category).toBe("complaint");
    expect((await one("growth.hackers")).category).toBe("spam");
    expect((await one("sofia.petrov")).status).toBe("requires_manual_review");
  });

  it("one WordPress submission seen in four systems is a single reconciled enquiry", async () => {
    const e = await one("grace.whitfield");
    const evs = await eventsOf(db, e.id);
    expect(evs).toHaveLength(4);
    expect(new Set(evs.map((x) => x.ingestionChannel))).toEqual(new Set(["flamingo", "cf7_webhook", "graph_mail", "freshdesk_api"]));
    expect(evs.filter((x) => x.role === "primary")).toHaveLength(1);
    expect(e.originalSource).toBe("wordpress_form");
    expect(e.dynamicsLeadId).toBeTruthy();
    expect(e.status).toBe("successfully_reconciled");
  });

  it("lead without a Dynamics task", async () => {
    const e = await one("daniel.mbeki");
    expect(e.status).toBe("missing_dynamics_task");
    expect(e.recommendation?.action).toBe("create_task");
  });

  it("two legitimate enquiries from one customer stay separate; the lead only accounts for the first", async () => {
    const [a, b] = await enquiryFor(db, "helen.carter");
    expect(a.id).not.toBe(b.id);
    expect(a.status).toBe("successfully_reconciled");
    expect(b.status).toBe("missing_dynamics_record");
    expect(b.dynamicsLeadId).toBeNull();
    expect(b.explanation).toMatch(/earlier enquiry ENQ-/);
  });

  it("incorrectly assigned and unassigned leads", async () => {
    const omar = await one("omar.haddad");
    expect(omar.department).toBe("Commercial");
    expect(omar.status).toBe("incorrect_assignment");
    expect((await one("ines.duarte")).status).toBe("unassigned_lead");
  });

  it("overdue follow-up, field mapping errors, existing customers and incomplete submissions", async () => {
    expect((await one("ben.ashworth")).status).toBe("overdue_follow_up");
    const nadia = await one("nadia.rahman");
    expect(nadia.status).toBe("incorrect_field_mapping");
    expect(JSON.stringify(nadia.evidence)).toMatch(/rahmann@/);
    const lewis = await one("lewis.grant");
    expect(lewis.category).toBe("existing_customer_enquiry");
    expect(lewis.status).toBe("missing_dynamics_task"); // known contact, nothing followed up
    expect(lewis.recommendation?.params).toMatchObject({ regardingType: "contact" });
    const all = await db.select().from(schema.enquiries);
    expect(all.find((e) => e.contactName === "J")!.status).toBe("incomplete_information");
  });

  it("duplicate webhook delivery is stored once", async () => {
    expect(first.outcomes.get("partner-referrals")).toMatchObject({ ok: true, retrieved: 2, created: 1, duplicates: 1 });
    expect(await enquiryFor(db, "callum.fraser")).toHaveLength(1);
  });

  it("delayed CRM processing: awaiting first, reconciled once Dynamics catches up", async () => {
    expect((await one("yuki.tanaka")).status).toBe("awaiting_processing");
    await cycle(db, at(60));
    expect((await one("yuki.tanaka")).status).toBe("successfully_reconciled");
  });

  it("expired credentials mark the source failed and never count as zero missing leads", async () => {
    const trade = await sourceByKey(db, "wp-trade");
    expect(trade.status).toBe("failed");
    expect(trade.authStatus).toBe("failed");
    expect(trade.lastSuccessAt).toBeNull();
    expect(trade.lastError).toMatch(/expired/);
  });

  it("re-running a cycle is idempotent: no new events, enquiries or proposals", async () => {
    const count = async () => [(await db.select().from(schema.sourceEvents)).length, (await db.select().from(schema.enquiries)).length, (await db.select().from(schema.actions)).length];
    const before = await count();
    await cycle(db, at(61));
    expect(await count()).toEqual(before);
  });

  it("routine enquiries reconcile with no false positives", async () => {
    const all = await db.select().from(schema.enquiries);
    const routine = all.filter((e) => /^Enquiry \d+:/.test(e.description ?? ""));
    expect(routine).toHaveLength(12);
    expect(routine.filter((e) => e.status !== "successfully_reconciled").map((e) => `${e.contactName}:${e.status}`)).toEqual([]);
  });

  it("rules produced pending recommendations, not writes", async () => {
    const acts = await db.select().from(schema.actions);
    expect(acts.some((a) => a.type === "create_lead" && a.status === "pending")).toBe(true);
    expect(acts.some((a) => a.type === "escalate" && a.status === "dry_run")).toBe(true);
    expect(acts.filter((a) => a.status === "executed")).toHaveLength(0);
    const crm = await db.select().from(schema.crmRecords).where(eq(schema.crmRecords.entity, "lead"));
    expect(crm.every((l) => !(l.data as { subject?: string }).subject?.includes("ENQ-"))).toBe(true);
  });
});
