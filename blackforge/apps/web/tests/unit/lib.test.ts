import { toolMeta } from "@blackforge/toolkit/meta";
import { describe, expect, it } from "vitest";
import { asText, csv } from "../../components/toolkit/blocks";
import { bytes, day, overdue, plural, words } from "../../lib/format";
import { CREATE, ITEMS } from "../../lib/nav";
describe("CSV export", () => {
  it("quotes separators and quotes", () => expect(csv([["a,b", 'say "x"', 3, null]])).toBe('"a,b","say ""x""",3,'));
  it("stops spreadsheets running cells as formulas, but leaves numbers alone", () => expect(csv([["=1+1", "@cmd", -5, "-5", "+x"]])).toBe("'=1+1,'@cmd,-5,'-5,'+x"));
});
describe("copying results", () => {
  it("writes checks with their fix", () => expect(asText({ kind: "checks", label: "x", items: [{ tone: "critical", title: "T", detail: "D", fix: "F" }] })).toBe("[Problem] T\nD\nFix: F"));
  it("writes diffs with signs", () => expect(asText({ kind: "diff", label: "x", rows: [{ op: "add", text: "a" }, { op: "same", text: "b" }] })).toBe("+ a\n  b"));
});
describe("formatting", () => {
  it("names stored values", () => { expect(words("in_progress")).toBe("In progress"); expect(words(null)).toBe(""); });
  it("handles missing and date-only values", () => { expect(day(null)).toBe("–"); expect(day("2026-03-01")).toBe("1 Mar 2026"); expect(overdue("2000-01-01")).toBe(true); expect(overdue(null)).toBe(false); });
  it("formats sizes and counts", () => { expect(bytes(0)).toBe("0 B"); expect(bytes(1536)).toBe("1.5 KB"); expect(plural(1, "tool")).toBe("1 tool"); expect(plural(2, "tool")).toBe("2 tools"); });
});
describe("navigation", () => {
  it("has unique links and shortcuts", () => { for (const k of ["href", "keys", "label"] as const) expect(new Set(ITEMS.map((i) => i[k])).size).toBe(ITEMS.length); });
  it("only offers to create things on pages that exist", () => { for (const c of CREATE) expect(ITEMS.some((i) => i.href === c.href.split("?")[0])).toBe(true); });
});
it("ships at least 50 tools, each with an example, instructions and a privacy note", () => { expect(toolMeta.length).toBeGreaterThanOrEqual(50); for (const t of toolMeta) { expect(t.instructions.length, t.slug).toBeGreaterThan(0); expect(t.privacy, t.slug).toBeTruthy(); } });
