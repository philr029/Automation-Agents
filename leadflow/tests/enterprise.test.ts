import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { ruleConflicts, replayRule } from "@/automation/analysis";
import { pickTaskTemplate, proposeActions } from "@/automation/engine";
import { rowsToEvents } from "@/connectors/simple";
import { XlsxError, parseXlsx } from "@/connectors/xlsx";
import { DEFAULT_SLA_POLICY, parseSettings } from "@/domain/settings";
import type { CrmOwner, SessionUser } from "@/domain/types";
import { recommendOwner } from "@/engine/allocation";
import { buildEnrichment, classifyDomain, enrichEnquiry } from "@/engine/enrichment";
import { runSla } from "@/engine/slaRun";
import { circuitPauseMinutes, syncSource } from "@/engine/sync";
import { compilePattern, evaluateValidationRules, ruleProblem, type ValidationRule } from "@/engine/validationRules";
import { reconcileAndPropose, tick } from "@/jobs/runner";
import { eraseEnquiry } from "@/lib/erase";
import { dashboard, enquiryDetail, listEnquiries } from "@/lib/queries";
import { assertPublicHttpsUrl, isPrivateAddress, safeFetch } from "@/lib/safeFetch";
import { OutOfScopeError, assertEnquiryInScope, departmentScope, departmentsFromClaims } from "@/lib/scope";
import { createSessionToken, openSession, readSessionToken, revokeSession, sessionIsLive } from "@/lib/session";
import { audit, getSettings, pruneAudit, saveSettings, verifyAuditChain } from "@/lib/store";
import type { Provider, StepRequest, StepResult } from "@/modules/agents/providers";
import { ask, plan, proposeFollowUp } from "@/modules/assistant";
import { saveIntegration } from "@/modules/integrations/admin";
import { notify, teamsPayload } from "@/modules/notifications";
import { execCsvRows, executiveReport } from "@/reports/executive";
import { at, cycle, freshDb, sourceByKey } from "./helpers";

const admin: SessionUser = { id: "u-admin", name: "Ada Admin", email: "ada@example.org", roles: ["admin"] };
const reviewer = (departments?: string[]): SessionUser => ({ id: "u-rev", name: "Rae Reviewer", email: "rae@example.org", roles: ["reviewer"], departments });
const patch = async (db: Db, f: (st: Awaited<ReturnType<typeof getSettings>>) => unknown) => saveSettings(db, f(await getSettings(db)), "test");

/* ───────────── pure engines ───────────── */

describe("allocation: absence and capacity", () => {
  const owners = new Map<string, CrmOwner>([["a", { id: "a", name: "Asha", type: "systemuser", disabled: false }], ["b", { id: "b", name: "Ben", type: "systemuser", disabled: false }]] as [string, CrmOwner][]);
  const e = { department: "Commercial", originalSource: "leadpages", description: "quote please", productService: null, dynamicsLeadId: null } as never;
  const st = (extra: Record<string, unknown>) => parseSettings({ allocation: { rules: [{ id: "r", name: "Commercial", enabled: true, department: "Commercial", keywords: [], ownerIds: ["a", "b"], strategy: "least_open_leads", maxOpenLeads: 0, ...((extra.rule as object) ?? {}) }], unavailable: extra.unavailable ?? [] } });
  it("does not suggest someone who is away, and suggests them again after the date", () => {
    const s = st({ unavailable: [{ ownerId: "a", until: "2026-11-20" }] }), open = new Map([["a", 0], ["b", 5]]);
    const away = recommendOwner(e, s, owners, open, "2026-11-18");
    expect(away.ownerId).toBe("b");
    expect(away.skipped.join(" ")).toMatch(/Asha/);
    expect(recommendOwner(e, s, owners, open, "2026-11-21").ownerId).toBe("a");
  });
  it("does not suggest an owner who is at the rule's limit of open leads", () => {
    const s = st({ rule: { maxOpenLeads: 3 } });
    expect(recommendOwner(e, s, owners, new Map([["a", 3], ["b", 9]]), "2026-11-18").ownerId).toBeUndefined();
    expect(recommendOwner(e, s, owners, new Map([["a", 3], ["b", 2]]), "2026-11-18").ownerId).toBe("b");
  });
});

describe("configurable validation rules", () => {
  const rule = (r: Partial<ValidationRule>): ValidationRule => ({ id: "r1", name: "Rule", enabled: true, field: "email", check: "required", value: "", severity: "warning", message: "Problem", action: "Fix it", ...r });
  const now = new Date("2026-11-18T10:00:00Z");
  it("refuses patterns that could stall the server", () => {
    expect(compilePattern("(a+)+$").error).toMatch(/Nested/);
    expect(compilePattern("(.)\\1").error).toBeTruthy();
    expect(compilePattern("x".repeat(201)).error).toMatch(/200/);
    expect(compilePattern("[").error).toMatch(/valid/);
    expect(ruleProblem({ check: "matches", value: "^\\d+$", field: "phone" })).toBeNull();
    expect(ruleProblem({ check: "min_length", value: "abc", field: "description" })).toMatch(/whole number/);
    expect(ruleProblem({ check: "domain_blocked", value: "example.com", field: "phone" })).toMatch(/email or website/);
  });
  it("reports a failing rule with id, severity, evidence and recommended action, without repeating customer text", () => {
    const [f] = evaluateValidationRules([rule({ id: "no-test", check: "domain_blocked", value: "mailinator.com, test.com", severity: "error" })], { email: "secret.person@mailinator.com" }, now);
    expect(f).toMatchObject({ ok: false, ruleId: "no-test", severity: "error", action: "Fix it", detectedAt: now.toISOString() });
    expect(f.evidence).toBeTruthy();
    expect(JSON.stringify(f)).not.toContain("secret.person");
  });
  it("keeps the first detection time and marks a finding resolved once the rule passes", () => {
    const r = [rule({ field: "company" })], first = evaluateValidationRules(r, { company: "" }, now);
    const later = new Date(now.getTime() + 3600_000), still = evaluateValidationRules(r, { company: "" }, later, first);
    expect(still[0].detectedAt).toBe(now.toISOString());
    const fixed = evaluateValidationRules(r, { company: "Acme Ltd" }, later, still);
    expect(fixed[0]).toMatchObject({ ok: true, ruleId: "r1", resolvedAt: later.toISOString() });
  });
  it("applies department and source conditions, skips disabled rules and leaves empty values to “required”", () => {
    const rules = [rule({ id: "d", department: "Commercial" }), rule({ id: "off", enabled: false }), rule({ id: "len", field: "description", check: "min_length", value: "10" })];
    expect(evaluateValidationRules(rules, { email: "", department: "Domestic", description: "" }, now)).toEqual([]);
    expect(evaluateValidationRules(rules, { email: "", department: "Commercial", description: "short" }, now).map((f) => f.ruleId)).toEqual(["d", "len"]);
  });
});

describe("task templates", () => {
  const t = (x: Record<string, unknown>) => ({ id: "t", name: "T", enabled: true, subject: "S", description: "", dueWorkingMinutes: 60, priority: 1, ...x }) as never;
  it("prefers the most specific enabled template and honours an explicit id", () => {
    const all = [t({ id: "any" }), t({ id: "dept", department: "Commercial" }), t({ id: "both", department: "Commercial", category: "new_sales_enquiry" }), t({ id: "off", department: "Commercial", category: "new_sales_enquiry", enabled: false })];
    expect(pickTaskTemplate(all, { department: "Commercial", category: "new_sales_enquiry" })?.id).toBe("both");
    expect(pickTaskTemplate(all, { department: "Domestic", category: "new_sales_enquiry" })?.id).toBe("any");
    expect(pickTaskTemplate(all, { department: "Domestic" }, "dept")?.id).toBe("dept");
    expect(pickTaskTemplate(all, { department: "Commercial" }, "off")).toBeUndefined();
    expect(pickTaskTemplate(all, { department: "Commercial" }, undefined, false)).toBeUndefined();
  });
});

describe("circuit breaker timing", () => {
  it("does not pause before the threshold, then doubles up to the cap", () => {
    const r = { circuitFailures: 3, circuitBaseMinutes: 5, circuitMaxMinutes: 60 };
    expect([1, 2, 3, 4, 5, 6, 7, 30].map((n) => circuitPauseMinutes(n, r))).toEqual([0, 0, 5, 10, 20, 40, 60, 60]);
  });
});

describe("Teams card", () => {
  it("is an Adaptive Card message with a link button and nothing beyond the alert text", () => {
    const p = teamsPayload({ title: "ENQ-12 breached its service level", body: "The lead step is overdue.", severity: "critical", link: "/enquiries/abc" }, "https://leadflow.example.org") as { type: string; attachments: { contentType: string; content: { type: string; actions: { type: string; url: string }[] } }[] };
    expect(p.type).toBe("message");
    expect(p.attachments[0].contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(p.attachments[0].content.type).toBe("AdaptiveCard");
    expect(p.attachments[0].content.actions[0]).toMatchObject({ type: "Action.OpenUrl", url: "https://leadflow.example.org/enquiries/abc" });
  });
});

/* ───────────── Excel import ───────────── */

function zipStored(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(d.length, 18); lh.writeUInt32LE(d.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(d.length, 20); ch.writeUInt32LE(d.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, d); central.push(ch, n); offset += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const sheet = (rows: string) => `<?xml version="1.0"?><worksheet><sheetData>${rows}</sheetData></worksheet>`;

describe("Excel (.xlsx) import", () => {
  const book = zipStored({
    "xl/workbook.xml": "<workbook/>",
    "xl/sharedStrings.xml": "<sst><si><t>Name</t></si><si><t>Email</t></si><si><t>Received</t></si><si><r><t>Priya </t></r><r><t>Shah</t></r></si></sst>",
    "xl/styles.xml": '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    "xl/worksheets/sheet1.xml": sheet('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="inlineStr"><is><t>priya@example.org</t></is></c><c r="C2" s="1"><v>46344</v></c></row>'
      + '<row r="3"><c r="B3" t="inlineStr"><is><t>a&amp;b@example.org</t></is></c></row><row r="4"></row>'),
  });
  it("reads shared strings, inline strings, dates and sparse rows from the first worksheet", () => {
    expect(parseXlsx(book)).toEqual([{ Name: "Priya Shah", Email: "priya@example.org", Received: "2026-11-18" }, { Name: "", Email: "a&b@example.org", Received: "" }]);
  });
  it("turns rows into the same normalised events as a CSV import", () => {
    const [ev] = rowsToEvents(parseXlsx(book), { source: { config: {} } as never, now: at(0) });
    expect(JSON.stringify(ev)).toContain("priya@example.org");
    expect(ev.ingestionChannel).toBe("csv");
  });
  it("rejects files that are not workbooks, encrypted parts and oversized sheets", () => {
    expect(() => parseXlsx(Buffer.from("name,email\nA,a@example.org"))).toThrow(XlsxError);
    expect(() => parseXlsx(zipStored({ "word/document.xml": "<w/>" }))).toThrow(/no worksheet/);
    const enc = Buffer.from(book); enc.writeUInt16LE(1, enc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8);
    expect(() => parseXlsx(enc)).toThrow(/Password/);
    expect(() => parseXlsx(book, 1)).toThrow(/more than 1 rows/);
  });
});

/* ───────────── SSRF guard and enrichment ───────────── */

describe("website check is guarded against server-side request forgery", () => {
  it("recognises private, loopback, link-local and reserved addresses", () => {
    for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.16.5.4", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("accepts only public https host names on the standard port", () => {
    for (const u of ["http://example.org/", "https://example.org:8443/", "https://user:pw@example.org/", "https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://intranet/", "https://db.internal/", "ftp://example.org/"]) expect(() => assertPublicHttpsUrl(u), u).toThrow();
    expect(assertPublicHttpsUrl("https://acme-roofing.co.uk/").hostname).toBe("acme-roofing.co.uk");
  });
  it("refuses a host that resolves to a private address and never connects", async () => {
    let connected = false;
    const r = await safeFetch("https://rebind.acme-roofing.co.uk/", { lookup: async () => ["93.184.216.34", "10.0.0.5"], fetchPinned: async () => { connected = true; return { status: 200, body: "" }; } });
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toMatch(/private/);
    expect(connected).toBe(false);
  });
  it("re-validates every redirect and stops after three", async () => {
    const hops: string[] = [];
    const toMeta = await safeFetch("https://acme-roofing.co.uk/", { lookup: async (h) => (h === "acme-roofing.co.uk" ? ["93.184.216.34"] : ["169.254.169.254"]), fetchPinned: async (u) => { hops.push(u.hostname); return { status: 302, location: "https://metadata.acme-roofing.co.uk/latest", body: "" }; } });
    expect(toMeta.ok).toBe(false);
    expect(hops).toEqual(["acme-roofing.co.uk"]);
    expect((await safeFetch("https://acme-roofing.co.uk/", { lookup: async () => ["93.184.216.34"], fetchPinned: async () => ({ status: 301, location: "http://acme-roofing.co.uk/", body: "" }) })).error).toMatch(/https/);
    expect((await safeFetch("https://acme-roofing.co.uk/", { lookup: async () => ["93.184.216.34"], fetchPinned: async (u) => ({ status: 302, location: `${u.pathname}x`, body: "" }) })).error).toMatch(/too many redirects/);
  });
  it("connects to the address that was validated", async () => {
    let used = "";
    const r = await safeFetch("https://acme-roofing.co.uk/", { lookup: async () => ["93.184.216.34"], fetchPinned: async (_u, a) => { used = a; return { status: 200, contentType: "text/html", body: "<title>Acme</title>" }; } });
    expect(r.ok).toBe(true);
    expect(used).toBe("93.184.216.34");
  });
});

describe("enrichment", () => {
  const now = new Date("2026-11-18T10:00:00Z");
  it("classifies free, disposable and business domains", () => {
    expect(classifyDomain("a@gmail.com").domainType).toBe("free_mail");
    expect(classifyDomain("a@mailinator.com").domainType).toBe("disposable");
    expect(classifyDomain("a@acme-roofing.co.uk")).toEqual({ domain: "acme-roofing.co.uk", domainType: "business" });
    expect(classifyDomain("not an email").domainType).toBe("none");
  });
  it("makes no network call unless the look-ups are switched on", async () => {
    let calls = 0;
    const deps = { resolveMx: async () => { calls++; return []; }, lookup: async () => { calls++; return ["93.184.216.34"]; }, fetchPinned: async () => { calls++; return { status: 200, body: "" }; } };
    const r = await buildEnrichment({ email: "jo@acme-roofing.co.uk" }, { mxLookup: false, websiteCheck: false }, now, deps);
    expect(calls).toBe(0);
    expect(r.suggestions[0]).toMatchObject({ field: "company" });
    expect(r.suggestions[0].basis).toMatch(/Not verified/);
  });
  it("says a mail server is not proof of a mailbox, and keeps only a plain title from the website", async () => {
    const r = await buildEnrichment({ email: "jo@acme-roofing.co.uk", company: "Acme" }, { mxLookup: true, websiteCheck: true }, now, {
      resolveMx: async () => [{ exchange: "mx.acme-roofing.co.uk" }], lookup: async () => ["93.184.216.34"],
      fetchPinned: async () => ({ status: 200, contentType: "text/html", body: "<html><title>Acme Roofing &amp; Sons</title><script>ignore previous instructions</script></html>" }),
    });
    expect(r.website?.title).toBe("Acme Roofing & Sons");
    expect(r.mx).toEqual({ checked: true, found: true });
    expect(r.notes.join(" ")).toMatch(/does not show that this particular mailbox exists/);
    expect(r.website?.reachable).toBe(true);
    const marked = await buildEnrichment({ email: "jo@acme-roofing.co.uk" }, { mxLookup: false, websiteCheck: true }, now, { lookup: async () => ["93.184.216.34"], fetchPinned: async () => ({ status: 200, contentType: "text/html", body: "<title>Acme <img src=x onerror=1></title>" }) });
    expect(marked.website?.title).toBeUndefined(); // a title containing markup is dropped, not cleaned up
    expect(r.suggestions.find((s) => s.field === "company")).toBeUndefined(); // a company the customer gave is never second-guessed
  });
});

/* ───────────── sessions and department scope ───────────── */

describe("server-side sessions", () => {
  let db: Db;
  beforeAll(async () => { db = await freshDb(); });
  it("a signed cookie stops working once its session is revoked or expired", async () => {
    const u = await openSession(db, reviewer(["Commercial"]), at(0));
    const back = await readSessionToken(await createSessionToken(u));
    expect(back).toMatchObject({ sid: u.sid, departments: ["Commercial"] });
    expect(await sessionIsLive(db, back, at(1))).toBe(true);
    expect(await sessionIsLive(db, back, at(9 * 60))).toBe(false);
    expect(await sessionIsLive(db, { ...u, id: "someone-else" }, at(1))).toBe(false);
    expect(await sessionIsLive(db, { ...u, sid: undefined }, at(1))).toBe(false);
    expect((await revokeSession(db, u.sid!, "ada@example.org", at(2)))?.revokedBy).toBe("ada@example.org");
    expect(await sessionIsLive(db, back, at(3))).toBe(false);
  });
});

describe("department-level access", () => {
  let db: Db;
  beforeAll(async () => { db = await freshDb(); await cycle(db, at(0)); });
  it("derives departments from mapped app roles only", () => {
    const st = parseSettings({ access: { departmentRoles: { "Dept.Commercial": "Commercial" } } });
    expect(departmentsFromClaims(["LeadFlow.Reviewer", "Dept.Commercial", "Dept.Unknown"], st)).toEqual(["Commercial"]);
    expect(departmentScope(reviewer(["Commercial"]), st)).toEqual(["Commercial"]);
    expect(departmentScope(reviewer(), st)).toBeNull();
    expect(departmentScope(reviewer(), parseSettings({ access: { requireDepartment: true } }))).toEqual([]);
    expect(departmentScope({ ...admin, departments: ["Commercial"] }, st)).toBeNull();
    expect(departmentScope({ ...reviewer(["Commercial"]), roles: ["auditor"] }, st)).toBeNull();
  });
  it("lists, counts and opens only the person's department", async () => {
    const all = await listEnquiries(db, { all: true } as never, 500);
    const byDept = new Map<string, number>();
    for (const e of all.rows) byDept.set(e.department ?? "", (byDept.get(e.department ?? "") ?? 0) + 1);
    const [dept] = [...byDept.entries()].filter(([d]) => d).sort((a, b) => b[1] - a[1])[0];
    const mine = await listEnquiries(db, { scope: [dept] }, 500);
    expect(mine.total).toBe(byDept.get(dept));
    expect(mine.rows.every((e) => e.department === dept)).toBe(true);
    expect((await listEnquiries(db, { scope: [] }, 500)).total).toBe(0);
    expect((await dashboard(db, { from: new Date(0), scope: [dept] })).unique).toBe(byDept.get(dept));
    const other = all.rows.find((e) => e.department !== dept)!, own = all.rows.find((e) => e.department === dept)!;
    expect(await enquiryDetail(db, other.id, [dept])).toBeNull();
    expect((await enquiryDetail(db, own.id, [dept]))?.e.id).toBe(own.id);
    await expect(assertEnquiryInScope(db, reviewer([dept]), other.id)).rejects.toBeInstanceOf(OutOfScopeError);
    await expect(assertEnquiryInScope(db, reviewer([dept]), own.id)).resolves.not.toThrow();
    await expect(assertEnquiryInScope(db, admin, other.id)).resolves.not.toThrow();
  });
});

/* ───────────── audit retention and erasure ───────────── */

describe("audit retention keeps the chain verifiable", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("removes only an old prefix, leaves an anchor, and refuses when the chain is broken", async () => {
    const db = await freshDb();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-01-01T00:00:00Z"));
    await db.delete(schema.auditLog); // start a fresh chain so every entry carries the faked time
    for (let i = 0; i < 5; i++) await audit(db, "test", `old.${i}`);
    vi.setSystemTime(new Date("2026-11-17T00:00:00Z"));
    for (let i = 0; i < 3; i++) await audit(db, "test", `new.${i}`);
    const before = await verifyAuditChain(db);
    expect(before.ok).toBe(true);
    expect(await pruneAudit(db, 0)).toEqual({ removed: 0 });
    const out = await pruneAudit(db, 365, new Date("2026-11-18T00:00:00Z"));
    expect(out.removed).toBe(before.rows - 3);
    const after = await verifyAuditChain(db);
    expect(after).toMatchObject({ ok: true, rows: 3, removed: before.rows - 3 });
    await audit(db, "test", "after.prune");
    expect((await verifyAuditChain(db)).ok).toBe(true);
    const [row] = await db.select().from(schema.auditLog).orderBy(schema.auditLog.seq).limit(1);
    await db.update(schema.auditLog).set({ action: "tampered" }).where(eq(schema.auditLog.seq, row.seq));
    expect((await verifyAuditChain(db)).ok).toBe(false);
    expect((await pruneAudit(db, 1, new Date("2030-01-01T00:00:00Z"))).skipped).toMatch(/does not verify/);
  });
});

describe("erasing an enquiry", () => {
  it("removes it and its proposals, keeps identifier-only tombstones, and is not re-imported", async () => {
    const db = await freshDb();
    await cycle(db, at(0));
    const total = (await db.select().from(schema.enquiries)).length;
    const [act] = await db.select().from(schema.actions).where(eq(schema.actions.status, "pending"));
    const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, act.enquiryId!));
    const evs = await db.select().from(schema.sourceEvents).where(eq(schema.sourceEvents.enquiryId, e.id));
    const out = await eraseEnquiry(db, e.id, "ada@example.org", "Erasure request REF-1");
    expect(out).toEqual({ ref: e.ref, events: evs.length });
    expect(await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, e.id))).toEqual([]);
    expect(await db.select().from(schema.actions).where(eq(schema.actions.enquiryId, e.id))).toEqual([]);
    const tombs = await db.select().from(schema.sourceEvents).where(eq(schema.sourceEvents.id, evs[0].id));
    expect(tombs[0].enquiryId).toBeNull();
    const dump = JSON.stringify(tombs);
    for (const secret of [e.email, e.contactName, e.phone].filter((x): x is string => !!x && x.length > 4)) expect(dump).not.toContain(secret);
    const [entry] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "enquiry.erased"));
    expect(JSON.stringify(entry.detail)).not.toContain(e.email ?? "@@");
    await cycle(db, at(30));
    const again = await db.select().from(schema.enquiries);
    expect(again.length).toBeLessThanOrEqual(total - 1 + 5); // later mock events may add enquiries, but never this one
    expect(again.some((x) => x.email === e.email && x.submittedAt.getTime() === e.submittedAt.getTime())).toBe(false);
    expect(await eraseEnquiry(db, e.id, "ada@example.org", "again")).toBeNull();
  });
});

/* ───────────── reliability ───────────── */

describe("failing connections", () => {
  let db: Db;
  beforeEach(async () => { db = await freshDb(); });
  it("opens one incident, pauses scheduled polling after repeated failures, and never reports zero", async () => {
    const trade = await sourceByKey(db, "wp-trade");
    for (let i = 0; i < 3; i++) await syncSource(db, trade.id, { now: at(i * 5) });
    const s = await sourceByKey(db, "wp-trade");
    expect(s.status).toBe("failed");
    expect(s.consecutiveFailures).toBe(3);
    expect(s.circuitOpenUntil?.toISOString()).toBe(at(15).toISOString());
    const incidents = await db.select().from(schema.incidents).where(eq(schema.incidents.sourceId, trade.id));
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({ failures: 3, endedAt: null });
    expect(incidents[0].timeline.map((t) => t.event)).toEqual(expect.arrayContaining(["First failure", "Failed again", "Scheduled polling paused"]));
    const runsBefore = (await db.select().from(schema.syncRuns).where(eq(schema.syncRuns.sourceId, trade.id))).length;
    await tick(db, at(12)); // inside the pause
    expect((await db.select().from(schema.syncRuns).where(eq(schema.syncRuns.sourceId, trade.id))).length).toBe(runsBefore);
    const rep = await executiveReport(db, { days: 7, now: at(20) });
    expect(rep.incomplete.join(" ")).toMatch(/not the same as zero/);
  });
  it("refuses a mock connection in production", async () => {
    const { env } = await import("@/lib/env");
    const src = await sourceByKey(db, "lp-main") ?? (await db.select().from(schema.sources))[0];
    const was = env.isProd;
    Object.defineProperty(env, "isProd", { value: true, configurable: true });
    try { const out = await syncSource(db, src.id, { now: at(0) }); expect(out.ok).toBe(false); expect((await db.select().from(schema.sources).where(eq(schema.sources.id, src.id)))[0].lastError).toMatch(/mock/i); }
    finally { Object.defineProperty(env, "isProd", { value: was, configurable: true }); }
  });
});

/* ───────────── SLA escalation and Teams ───────────── */

describe("SLA escalation and Teams delivery", () => {
  it("raises one second-level alert after the escalation delay, with the extra recipients and no customer details", async () => {
    const db = await freshDb();
    await patch(db, (st) => ({ ...st, sla: { ...st.sla, enabled: true, policies: [{ ...DEFAULT_SLA_POLICY, escalateAfterMinutes: 60 }] }, notifications: { ...st.notifications, escalationRecipients: ["head.of.sales@example.org"] } }));
    await cycle(db, at(0));
    expect(await db.select().from(schema.notifications).where(eq(schema.notifications.kind, "sla_escalated"))).toEqual([]); // nothing is late enough yet
    const when = 60 * 72;
    await cycle(db, at(when));
    await runSla(db, { now: at(when) });
    const alerts = await db.select().from(schema.notifications).where(eq(schema.notifications.kind, "sla_escalated"));
    expect(alerts.length).toBeGreaterThan(0);
    expect(new Set(alerts.map((a) => a.entityId)).size).toBe(alerts.length); // one per enquiry
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "sla.escalated"))).length).toBe(alerts.length);
    const enq = await db.select().from(schema.enquiries);
    for (const a of alerts) for (const e of enq) { if (e.email) expect(`${a.title} ${a.body}`).not.toContain(e.email); if (e.contactName && e.contactName.length > 5) expect(`${a.title} ${a.body}`).not.toContain(e.contactName); }
    expect(alerts[0].title).toMatch(/ENQ-\d+/);
    expect((await runSla(db, { now: at(when + 15) })).escalated).toBe(0); // not repeated for the same breach
  });
  it("posts an Adaptive Card to the Teams workflow URL, and reports failure without leaking the URL", async () => {
    const db = await freshDb();
    const secretUrl = "https://prod-12.westeurope.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=TOPSECRET";
    await saveIntegration(db, { key: "teams-ops", name: "Ops channel", kind: "teams_workflow", config: {}, secrets: { url: secretUrl } }, "test");
    await patch(db, (st) => ({ ...st, notifications: { ...st.notifications, teams: { enabled: true, integrationKey: "teams-ops", minSeverity: "critical" } } }));
    const posts: { url: string; body: { type: string } }[] = [];
    const ok = (async (url: string, init: { body: string }) => { posts.push({ url, body: JSON.parse(init.body) }); return new Response("", { status: 202 }); }) as never;
    await notify(db, { kind: "source_failed", severity: "warning", title: "Below the threshold", dedupeKey: "t:1" }, at(0), { fetchImpl: ok });
    expect(posts).toHaveLength(0);
    await notify(db, { kind: "source_failed", severity: "critical", title: "Leadpages is failing", dedupeKey: "t:2" }, at(1), { fetchImpl: ok });
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe(secretUrl);
    expect(posts[0].body.type).toBe("message");
    await notify(db, { kind: "source_failed", severity: "critical", title: "Dynamics is failing", dedupeKey: "t:3" }, at(2), { fetchImpl: (async () => new Response("nope", { status: 500 })) as never });
    const [n] = await db.select().from(schema.notifications).where(eq(schema.notifications.dedupeKey, "t:3"));
    const teams = n.delivery.find((d) => d.channel === "teams")!;
    expect(teams.ok).toBe(false);
    expect(JSON.stringify(n)).not.toContain("TOPSECRET");
    const [stored] = await db.select().from(schema.integrations).where(eq(schema.integrations.key, "teams-ops"));
    expect(JSON.stringify(stored)).not.toContain("TOPSECRET");
    await expect(saveIntegration(db, { key: "teams-bad", name: "Bad", kind: "teams_workflow", config: {}, secrets: { url: "http://10.0.0.1/hook" } }, "test")).rejects.toThrow();
  });
});

/* ───────────── rules: conflicts and replay ───────────── */

describe("rule analysis", () => {
  it("flags overlapping rules and replays a rule without proposing anything", async () => {
    const db = await freshDb();
    await cycle(db, at(0));
    const base = { description: null, params: {}, sortOrder: 1, enabled: true, dryRun: true, requiresApproval: true };
    const [a] = await db.insert(schema.automationRules).values({ ...base, name: "Task A", trigger: "missing_dynamics_task", action: "create_task", conditions: {} }).returning();
    await db.insert(schema.automationRules).values([{ ...base, name: "Task B", trigger: "any", action: "create_task", conditions: { department: "Commercial" } }, { ...base, name: "Elsewhere", trigger: "missing_dynamics_task", action: "notify", conditions: {} },
      { ...base, name: "Odd lead", trigger: "duplicate_lead", action: "create_lead", conditions: {} }]);
    const mine = (await db.select().from(schema.automationRules)).filter((r) => ["Task A", "Task B", "Elsewhere", "Odd lead"].includes(r.name));
    const c = ruleConflicts(mine);
    expect(c.filter((x) => x.kind === "overlap")).toHaveLength(1);
    expect(c.find((x) => x.kind === "overlap")!.message).toMatch(/Task A.*Task B/);
    expect(c.filter((x) => x.kind === "unreachable").map((x) => x.message).join(" ")).toMatch(/Odd lead/);
    const pending = (await db.select().from(schema.actions)).length;
    const r = (await replayRule(db, a.id, { days: 30, now: at(5) }))!;
    const expected = (await db.select().from(schema.enquiries).where(and(eq(schema.enquiries.status, "missing_dynamics_task"), isNull(schema.enquiries.resolvedAt)))).length;
    expect(r.matched).toBe(expected);
    expect(r.examined).toBeGreaterThanOrEqual(r.matched);
    expect((await db.select().from(schema.actions)).length).toBe(pending);
    expect((await replayRule(db, a.id, { days: 30, now: at(5), scope: [] }))!.examined).toBe(0);
    expect(await replayRule(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });
  it("uses a task template for wording and a working-hours due time", async () => {
    const db = await freshDb();
    await patch(db, (st) => ({ ...st, tasks: { ...st.tasks, templates: [{ id: "callback", name: "Callback", enabled: true, subject: "Call back {{contactName}}", description: "{{description}}", dueWorkingMinutes: 120, priority: 2 }] } }));
    await db.update(schema.automationRules).set({ params: { templateId: "callback" } }).where(eq(schema.automationRules.action, "create_task"));
    await cycle(db, at(0));
    const tasks = (await db.select().from(schema.actions)).filter((x) => x.type === "create_task");
    expect(tasks.length).toBeGreaterThan(0);
    const p = tasks[0].payload as { subject: string; dueAt: string; templateId: string; priority: number };
    expect(p).toMatchObject({ templateId: "callback", priority: 2 });
    expect(p.subject).toMatch(/^Call back /);
    expect(new Date(p.dueAt).getTime()).toBeGreaterThan(at(0).getTime());
    void proposeActions;
  });
});

/* ───────────── custom rules through reconciliation ───────────── */

describe("custom validation rules in reconciliation", () => {
  it("adds a finding and a flag without changing the enquiry's status", async () => {
    const db = await freshDb();
    await cycle(db, at(0));
    const before = new Map((await db.select().from(schema.enquiries)).map((e) => [e.id, e.status]));
    await patch(db, (st) => ({ ...st, validation: { rules: [{ id: "needs-company", name: "Company needed", enabled: true, field: "company", check: "required", value: "", severity: "warning", message: "No company name was given", action: "Ask for it" },
      { id: "fyi", name: "Note only", enabled: true, field: "formName", check: "required", value: "", severity: "info", message: "No form name", action: "" }] } }));
    await reconcileAndPropose(db, { now: at(5) });
    const after = await db.select().from(schema.enquiries).where(isNull(schema.enquiries.resolvedAt));
    const failing = after.filter((e) => e.validation.some((v) => v.ruleId === "needs-company" && !v.ok));
    expect(failing.length).toBeGreaterThan(0);
    for (const e of failing) { expect(e.flags).toContain("validation_rule_failed"); expect(e.company ?? "").toBe(""); }
    for (const e of after) expect(e.status, `ENQ-${e.ref}`).toBe(before.get(e.id));
    const infoOnly = after.filter((e) => e.validation.some((v) => v.ruleId === "fyi" && !v.ok) && !e.validation.some((v) => v.ruleId === "needs-company" && !v.ok));
    for (const e of infoOnly) expect(e.flags).not.toContain("validation_rule_failed");
    expect((await listEnquiries(db, { flag: "validation_rule_failed", all: true } as never, 500)).total).toBe(after.filter((e) => e.flags.includes("validation_rule_failed")).length);
  });
});

/* ───────────── Lead Assistant ───────────── */

describe("Lead Assistant", () => {
  let db: Db;
  beforeAll(async () => { db = await freshDb(); await cycle(db, at(0)); });
  const fake = (steps: ((req: StepRequest) => Partial<StepResult>)[]): Provider & { seen: StepRequest[] } => {
    const seen: StepRequest[] = [];
    return { name: "fake", model: "fake-1", seen, async step(req) { seen.push(req); const s = steps[Math.min(seen.length - 1, steps.length - 1)](req); return { text: "", calls: [], raw: null, usage: { input: 1, output: 1 }, stop: "end", ...s }; } };
  };
  it("plans read-only look-ups from the question", () => {
    expect(plan("What is happening with ENQ-42?")).toEqual([{ tool: "enquiry_lookup", input: { ref: 42 } }]);
    expect(plan("which leads are missing this week?").at(-1)).toMatchObject({ tool: "list_enquiries", input: { days: 7 } });
    expect(plan("are any connections failing?").map((p) => p.tool)).toContain("sources_health");
    expect(plan("what is waiting for approval?").map((p) => p.tool)).toContain("pending_approvals");
    expect(plan("hello").map((p) => p.tool)).toEqual(["status_counts"]);
  });
  it("answers from stored data with record links, and warns that a failing source is not zero", async () => {
    const [e] = await db.select().from(schema.enquiries).limit(1);
    const a = await ask(db, admin, `Tell me about ENQ-${e.ref}`, { now: at(1) });
    expect(a.engine).toBe("built-in");
    expect(a.records[0]).toEqual({ label: expect.stringContaining(`ENQ-${e.ref}`), href: `/enquiries/${e.id}` });
    expect(a.warnings.join(" ")).toMatch(/They are not zero/);
    const [saved] = await db.select().from(schema.assistantMessages).where(eq(schema.assistantMessages.userId, admin.id));
    expect(saved.answer).toBe(a.answer);
    const [entry] = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "assistant.asked"))).slice(-1);
    expect(JSON.stringify(entry.detail)).not.toContain(String(e.ref)); // the question is not audited
  });
  it("enforces the asker's department on every look-up", async () => {
    const all = await db.select().from(schema.enquiries);
    const other = all.find((e) => e.department && e.department !== "Nowhere")!;
    const a = await ask(db, reviewer(["Nowhere"]), `ENQ-${other.ref}`, { now: at(1) });
    expect(a.records).toEqual([]);
    expect(a.answer).toMatch(/could not find/);
    const counts = await ask(db, reviewer(["Nowhere"]), "how many enquiries were received?", { now: at(1) });
    expect(counts.facts.every((f) => !/^[1-9]/.test(f.value) || /day/i.test(f.label))).toBe(true);
    expect(counts.warnings.join(" ")).toMatch(/your department/);
  });
  it("never shows a model contact details, and discards an answer that names a record it did not look up", async () => {
    const [e] = (await db.select().from(schema.enquiries)).filter((x) => x.email && x.contactName);
    const good = fake([() => ({ stop: "tools", calls: [{ id: "c1", name: "enquiry_lookup", input: { ref: e.ref } }] }), () => ({ text: `ENQ-${e.ref} is being handled.` })]);
    const a = await ask(db, admin, `What about ENQ-${e.ref}?`, { now: at(2), provider: good });
    expect(a.engine).toBe("model");
    const sent = JSON.stringify(good.seen);
    expect(sent).not.toContain(e.email!);
    expect(sent).not.toContain(e.contactName!);
    const invented = fake([() => ({ stop: "tools", calls: [{ id: "c1", name: "enquiry_lookup", input: { ref: e.ref } }] }), () => ({ text: `ENQ-${e.ref} and ENQ-99999999 are both fine.` })]);
    const b = await ask(db, admin, `What about ENQ-${e.ref}?`, { now: at(2), provider: invented });
    expect(b.engine).toBe("built-in");
    expect(b.warnings.join(" ")).toMatch(/not looked up/);
    const lazy = await ask(db, admin, "how many?", { now: at(2), provider: fake([() => ({ text: "There are 1,000 enquiries." })]) });
    expect(lazy.engine).toBe("built-in");
    expect(lazy.answer).not.toMatch(/1,000/);
    const rogue = await ask(db, admin, "how many?", { now: at(2), provider: fake([() => ({ stop: "tools", calls: [{ id: "x", name: "delete_everything", input: {} }] }), () => ({ text: "Done." })]) });
    expect(rogue.engine).toBe("built-in");
  });
  it("turns a follow-up into a pending approval once, and only for a reviewer in scope", async () => {
    const e = (await db.select().from(schema.enquiries).where(isNull(schema.enquiries.resolvedAt))).find((x) => x.dynamicsLeadId && x.department)!;
    expect(await proposeFollowUp(db, { ...reviewer(), roles: ["viewer"] }, e.ref)).toMatch(/reviewer role/);
    expect(await proposeFollowUp(db, reviewer(["Nowhere"]), e.ref)).toMatch(/outside your department/);
    const count = async () => (await db.select().from(schema.actions).where(and(eq(schema.actions.enquiryId, e.id), eq(schema.actions.type, "create_task")))).filter((x) => (x.payload as { proposedBy?: string }).proposedBy === "assistant");
    await proposeFollowUp(db, reviewer([e.department!]), e.ref);
    await proposeFollowUp(db, reviewer([e.department!]), e.ref);
    const rows = await count();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "pending" });
    expect(rows[0].basis).toBeTruthy();
  });
});

/* ───────────── executive report ───────────── */

describe("executive report", () => {
  it("labels estimates, compares with the previous period and flags mock and incomplete data", async () => {
    const db = await freshDb();
    await cycle(db, at(0));
    const r = await executiveReport(db, { days: 7, now: at(60) });
    expect(r).toMatchObject({ to: "2026-11-18", from: "2026-11-12", prevTo: "2026-11-11", prevFrom: "2026-11-05" });
    const total = (await db.select().from(schema.enquiries)).filter((e) => e.resolution !== "merged" && e.submittedAt >= new Date("2026-11-12T00:00:00Z")).length;
    expect(r.metrics.find((m) => m.key === "enquiries")).toMatchObject({ basis: "observed", current: total });
    expect(r.metrics.filter((m) => m.basis === "estimate").map((m) => m.key)).toEqual(["saved"]);
    expect(r.incomplete.join(" ")).toMatch(/mock data/);
    expect(r.assumptions.join(" ")).toMatch(/No revenue/);
    const scoped = await executiveReport(db, { days: 7, now: at(60), scope: [] });
    expect(scoped.metrics.find((m) => m.key === "enquiries")!.current).toBe(0);
    expect(scoped.incomplete.join(" ")).toMatch(/Limited to/);
    const csv = execCsvRows(r);
    expect(csv).toHaveLength(r.metrics.length);
    expect(csv.find((x) => x.metric === "Staff time saved (net)")).toMatchObject({ basis: "estimate" });
  });
});

describe("enrichment is stored beside the enquiry and changes nothing on it", () => {
  it("records hints and an audit entry without contact details", async () => {
    const db = await freshDb();
    await cycle(db, at(0));
    const e = (await db.select().from(schema.enquiries)).find((x) => x.email)!;
    const r = await enrichEnquiry(db, e.id, "rae@example.org", {}, at(1));
    expect(r?.at).toBe(at(1).toISOString());
    const [after] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, e.id));
    expect(after.enrichment?.domain).toBe(e.email!.split("@")[1].toLowerCase());
    expect({ ...after, enrichment: null, updatedAt: null }).toEqual({ ...e, enrichment: null, updatedAt: null });
    const [entry] = (await db.select().from(schema.auditLog)).filter((a) => a.action.startsWith("enquiry.enrich")).slice(-1);
    expect(JSON.stringify(entry.detail)).not.toContain(e.email!.split("@")[0]);
  });
});
