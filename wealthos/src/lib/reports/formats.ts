import { strToU8, zipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { brand } from "../brand";
import { csvCell } from "../csv";
import { formatDate } from "../dates";
import type { Cell, Report } from "./build";

const DEMO_LINE = "DEMONSTRATION DATA: every figure in this report is made up.";
const footer = (r: Report) => `${brand.full} · generated ${formatDate(r.generatedOn)} · private and confidential`;

/* ---------------------------------- CSV ---------------------------------- */

export function reportToCsv(r: Report): string {
  const lines: string[] = [[r.title, r.subtitle].map(csvCell).join(",")];
  if (r.demo) lines.push(csvCell(DEMO_LINE));
  for (const s of r.sections) {
    lines.push("", csvCell(s.heading));
    if (s.note) lines.push(csvCell(s.note));
    for (const k of s.kpis ?? []) lines.push([k.label, k.value].map(csvCell).join(","));
    if (s.table) {
      lines.push(s.table.columns.map(csvCell).join(","));
      for (const row of s.table.rows) lines.push(row.map(csvCell).join(","));
    }
  }
  lines.push("", csvCell(footer(r)));
  // BOM so Excel reads the pound sign correctly.
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/* ---------------------------------- XLSX --------------------------------- */

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const colName = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

function sheetXml(rows: { cells: Cell[]; bold?: boolean }[]): string {
  const body = rows
    .map((row, r) => {
      const cells = row.cells
        .map((c, i) => {
          const ref = `${colName(i)}${r + 1}`;
          const style = row.bold ? ' s="1"' : "";
          // Strings are stored inline as text, so a leading "=" can never be evaluated as a formula.
          return typeof c === "number" && Number.isFinite(c) ? `<c r="${ref}"${style}><v>${c}</v></c>` : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(String(c))}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="12" width="18" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`;
}

/** A minimal, valid .xlsx workbook: one sheet per report section. No formulas, no macros. */
export function reportToXlsx(r: Report): Uint8Array {
  const used = new Set<string>();
  const sheets = r.sections.map((s, i) => {
    let name = s.heading.replace(/[\\/?*[\]:]/g, " ").slice(0, 28).trim() || `Sheet ${i + 1}`;
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 26)} ${i + 1}`;
    used.add(name.toLowerCase());
    const rows: { cells: Cell[]; bold?: boolean }[] = [{ cells: [`${r.title}: ${s.heading}`], bold: true }, { cells: [r.subtitle] }];
    if (r.demo) rows.push({ cells: [DEMO_LINE], bold: true });
    if (s.note) rows.push({ cells: [s.note] });
    rows.push({ cells: [] });
    for (const k of s.kpis ?? []) rows.push({ cells: [k.label, k.value] });
    if (s.table) {
      if (s.kpis?.length) rows.push({ cells: [] });
      rows.push({ cells: s.table.columns, bold: true });
      for (const row of s.table.rows) rows.push({ cells: row });
    }
    rows.push({ cells: [] }, { cells: [footer(r)] });
    return { name, xml: sheetXml(rows) };
  });
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    ),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(s.xml)));
  return zipSync(files, { level: 6 });
}

/* ---------------------------------- PDF ---------------------------------- */

/** The built-in PDF fonts cover Windows-1252 only; swap or drop anything else. */
const pdfText = (v: Cell): string =>
  String(typeof v === "number" ? v.toLocaleString("en-GB", { maximumFractionDigits: 2 }) : v)
    .replace(/−/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e£·–—é±÷×]/g, "");

const INK = rgb(0.114, 0.114, 0.122);
const MUTED = rgb(0.43, 0.43, 0.45);
const LINE = rgb(0.85, 0.85, 0.87);
const WARN = rgb(0.7, 0.33, 0);
const A4: [number, number] = [595.28, 841.89];
const M = 48;

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
  return `${t}...`;
}

export async function reportToPdf(r: Report): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${r.title} - ${brand.full}`);
  doc.setAuthor(brand.full);
  doc.setCreator(brand.full);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = A4[0] - M * 2;
  let page!: PDFPage;
  let y = 0;

  const newPage = () => {
    page = doc.addPage(A4);
    y = A4[1] - M;
    // Text wordmark only: supplied logo artwork is never redrawn here.
    page.drawText(brand.parent, { x: M, y, size: 10, font: bold, color: INK });
    page.drawText(brand.product, { x: M + bold.widthOfTextAtSize(`${brand.parent}  `, 10), y, size: 10, font: regular, color: MUTED });
    y -= 26;
  };
  const need = (h: number) => {
    if (y - h < M + 24) newPage();
  };
  const text = (s: string, size: number, font = regular, color = INK, gap = 4) => {
    for (const l of wrap(pdfText(s), font, size, W)) {
      need(size + gap);
      page.drawText(l, { x: M, y: y - size, size, font, color });
      y -= size + gap;
    }
  };

  newPage();
  text(r.title, 22, bold, INK, 6);
  text(r.subtitle, 11, regular, MUTED, 10);
  if (r.demo) text(DEMO_LINE, 10, bold, WARN, 10);

  for (const s of r.sections) {
    need(60);
    y -= 12;
    text(s.heading, 13, bold, INK, 6);
    if (s.note) text(s.note, 9, regular, MUTED, 4);
    y -= 2;
    for (const k of s.kpis ?? []) {
      need(18);
      page.drawText(fit(pdfText(k.label), regular, 10, W * 0.6), { x: M, y: y - 10, size: 10, font: regular, color: MUTED });
      const v = fit(pdfText(k.value), bold, 10, W * 0.38);
      page.drawText(v, { x: M + W - bold.widthOfTextAtSize(v, 10), y: y - 10, size: 10, font: bold, color: INK });
      y -= 17;
    }
    if (s.table) {
      const n = s.table.columns.length;
      const first = n <= 3 ? 0.5 : n <= 5 ? 0.32 : 0.22;
      const widths = s.table.columns.map((_, i) => (i === 0 ? W * first : (W * (1 - first)) / (n - 1)));
      const size = n > 7 ? 7 : n > 5 ? 8 : 9;
      const numeric = s.table.columns.map((_, i) => s.table!.rows.length > 0 && s.table!.rows.every((row) => typeof row[i] === "number" || row[i] === ""));
      const drawRow = (cells: Cell[], font: PDFFont, color = INK) => {
        need(size + 9);
        let x = M;
        cells.forEach((c, i) => {
          const t = fit(pdfText(c), font, size, widths[i] - 6);
          const tx = numeric[i] && i > 0 ? x + widths[i] - 3 - font.widthOfTextAtSize(t, size) : x;
          page.drawText(t, { x: tx, y: y - size - 2, size, font, color });
          x += widths[i];
        });
        y -= size + 8;
        page.drawLine({ start: { x: M, y: y + 1 }, end: { x: M + W, y: y + 1 }, thickness: 0.5, color: LINE });
      };
      if (s.kpis?.length) y -= 6;
      drawRow(s.table.columns, bold, MUTED);
      if (s.table.rows.length === 0) text("Nothing recorded.", 9, regular, MUTED);
      for (const row of s.table.rows) drawRow(row, regular);
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(pdfText(footer(r)), { x: M, y: 28, size: 8, font: regular, color: MUTED });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.drawText(n, { x: A4[0] - M - regular.widthOfTextAtSize(n, 8), y: 28, size: 8, font: regular, color: MUTED });
  });
  return doc.save();
}
