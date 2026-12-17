import { beforeAll, describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
import { parseCsv } from "@/lib/csv";
import { DemoStore, resetDemoData } from "@/lib/data/demo-store";
import { loadDataset, type Dataset } from "@/lib/insights";
import { buildReport, REPORTS } from "@/lib/reports/build";
import { reportToCsv, reportToPdf, reportToXlsx } from "@/lib/reports/formats";

const NOW = new Date("2026-12-16T09:00:00Z");
let d: Dataset;
beforeAll(async () => {
  resetDemoData();
  d = await loadDataset(new DemoStore());
});

describe("reports", () => {
  it("offers the eight reports in the brief", () => {
    expect(REPORTS.map((r) => r.key)).toHaveLength(8);
  });

  for (const def of REPORTS) {
    it(`${def.key}: builds and exports to CSV, Excel and PDF`, async () => {
      const report = buildReport(def.key, d, true, NOW);
      expect(report.demo).toBe(true);
      expect(report.sections.length).toBeGreaterThan(0);
      for (const s of report.sections) if (s.table) for (const row of s.table.rows) expect(row).toHaveLength(s.table.columns.length);

      const csv = reportToCsv(report);
      expect(csv).toMatch(/demonstration/i);
      expect(parseCsv(csv).length).toBeGreaterThan(3);

      const files = unzipSync(reportToXlsx(report));
      expect(Object.keys(files)).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]));
      // No formulas anywhere: every cell is an inline string or a number.
      for (const [name, bytes] of Object.entries(files)) if (name.startsWith("xl/worksheets/")) expect(strFromU8(bytes)).not.toContain("<f>");

      const pdf = await reportToPdf(report);
      expect(strFromU8(pdf.slice(0, 5))).toBe("%PDF-");
      expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(0);
    });
  }

  it("marks reports as real when not in demo mode", () => {
    expect(reportToCsv(buildReport("monthly_review", d, false, NOW))).not.toMatch(/demonstration/i);
  });
});
