import { afterEach, describe, expect, it, vi } from "vitest";
import { controls, readiness, themes } from "@/lib/ce";
import { decryptBytes, encryptBytes, newTotpSecret, totp, totpStep, verifyTotp } from "@/lib/crypto";
import { redactor } from "@/lib/redact";
import { toCsv, toPdf } from "@/lib/reports";
afterEach(() => vi.restoreAllMocks());
describe("redaction", () => {
  const r = () => redactor([{ value: "LARK-FIN-01", kind: "DEVICE" }, { value: "Priya Nair", kind: "PERSON" }, { value: "Larkfield", kind: "ORGANISATION" }]);
  it("removes names, addresses and identifiers, and puts them back", () => { const x = r(), src = "Priya Nair at Larkfield uses LARK-FIN-01 (192.168.1.20, 00:1A:2B:3C:4D:5E), mail priya@larkfield.example or 020 7946 0958, C:\\Users\\priya\\file", out = x.hide(src); for (const s of ["Priya", "Larkfield", "LARK-FIN", "192.168", "1A:2B", "@", "7946"]) expect(out).not.toContain(s); expect(x.restore(out)).toContain("Priya Nair at Larkfield uses LARK-FIN-01 (192.168.1.20"); expect(x.hits()).toBeGreaterThan(6); });
  it("leaves CVE numbers and versions alone", () => { const s = "CVE-2025-0411 in 7-Zip 24.08, Windows 10.0.22631.3737, Chrome 124.0.6367.60"; expect(r().hide(s)).toBe(s); });
  it("uses the same label for the same thing in any case", () => { const x = r(); expect(x.hide("lark-fin-01 LARK-FIN-01")).toMatch(/^(\[DEVICE-1\]) \1$/); });
});
describe("readiness", () => {
  it("has every theme and no repeated item", () => { expect(themes.map((t) => t.id)).toEqual(["firewalls", "configuration", "updates", "access", "malware"]); expect(new Set(controls.map((c) => c.id)).size).toBe(controls.length); });
  it("counts only what a person has checked", () => { expect(readiness([{ control_id: "FW1", status: "met", verified_at: null }])).toMatchObject({ met: 1, verified: 0, percent: 0 }); const all = controls.map((c) => ({ control_id: c.id, status: "met", verified_at: new Date() })); expect(readiness(all)).toMatchObject({ percent: 100, unanswered: 0, blockers: [] }); expect(readiness([{ control_id: "UA4", status: "partial", verified_at: null }]).blockers).toEqual(["UA4"]); });
});
describe("secrets", () => {
  it("accepts a sign-in code once", () => { const s = newTotpSecret(), t = Date.now(), c = totp(s, totpStep(t)), step = verifyTotp(s, c, null, t); expect(step).toBeTruthy(); expect(verifyTotp(s, c, step, t)).toBe(null); expect(verifyTotp(s, "000000x", null)).toBe(null); });
  it("follows the published TOTP example", () => { expect(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1)).toBe("287082"); });
  it("encrypts evidence and notices changes", () => { const b = encryptBytes(Buffer.from("evidence")); expect(b.includes("evidence")).toBe(false); expect(decryptBytes(b).toString()).toBe("evidence"); b[20]! ^= 1; expect(() => decryptBytes(b)).toThrow(); });
});
describe("reports", () => {
  const rep = { title: "T", intro: "I", stats: [["A", "1"]] as [string, string][], sections: [{ title: "S", head: ["a", "b"], rows: Array.from({ length: 90 }, (_, i) => [`=cmd|${i}`, 'say "hi"']) }], notes: ["N"] };
  it("stops spreadsheet formulas in exports", () => { const c = toCsv(rep); expect(c).toContain(`"'=cmd|0","say ""hi"""`); });
  it("makes a readable PDF over several pages", async () => { const p = await toPdf(rep, "Org", true); expect(p.subarray(0, 5).toString()).toBe("%PDF-"); expect(p.toString("latin1").match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1); });
});
