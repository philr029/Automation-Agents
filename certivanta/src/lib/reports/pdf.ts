import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import { brand } from "../brand";
import { fmtDate } from "../format";
import { parseMd, plain, type MdBlock } from "../md";
import type { Block, ReportDoc } from "./data";

const ink = "#081426", muted = "#4B5A70", line = "#DDE4ED", sunken = "#EEF2F7", royal = "#2563EB", green = "#10B981";
const tone = { good: ["#D3F5E8", "#046C4E"], warn: ["#FFEFCF", "#9A5B00"], bad: ["#FFE1E1", "#B91C1C"], info: ["#DCE8FF", "#1D4ED8"] } as const;
const font = (f: string) => path.join(process.cwd(), "node_modules/geist/dist/fonts/geist-sans", f);
const X = 56, W = 595.28 - X * 2, BOTTOM = 841.89 - 72;
type Doc = PDFKit.PDFDocument;
/** Characters the embedded font cannot draw are replaced rather than printed as boxes. */
const safe = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/[\u{1F000}-\u{1FFFF}]/gu, "");

function open(title: string) {
  const d = new PDFDocument({ size: "A4", margins: { top: 64, bottom: 72, left: X, right: X }, bufferPages: true, info: { Title: title, Author: brand.name }, lang: "en-GB", displayTitle: true } as PDFKit.PDFDocumentOptions);
  d.registerFont("r", font("Geist-Regular.ttf")); d.registerFont("m", font("Geist-Medium.ttf")); d.registerFont("s", font("Geist-SemiBold.ttf"));
  return d;
}
const finish = (d: Doc) => new Promise<Buffer>((ok, no) => { const c: Buffer[] = []; d.on("data", (x: Buffer) => c.push(x)); d.on("end", () => ok(Buffer.concat(c))); d.on("error", no); d.end(); });
const room = (d: Doc, h: number) => { if (d.y + h > BOTTOM) d.addPage(); };
export function mark(d: Doc, x: number, y: number, size: number, ring = royal) {
  d.save().translate(x, y).scale(size / 64);
  d.path("M49.34 45.54A22 22 0 1 1 49.34 18.46").lineWidth(9).stroke(ring);
  d.path("M55.77 22.36A22 22 0 0 1 55.77 41.64").lineWidth(9).stroke(green); d.restore();
}
function h(d: Doc, text: string, size: number, gap = 8) { room(d, size * 3.2); d.font("s").fontSize(size).fillColor(ink).text(safe(text), X, d.y, { width: W }); d.y += gap; }
function para(d: Doc, text: string, color = ink) { d.font("r").fontSize(10.5).fillColor(color).text(safe(text), X, d.y, { width: W, lineGap: 3.5 }); d.y += 8; }
function list(d: Doc, items: string[], ordered = false) { items.forEach((t, i) => { d.font("r").fontSize(10.5); room(d, 20); const y = d.y; if (ordered) d.fillColor(muted).text(`${i + 1}.`, X, y, { width: 18 }); else d.circle(X + 4, y + 6, 1.8).fill(royal); d.fillColor(ink).text(safe(t), X + 18, y, { width: W - 18, lineGap: 3 }); d.y += 4; }); d.y += 5; }
function table(d: Doc, head: string[], rows: string[][], widths?: number[]) {
  const total = widths?.reduce((a, b) => a + b, 0) ?? head.length, ws = head.map((_, i) => ((widths?.[i] ?? 1) / total) * W), pad = 5;
  const row = (cells: string[], header: boolean) => {
    d.font(header ? "s" : "r").fontSize(8.6);
    const hgt = Math.max(...ws.map((w, i) => d.heightOfString(safe(cells[i] ?? "") || " ", { width: w - pad * 2, lineGap: 1.5 }))) + pad * 2;
    if (!header && d.y + hgt > BOTTOM) { d.addPage(); row(head, true); d.font("r").fontSize(8.6); }
    const y = d.y;
    if (header) d.rect(X, y, W, hgt).fill(sunken);
    let x = X; ws.forEach((w, i) => { d.fillColor(header ? muted : ink).text(safe(cells[i] ?? ""), x + pad, y + pad, { width: w - pad * 2, lineGap: 1.5 }); x += w; });
    d.moveTo(X, y + hgt).lineTo(X + W, y + hgt).lineWidth(0.6).stroke(line); d.y = y + hgt;
  };
  room(d, 60); row(head, true); rows.forEach((r) => row(r, false)); d.y += 14;
}
function block(d: Doc, b: Block, colour: string) {
  if (b.type === "p") return para(d, b.text);
  if (b.type === "list") return list(d, b.items);
  if (b.type === "table") return table(d, b.head, b.rows, b.widths);
  if (b.type === "callout") {
    const [bg, fg] = tone[b.tone]; d.font("r").fontSize(10); const th = d.heightOfString(safe(b.text), { width: W - 32, lineGap: 3 }), tt = d.font("s").fontSize(12.5).heightOfString(safe(b.title), { width: W - 32 }), hh = th + tt + 30;
    room(d, hh); const y = d.y; d.roundedRect(X, y, W, hh, 6).fill(bg);
    d.font("s").fontSize(12.5).fillColor(fg).text(safe(b.title), X + 16, y + 12, { width: W - 32 }); d.font("r").fontSize(10).fillColor(ink).text(safe(b.text), X + 16, y + 17 + tt, { width: W - 32, lineGap: 3 }); d.y = y + hh + 12; return;
  }
  if (b.type === "metrics") { room(d, 70); const w = W / b.items.length, y = d.y; b.items.forEach((m, i) => { d.font("s").fontSize(24).fillColor(ink).text(m.value, X + i * w, y, { width: w - 8 }); d.font("r").fontSize(9).fillColor(muted).text(m.label, X + i * w, y + 31, { width: w - 8 }); }); d.y = y + 56; return; }
  if (b.type === "bars") { for (const i of b.items) { d.font("m").fontSize(9.5); const lh = Math.max(14, d.heightOfString(safe(i.label), { width: 170 })); room(d, lh + 12); const y = d.y; d.fillColor(ink).text(safe(i.label), X, y, { width: 170 }); const bx = X + 184, bw = W - 184 - 100; d.roundedRect(bx, y + 3, bw, 7, 3.5).fill(sunken); if (i.value > 0) d.roundedRect(bx, y + 3, Math.max(7, (bw * i.value) / 100), 7, 3.5).fill(colour); d.font("m").fontSize(9.5).fillColor(ink).text(`${i.value}%`, bx + bw + 10, y, { width: 30 }); if (i.note) d.font("r").fontSize(8.5).fillColor(i.note.includes("blocker") ? tone.bad[1] : muted).text(i.note, bx + bw + 40, y + 0.5, { width: 60 }); d.y = y + lh + 8; } d.y += 6; return; }
  if (b.type === "heatmap") {
    room(d, 240); const y0 = d.y, c = 40; d.font("r").fontSize(8.5).fillColor(muted).text("Likelihood (up) and impact (across). Each cell shows its score and how many risks sit there.", X, y0, { width: W });
    for (let l = 5; l >= 1; l--) for (let i = 1; i <= 5; i++) { const s = l * i, n = b.counts[l - 1]![i - 1]!, x = X + 26 + (i - 1) * (c * 1.7), y = y0 + 18 + (5 - l) * c, [bg, fg] = s >= 15 ? tone.bad : s >= 8 ? tone.warn : tone.good; d.rect(x, y, c * 1.7 - 2, c - 2).fill(bg); d.font("r").fontSize(7.5).fillColor(muted).text(String(s), x + 5, y + 4, { width: 20 }); if (n) d.font("s").fontSize(14).fillColor(fg).text(String(n), x, y + 12, { width: c * 1.7 - 2, align: "center" }); }
    for (let k = 1; k <= 5; k++) { d.font("m").fontSize(9).fillColor(muted).text(String(6 - k), X, y0 + 30 + (k - 1) * c, { width: 20, align: "center" }); d.text(String(k), X + 26 + (k - 1) * c * 1.7, y0 + 22 + 5 * c, { width: c * 1.7, align: "center" }); }
    d.y = y0 + 44 + 5 * c;
  }
}
function footers(d: Doc, left: string, skipFirst: boolean) {
  const r = d.bufferedPageRange();
  for (let i = skipFirst ? 1 : 0; i < r.count; i++) { d.switchToPage(i); const m = d.page.margins.bottom; d.page.margins.bottom = 0; d.moveTo(X, 790).lineTo(X + W, 790).lineWidth(0.6).stroke(line); d.font("r").fontSize(8).fillColor(muted).text(safe(left), X, 798, { width: W - 70, lineBreak: false }); d.text(`Page ${i + 1} of ${r.count}`, X + W - 70, 798, { width: 70, align: "right", lineBreak: false }); d.page.margins.bottom = m; }
}
export type ReportMeta = { ref: string; version: number; approvedBy?: string | null; approvedAt?: Date | string | null };
export async function reportPdf(r: ReportDoc, meta: ReportMeta) {
  const d = open(`${r.title} - ${r.client}`), approved = !!meta.approvedBy;
  d.rect(0, 0, 595.28, 841.89).fill(ink); d.rect(0, 0, 10, 841.89).fill(r.colour); mark(d, X, 64, 40, "#CFE0FF"); d.font("s").fontSize(18).fillColor("#F8FAFC").text(brand.name, X + 50, 73);
  d.font("s").fontSize(38).fillColor("#F8FAFC").text(safe(r.title), X, 300, { width: W, lineGap: -2 }); d.font("r").fontSize(18).fillColor("#9DABBE").text(safe(r.client), X, d.y + 16, { width: W });
  d.font("r").fontSize(11).fillColor("#9DABBE").text(`${meta.ref}, version ${meta.version}\n${fmtDate(r.date)}\n${approved ? `Approved by ${safe(meta.approvedBy!)} on ${fmtDate(meta.approvedAt)}` : "Draft: not yet approved"}`, X, 660, { width: W, lineGap: 4 });
  if (r.demo) d.font("m").fontSize(10).fillColor("#FFC766").text("Demonstration report. The organisation and all data are fictional.", X, 750, { width: W });
  d.addPage(); h(d, "Contents", 24, 14); const toc = d.y, spots: { heading: string; page: number }[] = []; d.y += r.sections.length * 24;
  const count = () => d.bufferedPageRange().count;
  for (const s of r.sections) { if (s === r.sections[0]) d.addPage(); else { d.y += 12; room(d, 110); } d.outline.addItem(s.heading); spots.push({ heading: s.heading, page: count() }); h(d, s.heading, 18, 10); s.blocks.forEach((b) => block(d, b, r.colour)); }
  d.switchToPage(1); spots.forEach((s, i) => { d.font("r").fontSize(11.5).fillColor(ink).text(safe(s.heading), X, toc + i * 24, { width: W - 40, lineBreak: false }); d.fillColor(muted).text(String(s.page), X + W - 40, toc + i * 24, { width: 40, align: "right", lineBreak: false }); });
  footers(d, `${r.client} | ${meta.ref} v${meta.version} | ${approved ? "Approved" : "Draft"} | Advisory only, not a certificate`, true);
  return finish(d);
}
export async function documentPdf(p: { title: string; org: string; body: string; meta: string[]; demo?: boolean }) {
  const d = open(p.title); d.font("m").fontSize(10).fillColor(muted).text(safe(p.org), X, 60); d.y += 6; h(d, p.title, 26, 6); d.font("r").fontSize(9.5).fillColor(muted).text(p.meta.map(safe).join("   |   "), X, d.y, { width: W }); d.y += 14;
  const draw = (b: MdBlock) => { if (b.type === "h") { d.y += 6; h(d, plain(b.text), b.level === 2 ? 15 : 12, 5); } else if (b.type === "p" || b.type === "quote") para(d, plain(b.text), b.type === "quote" ? muted : ink); else if (b.type === "table") table(d, b.head.map(plain), b.rows.map((r) => r.map(plain))); else list(d, b.items.map(plain), b.type === "ol"); };
  parseMd(p.body).forEach(draw); footers(d, `${p.org} | ${p.title}${p.demo ? " | Fictional demonstration document" : ""}`, false); return finish(d);
}
export async function certificatePdf(c: { name: string; course: string; score: number; issued: string; expires: string | null; code: string; url: string; qr: Buffer; org: string; demo: boolean }) {
  const d = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: `Course completion: ${c.course}`, Author: brand.name } }); for (const [k, f] of [["r", "Geist-Regular.ttf"], ["m", "Geist-Medium.ttf"], ["s", "Geist-SemiBold.ttf"]] as const) d.registerFont(k, font(f));
  const w = 841.89; d.rect(0, 0, w, 595.28).fill("#F8FAFC"); d.rect(0, 0, 250, 595.28).fill(ink);
  // The mark, enlarged and cropped, is the certificate's only ornament.
  d.save().rect(0, 0, 250, 595.28).clip(); mark(d, -190, 118, 420, "#1B3C72"); d.restore(); mark(d, 40, 44, 34, "#CFE0FF"); d.font("s").fontSize(16).fillColor("#F8FAFC").text(brand.name, 82, 52); d.font("r").fontSize(10).fillColor("#9DABBE").text(brand.tagline, 40, 530, { width: 190 });
  const x = 300, ww = w - x - 56; d.font("m").fontSize(13).fillColor("#1D4ED8").text("Certivanta course completion certificate", x, 76, { width: ww });
  d.font("s").fontSize(38).fillColor(ink).text(safe(c.name), x, 132, { width: ww }); d.font("r").fontSize(14).fillColor(muted).text("completed the course", x, d.y + 10, { width: ww }); d.font("s").fontSize(24).fillColor(ink).text(safe(c.course), x, d.y + 10, { width: ww });
  d.font("r").fontSize(12).fillColor(ink).text(`Assessment score ${c.score}%.  Issued ${fmtDate(c.issued)}.${c.expires ? `  Refresher due ${fmtDate(c.expires)}.` : ""}`, x, d.y + 18, { width: ww });
  d.image(c.qr, x, 428, { width: 84 }); d.font("m").fontSize(11).fillColor(ink).text(`Certificate ${c.code}`, x + 100, 432); d.font("r").fontSize(10).fillColor(muted).text(`Check it at ${c.url}`, x + 100, 450, { width: ww - 100 });
  d.fontSize(8.5).text(`This records completion of a ${brand.academy} course. It is not an accredited qualification or a professional certification.${c.demo ? " Demonstration certificate: the learner is fictional." : ""}`, x, 532, { width: ww });
  return finish(d as Doc);
}
export async function proposalPdf(p: { ref: string; title: string; kind: string; client: string; summary: string; items: { name: string; quantity: number; price: number }[]; thirdParty: string; vatRate: number; validUntil: string | null }) {
  const gbp = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, net = p.items.reduce((s, i) => s + i.quantity * i.price, 0), vat = Math.round(net * p.vatRate) / 100;
  const d = open(p.title); mark(d, X, 56, 30); d.font("s").fontSize(14).fillColor(ink).text(brand.name, X + 38, 63); d.y = 130; h(d, p.title, 28, 4); d.font("r").fontSize(11).fillColor(muted).text(safe(`${p.kind === "quote" ? "Quote" : "Proposal"} ${p.ref} for ${p.client}${p.validUntil ? `. Valid until ${fmtDate(p.validUntil)}` : ""}`), X, d.y, { width: W }); d.y += 18;
  if (p.summary) { h(d, "What we will do", 15); parseMd(p.summary).forEach((b) => (b.type === "ul" || b.type === "ol" ? list(d, b.items.map(plain), b.type === "ol") : "text" in b && para(d, plain(b.text)))); }
  h(d, "Price", 15); table(d, ["Item", "Quantity", "Price", "Total"], [...p.items.map((i) => [i.name, String(i.quantity), gbp(i.price), gbp(i.price * i.quantity)]), ["Net", "", "", gbp(net)], [p.vatRate ? `VAT at ${p.vatRate}%` : "VAT not charged", "", "", gbp(vat)], ["Total to pay us", "", "", gbp(net + vat)]], [52, 14, 17, 17]);
  h(d, "Charged by other organisations", 15); para(d, p.thirdParty || "Certification bodies and assessors charge their own fees. These are not included above."); h(d, "Please note", 15); para(d, "We prepare organisations for assessment. We do not issue accredited certificates, and the certification decision belongs to an independent body. No outcome is guaranteed."); footers(d, `${brand.name} | ${p.ref}`, false); return finish(d);
}
