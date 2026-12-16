import { beforeEach, describe, expect, it } from "vitest";
import { csvCell, parseAmount, parseCsv, parseCsvRecords, parseUkDate, toCsv } from "@/lib/csv";
import { _resetForTests, hit, limit, LIMITS } from "@/lib/security/rate-limit";

describe("rate limiter", () => {
  beforeEach(() => _resetForTests());

  it("allows up to the limit, then blocks until the window resets", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(hit("k", 3, 60_000, t0 + i).allowed).toBe(true);
    const blocked = hit("k", 3, 60_000, t0 + 10);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);
    expect(hit("k", 3, 60_000, t0 + 60_001).allowed).toBe(true);
  });

  it("keeps separate counters per key and per kind", () => {
    for (let i = 0; i < LIMITS.login.limit; i++) limit("login", "a");
    expect(limit("login", "a").allowed).toBe(false);
    expect(limit("login", "b").allowed).toBe(true);
    expect(limit("ai", "a").allowed).toBe(true);
  });
});

describe("csv", () => {
  it("parses quoted fields, embedded commas, quotes and newlines", () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi"""\n"line\nbreak",z\n')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"'],
      ["line\nbreak", "z"],
    ]);
  });

  it("reads records by lower-cased header", () => {
    expect(parseCsvRecords("Date,Amount\n01/02/2026,-4.50\n")).toEqual([{ date: "01/02/2026", amount: "-4.50" }]);
  });

  it("neutralises spreadsheet formulas on export", () => {
    for (const evil of ["=HYPERLINK(\"http://x\")", "+1+1", "-2+3", "@SUM(A1)", "\tcmd"]) {
      const cell = csvCell(evil);
      expect(cell.replace(/^"/, "").startsWith("'")).toBe(true);
    }
    expect(csvCell(-12.5)).toBe("-12.5");
    expect(toCsv(["a"], [["plain"]])).toContain("plain");
  });

  it("parses UK dates and amounts, rejecting nonsense", () => {
    expect(parseUkDate("05/04/2026")).toBe("2026-04-05");
    expect(parseUkDate("2026-04-05")).toBe("2026-04-05");
    expect(parseUkDate("31/02/2026")).toBeNull();
    expect(parseUkDate("soon")).toBeNull();
    expect(parseAmount("£1,234.56")).toBe(1234.56);
    expect(parseAmount("(45.00)")).toBe(-45);
    expect(parseAmount("abc")).toBeNull();
  });
});
