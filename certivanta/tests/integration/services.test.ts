import { beforeAll, describe, expect, it } from "vitest";
import { markAttempt, renderCertificate, verifyCertificate } from "../../src/lib/academy";
import { redactor, validCitations, gather, frameworkIn, intentOf } from "../../src/lib/assistant";
import { activatePlan, handleStripe, stripe } from "../../src/lib/billing";
import { decrypt, encrypt, hashPassword, totp, totpStep, newTotpSecret, verifyPassword, verifyTotp } from "../../src/lib/crypto";
import { asService, asUser } from "../../src/lib/db";
import { emailHtml } from "../../src/lib/email";
import { saas, nextTarget, lastMonths } from "../../src/lib/metrics";
import { graphChecks } from "../../src/lib/integrations";
import { moduleByKey } from "../../src/lib/modules";
import { nextId } from "../../src/lib/ids";
import { rateLimit } from "../../src/lib/ratelimit";
import { checkRules, csvCell } from "../../src/lib/records";
import { resetDemo, seedReference } from "../../src/lib/seed";
import { storeFile } from "../../src/lib/storage";
import { aiRoi, automationSavings, ceFee, complianceCost } from "../../src/lib/tools";
import { checkHook, isPrivate } from "../../src/lib/webhooks";
import { dispatch, emit, runScheduled } from "../../src/lib/workflows";
import { vi } from "vitest";

let org = "", users: Record<string, string> = {};
beforeAll(async () => { await asService(seedReference); await resetDemo(); org = (await asService((q) => q("select id from organisations where slug = 'harbourline'")))[0]!.id; users = Object.fromEntries((await asService((q) => q("select email, id from users"))).map((u) => [u.email, u.id])); }, 60_000);

describe("academy", () => {
  it("marks fairly, limits attempts, issues and verifies a certificate", async () => {
    const u = users["employee@harbourline.example"]!, [e] = await asService((q) => q("select e.id, c.content from enrolments e join people p on p.id = e.person_id join courses c on c.slug = e.course_slug where p.user_id = $1 and e.course_slug = 'cybersecurity-awareness' and e.status <> 'completed'", [u]));
    const c = e!.content, right = c.assessment.map((q: any) => q.answer), wrong = right.map((a: number) => (a + 1) % 2 === a ? 2 : (a + 1) % 2), ctx = { userId: u, orgId: org };
    await expect(markAttempt(ctx, e!.id, right)).rejects.toThrow(/every lesson/);
    await asService(async (q) => { for (const l of c.lessons) await q("insert into lesson_progress (org_id, enrolment_id, lesson_slug) values ($1,$2,$3) on conflict do nothing", [org, e!.id, l.slug]); });
    await expect(markAttempt(ctx, e!.id, right.slice(1))).rejects.toThrow(/every question/);
    await expect(markAttempt({ userId: users["admin@harbourline.example"]!, orgId: org }, e!.id, right)).rejects.toThrow(/not assigned/);
    const f = await markAttempt(ctx, e!.id, wrong); expect(f.passed).toBe(false); expect(f.certificate).toBeNull(); expect(f.results.some((r) => r.correct === -1)).toBe(true);
    const p = await markAttempt(ctx, e!.id, right); expect(p).toMatchObject({ passed: true, score: 100 });
    await expect(markAttempt(ctx, e!.id, right)).rejects.toThrow(/already passed/);
    const v = await verifyCertificate(p.certificate!); expect(v).toMatchObject({ status: "valid", initials: "G. L.", demo: true }); expect(JSON.stringify(v)).not.toMatch(/Grace|Harbourline|100/);
    expect((await asService((q) => renderCertificate(q, p.certificate!)))!.subarray(0, 4).toString()).toBe("%PDF");
    expect(await verifyCertificate("CV-0000-0000-0000")).toBeNull(); expect(await verifyCertificate("' or 1=1")).toBeNull();
  });
});
describe("assistant", () => {
  const s = () => ({ userId: users["admin@harbourline.example"], org: { id: org, name: "Harbourline Logistics Ltd", role: "org_admin", aiEnabled: true } }) as any, ask = (t: string) => asUser({ userId: s().userId, orgId: org }, (q) => gather(q, s(), t));
  it("answers the five example questions from records, with sources", async () => {
    const a = await ask("What is preventing us from completing Cyber Essentials?"); expect(a.lines[0]).toMatch(/3 mandatory requirements not in place/); expect(a.facts.length).toBe(4);
    const b = await ask("Which policies are overdue for review?"); expect(b.lines[0]).toMatch(/2 policies are overdue/);
    const c = await ask("Create a 90-day implementation plan for ISO 27001."); expect(c.lines.join()).toMatch(/Days 1 to 30.*Days 31 to 60.*Days 61 to 90/s); expect(c.proposal).toMatch(/^plan:/);
    const d = await ask("Show our five highest risks."); expect(d.facts.length).toBe(5); expect(d.lines[1]).toMatch(/16 of 25/);
    const e = await ask("Which employees need refresher training?"); expect(e.lines[0]).toMatch(/refreshers? due within 30 days/);
  });
  it("says so when it does not know", async () => { const r = await ask("What is the capital of Mongolia zxqv?"); expect(r.found).toBe(false); expect(r.lines[0]).toMatch(/will not guess/); });
  it("reads frameworks and intents correctly", () => { expect(frameworkIn("cyber essentials plus")).toBe("cyber-essentials-plus"); expect(frameworkIn("ISO 27001 plan")).toBe("iso-27001"); expect(frameworkIn("iso 27701")).toBe("iso-27701"); expect(frameworkIn("ISO 9001")).toBe("iso-9001"); expect(intentOf("top 3 risks")).toBe("risks"); });
  it("redacts personal details before any outside call and restores names", () => { const r = redactor(["Priya Nair"]), o = r.out("Priya Nair, priya@x.co.uk, 07700 900123, QQ 12 34 56 C, AB123456C, 4111 1111 1111 1111"); expect(o).not.toMatch(/Priya|priya|07700|123456C|4111/); expect(r.back("Ask Person-1")).toBe("Ask Priya Nair"); });
  it("drops citations that point nowhere", () => { expect(validCitations("Yes [1]. Also [9].", 2)).toEqual({ text: "Yes [1]. Also.", ok: true }); expect(validCitations("Trust me [7]", 2).ok).toBe(false); });
});
describe("security helpers", () => {
  it("passwords, encryption and one-time codes", async () => {
    const h = await hashPassword("correct horse battery"); expect(await verifyPassword("correct horse battery", h)).toBe(true); expect(await verifyPassword("wrong", h)).toBe(false);
    const e = encrypt("secret"); expect(e).not.toContain("secret"); expect(decrypt(e)).toBe("secret"); expect(() => decrypt(e.slice(0, -4) + "AAAA")).toThrow();
    const k = newTotpSecret(), step = Math.floor(Date.now() / 30000); expect(verifyTotp(k, totp(k, step), 0)).toBeTruthy(); expect(verifyTotp(k, totp(k, step), step)).toBeFalsy(); void totpStep;
  });
  it("blocks internal webhook addresses", async () => { for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "172.20.0.1", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1"]) expect(isPrivate(ip), ip).toBe(true); expect(isPrivate("8.8.8.8")).toBe(false); for (const u of ["http://example.com", "https://127.0.0.1/x", "https://[::1]/", "https://a:b@example.com", "https://example.com:8443"]) await expect(checkHook(u), u).rejects.toThrow(); });
  it("limits repeated attempts", async () => { for (let i = 0; i < 3; i++) await rateLimit("t:x", 3, 60); await expect(rateLimit("t:x", 3, 60)).rejects.toThrow(/Too many/); });
  it("stops spreadsheet formulas in exports", () => { expect(csvCell("=cmd|' /C calc'!A0")).toMatch(/^'=/); expect(csvCell(-5)).toBe("-5"); });
  it("refuses disguised, infected and oversized uploads", async () => { const up = (d: BlobPart, n: string) => asUser({ userId: users["admin@harbourline.example"]!, orgId: org }, (q) => storeFile(q, org, users["admin@harbourline.example"]!, new File([d], n))); await expect(up("MZ\x90\x00", "a.pdf")).rejects.toThrow(); await expect(up("<script>alert(1)</script>", "a.html")).rejects.toThrow(); await expect(up("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*", "a.txt")).rejects.toThrow(); });
  it("escapes email content", () => expect(emailHtml("<b>", "<script>x</script>\n\nhttps://a.example/x?a=1&b=2")).not.toMatch(/<script>|<h1[^>]*><b>/));
});
describe("policy approval and rules", () => {
  it("the database refuses to publish a policy without an approver", async () => { await expect(asUser({ userId: users["compliance@harbourline.example"]!, orgId: org }, (q) => q("update policies set status = 'published', approved_by = null where status = 'draft' returning id"))).rejects.toThrow(); });
  it("closing a finding needs a root cause and a checked note", () => { const m = moduleByKey("org", "findings")!; expect(Object.keys(checkRules(m, { status: "closed", type: "major" }, null)).length).toBeGreaterThan(0); });
});
describe("workflows", () => {
  it("a major finding tells managers and creates an action, once", async () => {
    const id = await asService(async (q) => { const [p] = await q("select id from people where org_id = $1 limit 1", [org]); return (await q("insert into findings (org_id, ref, title, type, detail, owner_id) values ($1,$2,'Test major','major','x',$3) returning id", [org, await nextId(q, org, "F"), p!.id]))[0]!.id; });
    const count = () => asService((q) => q("select count(*) as n from actions where source_id = $1", [id])); await emit("findings", id); expect((await count())[0]!.n).toBe(1); await emit("findings", id); expect((await count())[0]!.n).toBe(1);
  });
  it("scheduled jobs run twice without repeating themselves", async () => { await runScheduled(); const n = () => asService((q) => q("select (select count(*) from notifications) + (select count(*) from actions) + (select count(*) from outbox) as n")); const a = (await n())[0]!.n; expect(a).toBeGreaterThan(3); await runScheduled(); expect((await n())[0]!.n).toBe(a); void dispatch; });
});
describe("billing", () => {
  it("refuses a live key", () => { process.env.STRIPE_SECRET_KEY = "sk_live_x"; expect(() => stripe()).toThrow(/disabled/); delete process.env.STRIPE_SECRET_KEY; });
  it("handles a repeated event once and cancels cleanly", async () => {
    await activatePlan(org, "professional", "simulated", "sim_1");
    const e = { id: "evt_1", type: "checkout.session.completed", data: { object: { metadata: { org, plan: "business" }, subscription: "sub_1" } } } as any; expect(await handleStripe(e)).toBe("handled"); expect(await handleStripe(e)).toBe("duplicate");
    const subs = () => asService((q) => q("select plan from subscriptions where org_id = $1 and status = 'active'", [org])); expect(await subs()).toEqual([{ plan: "business" }]);
    await handleStripe({ id: "evt_2", type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } } as any); expect(await subs()).toEqual([]); expect((await asService((q) => q("select plan from organisations where id = $1", [org])))[0]!.plan).toBe("starter");
  });
});
describe("Microsoft Graph adapter", () => {
  it("counts correctly and never turns a refusal into a pass", async () => {
    vi.stubGlobal("fetch", async (u: string) => u.includes("secureScores") ? Response.json({ value: [{ currentScore: 45, maxScore: 90 }] }) : u.includes("userRegistration") ? Response.json({ value: [{ isMfaRegistered: true, isAdmin: true }, { isMfaRegistered: false, isAdmin: false }] }) : new Response("", { status: 403 }));
    const r = Object.fromEntries((await graphChecks("t")).map((c) => [c.key, c])); vi.unstubAllGlobals();
    expect(r["secure-score"]!.value).toBe("50%"); expect(r["mfa-all"]).toMatchObject({ value: "1 of 2", status: "bad" }); expect(r["mfa-admins"]!.status).toBe("good"); expect(r.devices).toMatchObject({ value: "Not available", status: "unknown" });
  });
});
describe("calculators and metrics", () => {
  it("AI return on investment", () => expect(aiRoi({ people: 10, hoursSaved: 2, hourlyCost: 20, adoption: 50, licence: 20, setup: 1200, training: 100 })).toEqual({ hours: 440, benefit: 8800, cost: 4600, net: 4200, roi: 91, paybackMonths: 4.1 }));
  it("copes with no costs and no benefit", () => { expect(aiRoi({ people: 0, hoursSaved: 0, hourlyCost: 0, adoption: 0, licence: 0, setup: 0, training: 0 })).toMatchObject({ roi: null, paybackMonths: null }); expect(automationSavings({ runsPerWeek: 0, minutes: 0, hourlyCost: 0, automated: 0, errorRate: 0, errorCost: 0, build: 100, running: 10 })).toMatchObject({ yearly: -120, paybackMonths: null }); });
  it("automation savings", () => expect(automationSavings({ runsPerWeek: 50, minutes: 12, hourlyCost: 20, automated: 100, errorRate: 2, errorCost: 10, build: 1000, running: 20 })).toEqual({ hours: 520, time: 10400, errors: 520, yearly: 10680, firstYear: 9680, paybackMonths: 1.1 }));
  it("compliance cost keeps unknown certification fees visible", () => { expect(ceFee(9)).toBe(320); expect(ceFee(10)).toBe(440); const r = complianceCost({ frameworks: ["cyber-essentials", "iso-27001"], employees: 40, dayRate: 200, position: "starting" }, { "ce-readiness": 395, "iso-27001-gap": 1495 }); expect(r.unknownThirdParty).toEqual(["ISO 27001"]); expect(r.total).toEqual({ low: 13930, high: 25730 }); });
  it("recurring revenue and churn", () => { const s = [{ plan: "a", monthly: 99, status: "active", started_on: "2026-01-01", ended_on: null }, { plan: "b", monthly: 49, status: "cancelled", started_on: "2026-01-01", ended_on: "2026-03-10" }, { plan: "c", monthly: 49, status: "active", started_on: "2026-03-05", ended_on: null }, { plan: "d", monthly: 49, status: "trialing", started_on: "2026-03-05", ended_on: null }]; expect(saas(s, "2026-03")).toEqual({ mrr: 148, arr: 1776, customers: 2, trials: 1, arpa: 74, churn: 50, newMrr: 49 }); expect(nextTarget([500, 1000], 600)).toBe(1000); expect(nextTarget([500], 600)).toBeNull(); expect(lastMonths("2026-02-10", 3)).toEqual(["2025-12", "2026-01", "2026-02"]); });
});
