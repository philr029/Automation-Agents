import "server-only";
import { AlignmentType, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableOfContents, TableRow, TextRun, WidthType, PageBreak, BorderStyle } from "docx";
import ExcelJS from "exceljs";
import { brand } from "../brand";
import { fmtDate } from "../format";
import { parseInline, parseMd } from "../md";
import { toCsv } from "../records";
import type { Block, ReportDoc } from "./data";
import type { ReportMeta } from "./pdf";

const runs = (s: string, o: object = {}) => parseInline(s).map((x) => new TextRun({ text: x.t, bold: x.b, italics: x.i, ...o }));
const para = (s: string, o: object = {}) => new Paragraph({ children: runs(s, o), spacing: { after: 140, line: 300 } });
const edge = { style: BorderStyle.SINGLE, size: 4, color: "DDE4ED" }, borders = { top: edge, bottom: edge, left: edge, right: edge };
function table(head: string[], rows: string[][], widths?: number[]) {
  const total = widths?.reduce((a, b) => a + b, 0) ?? head.length, ws = head.map((_, i) => Math.round(((widths?.[i] ?? 1) / total) * 9026));
  const cell = (t: string, i: number, h: boolean) => new TableCell({ width: { size: ws[i]!, type: WidthType.DXA }, borders, margins: { top: 70, bottom: 70, left: 100, right: 100 }, shading: h ? { type: ShadingType.CLEAR, fill: "EEF2F7" } : undefined, children: [new Paragraph({ children: runs(t, { size: 18, ...(h ? { bold: true } : {}) }) })] });
  return [new Table({ width: { size: 9026, type: WidthType.DXA }, columnWidths: ws, rows: [head, ...rows].map((r, n) => new TableRow({ tableHeader: n === 0, cantSplit: true, children: head.map((_, i) => cell(r[i] ?? "", i, n === 0)) })) }), new Paragraph({ spacing: { after: 160 } })];
}
const bullets = (items: string[], ref: string, instance = 0) => items.map((t) => new Paragraph({ children: runs(t), numbering: { reference: ref, level: 0, instance }, spacing: { after: 80 } }));
function block(b: Block): (Paragraph | Table)[] {
  switch (b.type) {
    case "p": return [para(b.text)];
    case "list": return bullets(b.items, "bullets");
    case "callout": return [new Paragraph({ children: [new TextRun({ text: b.title, bold: true })], spacing: { before: 100, after: 40 } }), para(b.text)];
    case "table": return table(b.head, b.rows, b.widths);
    case "metrics": return table(b.items.map((x) => x.label), [b.items.map((x) => x.value)]);
    case "bars": return table(["Area", "Score", "Note"], b.items.map((x) => [x.label, `${x.value}%`, x.note ?? ""]), [55, 15, 30]);
    case "heatmap": return table(["Likelihood", ...[1, 2, 3, 4, 5].map((i) => `Impact ${i}`)], [5, 4, 3, 2, 1].map((l) => [String(l), ...b.counts[l - 1]!.map((n) => (n ? String(n) : ""))]));
  }
}
const shell = (title: string, footer: string, children: (Paragraph | Table | TableOfContents)[]) => Packer.toBuffer(new Document({
  creator: brand.name, title, features: { updateFields: true }, styles: { default: { document: { run: { font: "Arial", size: 21, color: "081426" } }, heading1: { run: { size: 34, bold: true, font: "Arial", color: "081426" }, paragraph: { spacing: { before: 360, after: 160 } } }, heading2: { run: { size: 27, bold: true, font: "Arial", color: "081426" }, paragraph: { spacing: { before: 280, after: 120 } } }, heading3: { run: { size: 23, bold: true, font: "Arial", color: "081426" }, paragraph: { spacing: { before: 200, after: 80 } } } } },
  numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "\u2022", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 500, hanging: 260 } } } }] }, { reference: "numbers", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 500, hanging: 340 } } } }] }] },
  sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: `${footer}   |   Page `, size: 16 }), new TextRun({ children: [PageNumber.CURRENT], size: 16 })] })] }) }, children }],
}));
export const reportDocx = (r: ReportDoc, m: ReportMeta) => shell(r.title, `${r.client} | ${m.ref} v${m.version} | Advisory only, not a certificate`, [
  new Paragraph({ children: [new TextRun({ text: r.title, bold: true, size: 60 })], spacing: { before: 2600, after: 200 } }), new Paragraph({ children: [new TextRun({ text: r.client, size: 32, color: "4B5A70" })], spacing: { after: 400 } }), para(`${m.ref}, version ${m.version}. ${fmtDate(r.date)}.`), para(m.approvedBy ? `Approved by ${m.approvedBy} on ${fmtDate(m.approvedAt)}` : "Draft: not yet approved"), ...(r.demo ? [para("Demonstration report. The organisation and all data are fictional.")] : []), new Paragraph({ children: [new PageBreak()] }), new Paragraph({ text: "Contents", heading: HeadingLevel.HEADING_1 }), new TableOfContents("Contents", { hyperlink: true, headingStyleRange: "1-1" }), new Paragraph({ children: [new PageBreak()] }),
  ...r.sections.flatMap((s) => [new Paragraph({ text: s.heading, heading: HeadingLevel.HEADING_1 }), ...s.blocks.flatMap(block)])]);
export function documentDocx(p: { title: string; org: string; body: string; meta: string[] }) {
  let list = 0; const kids = parseMd(p.body).flatMap((b): (Paragraph | Table)[] => b.type === "h" ? [new Paragraph({ children: runs(b.text), heading: b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3 })] : b.type === "table" ? table(b.head, b.rows) : "items" in b ? (b.type === "ul" ? bullets(b.items, "bullets") : bullets(b.items, "numbers", ++list)) : [para(b.text)]);
  return shell(p.title, `${p.org} | ${p.title}`, [new Paragraph({ text: p.title, heading: HeadingLevel.HEADING_1 }), para(p.meta.join("   |   "), { color: "4B5A70", size: 18 }), ...kids]);
}
export async function tableXlsx(sheets: { name: string; header: string[]; rows: (string | number)[][] }[]) {
  const wb = new ExcelJS.Workbook(); wb.creator = brand.name; const used = new Set<string>();
  for (const s of sheets) {
    let name = s.name.replace(/[\\/*?:[\]]/g, " ").slice(0, 28) || "Sheet"; while (used.has(name.toLowerCase())) name = name.slice(0, 26) + (used.size + 1); used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] }); ws.addRow(s.header); s.rows.forEach((r) => ws.addRow(r)); ws.getRow(1).font = { bold: true }; ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2F7" } };
    s.header.forEach((h, i) => { const c = ws.getColumn(i + 1); c.width = Math.min(60, Math.max(12, h.length + 2, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length * 0.9))); c.alignment = { wrapText: true, vertical: "top" }; }); if (s.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.header.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const flat = (b: Block): { header: string[]; rows: (string | number)[][] } | null => b.type === "table" ? { header: b.head, rows: b.rows } : b.type === "metrics" ? { header: ["Measure", "Value"], rows: b.items.map((x) => [x.label, x.value]) } : b.type === "bars" ? { header: ["Area", "Score %", "Note"], rows: b.items.map((x) => [x.label, x.value, x.note ?? ""]) } : b.type === "heatmap" ? { header: ["Likelihood", "Impact 1", "Impact 2", "Impact 3", "Impact 4", "Impact 5"], rows: b.counts.map((r, i) => [i + 1, ...r]) } : null;
const tables = (r: ReportDoc) => r.sections.flatMap((s) => s.blocks.flatMap((b) => { const t = flat(b); return t ? [{ name: s.heading, ...t }] : []; }));
export const reportXlsx = (r: ReportDoc, m: ReportMeta) => tableXlsx([{ name: "About", header: ["Item", "Value"], rows: [["Report", r.title], ["Organisation", r.client], ["Reference", `${m.ref} v${m.version}`], ["Date", fmtDate(r.date)], ["Status", m.approvedBy ? `Approved by ${m.approvedBy}` : "Draft"], ["Note", "Advisory only. Not a certificate." + (r.demo ? " Fictional demonstration data." : "")]] }, ...tables(r)]);
export const reportCsv = (r: ReportDoc) => toCsv({ header: ["Section", "Column 1", "Column 2", "Column 3", "Column 4", "Column 5", "Column 6", "Column 7"], rows: r.sections.flatMap((s) => s.blocks.flatMap((b) => { const t = flat(b); return t ? [t.header, ...t.rows].map((x) => [s.heading, ...x]) : b.type === "p" ? [[s.heading, b.text]] : b.type === "callout" ? [[s.heading, b.title, b.text]] : []; })) });
