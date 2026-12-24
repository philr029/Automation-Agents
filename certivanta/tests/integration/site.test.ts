import { beforeAll, describe, expect, it } from "vitest";
import { bankHolidays, bookingSlots, ukInstant } from "../../src/lib/booking";
import { frameworks } from "../../src/lib/content";
import { asService } from "../../src/lib/db";
import { resetDemo, seedReference } from "../../src/lib/seed";
import { shortQuestions } from "../../src/lib/short-check";
import { runScheduled } from "../../src/lib/workflows";
beforeAll(async () => { await asService(seedReference); await resetDemo(); });
describe("booking times", () => {
  it("keeps UK clock time across both clock changes", () => { expect(ukInstant("2027-01-11", 9).toISOString()).toBe("2027-01-11T09:00:00.000Z"); expect(ukInstant("2027-06-14", 9).toISOString()).toBe("2027-06-14T08:00:00.000Z"); expect(ukInstant("2027-03-29", 9).toISOString()).toBe("2027-03-29T08:00:00.000Z"); expect(ukInstant("2027-11-01", 9).toISOString()).toBe("2027-11-01T09:00:00.000Z"); });
  it("gives notice and skips weekends, bank holidays and taken times", async () => {
    const now = new Date("2026-12-24T12:00:00Z"), a = await bookingSlots(now); expect(a.slots.length).toBeGreaterThan(20);
    for (const s of a.slots) { expect(Date.parse(s) - now.getTime()).toBeGreaterThan(24 * 36e5); expect([0, 6]).not.toContain(new Date(s).getUTCDay()); expect(bankHolidays).not.toContain(s.slice(0, 10)); }
    const at = (await bookingSlots()).slots[0]!; await asService((q) => q("insert into bookings (ref, name, email, service, starts_at, minutes) values ('B-T1','T','t@t.example','Test',$1,30)", [at])); expect((await bookingSlots()).slots).not.toContain(at);
  });
});
describe("short public checks", () => { it("stay short, start with mandatory questions and never depend on a hidden one", () => { for (const f of frameworks()) { const s = shortQuestions(f.questions); expect(s.length).toBeGreaterThanOrEqual(Math.min(8, f.questions.length)); expect(s.length).toBeLessThanOrEqual(16); expect(s.every((q) => !q.condition)).toBe(true); if (f.questions.some((q) => q.mandatory)) expect(s.some((q) => q.mandatory), f.code).toBe(true); } }); });
describe("deletion", () => {
  it("erases an organisation 30 days after the request, with its accounts, and leaves others alone", async () => {
    const id = await asService(async (q) => { const o = (await q("insert into organisations (name, slug, deletion_requested_at) values ('Closing Ltd','closing', now() - interval '31 days') returning id"))[0]!.id; await q("insert into organisations (name, slug, deletion_requested_at) values ('Waiting Ltd','waiting', now() - interval '29 days')"); const u = (await q("insert into users (email, name) values ('only@closing.example','Only') returning id"))[0]!.id; await q("insert into memberships (org_id, user_id, role) values ($1,$2,'org_admin')", [o, u]); await q("insert into risks (org_id, ref, title) values ($1,'R-001','To erase')", [o]); return o as string; });
    expect((await runScheduled()).organisationsErased).toBe(1);
    const left = await asService(async (q) => ({ o: (await q("select slug from organisations where slug in ('closing','waiting','harbourline') order by 1")).map((x) => x.slug), r: (await q("select 1 from risks where org_id = $1", [id])).length, u: (await q("select 1 from users where email = 'only@closing.example'")).length })); expect(left).toEqual({ o: ["harbourline", "waiting"], r: 0, u: 0 });
  });
});
