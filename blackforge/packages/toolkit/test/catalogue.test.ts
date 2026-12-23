import { describe, expect, test } from "vitest";
import { categories, exampleValues, loadTool, toolMeta } from "../src/index";
test("numbers 1 to 60 appear exactly once, with unique slugs", () => {
  expect(toolMeta.map((t) => t.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  expect(new Set(toolMeta.map((t) => t.slug)).size).toBe(60);
});
test("metadata is complete and serialisable", () => {
  expect(structuredClone(toolMeta)).toEqual(JSON.parse(JSON.stringify(toolMeta)));
  for (const t of toolMeta) {
    expect(categories.some((c) => c.id === t.category)).toBe(true); expect(t.summary.endsWith(".")).toBe(true); expect(t.instructions.length).toBeGreaterThan(0); expect(t.privacy).toBeTruthy();
    const ids = t.fields.map((f) => f.id); expect(new Set(ids).size).toBe(ids.length);
    for (const k of Object.keys(t.example)) expect(ids, `${t.slug} example field`).toContain(k);
    for (const f of t.fields) { if (f.type === "select") expect(f.options.some((o) => o.value === f.default)).toBe(true); if (f.showWhen) expect(ids).toContain(f.showWhen.field); if (f.type === "file") expect(t.live && t.fields.length === 1).toBe(false); }
  }
});
describe("every example runs", () => { test.each(toolMeta.map((t) => [t.slug, t] as const))("%s", async (_s, t) => { const r = await (await loadTool(t.slug))(exampleValues(t)); expect(r.blocks.length).toBeGreaterThan(0); expect(() => structuredClone(r)).not.toThrow(); for (const b of r.blocks) if (b.kind === "table") for (const row of b.rows) expect(row.length).toBe(b.columns.length); expect(JSON.stringify(r)).not.toMatch(/undefined|\bNaN\b|\[object /); }); });
test("unknown tools are rejected", async () => { await expect(loadTool("nope")).rejects.toThrow(/Unknown tool/); });
