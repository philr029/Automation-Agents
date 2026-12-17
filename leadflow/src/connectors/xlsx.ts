/**
 * A small, dependency-free reader for Excel workbooks (.xlsx, the Office Open XML format: a ZIP archive of XML parts).
 * It reads cell values from the first worksheet and nothing else: no formulas are evaluated, no macros, external
 * links or embedded objects are touched, and no XML entities beyond the five predefined ones are expanded.
 * Uploaded files are untrusted, so every size is capped (archive, each part, total, rows) before any work is done.
 */
import { inflateRawSync } from "node:zlib";

const MAX_FILE = 3 * 1024 * 1024, MAX_PART = 20 * 1024 * 1024, MAX_TOTAL = 40 * 1024 * 1024, MAX_ENTRIES = 2000;
export class XlsxError extends Error {}

/** Read the named parts of a ZIP archive using its central directory. Stored and deflated entries only. */
export function unzip(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  if (buf.length > MAX_FILE) throw new XlsxError("The file is larger than 3 MB");
  // End of central directory record: signature 0x06054b50, within the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new XlsxError("Not an Excel workbook (.xlsx)");
  const count = buf.readUInt16LE(eocd + 10), dirSize = buf.readUInt32LE(eocd + 12), dirAt = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || dirAt === 0xffffffff) throw new XlsxError("Workbooks this large (ZIP64) are not supported");
  if (count > MAX_ENTRIES || dirAt + dirSize > buf.length) throw new XlsxError("The workbook's archive is damaged or unusually large");
  const out = new Map<string, Buffer>();
  let p = dirAt, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new XlsxError("The workbook's archive is damaged");
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    if (flags & 1) throw new XlsxError("Password-protected workbooks cannot be imported");
    if (usize > MAX_PART || (total += usize) > MAX_TOTAL) throw new XlsxError("The workbook expands to more data than is accepted");
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new XlsxError("The workbook's archive is damaged");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(start, start + csize);
    if (start + csize > buf.length) throw new XlsxError("The workbook's archive is damaged");
    let data: Buffer;
    if (method === 0) data = raw;
    else if (method === 8) { try { data = inflateRawSync(raw, { maxOutputLength: Math.min(MAX_PART, usize + 1024) }); } catch { throw new XlsxError("A part of the workbook could not be decompressed"); } }
    else throw new XlsxError("The workbook uses a compression method that is not supported");
    out.set(name, data);
  }
  return out;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
  const cp = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "";
}).replace(/_x([0-9A-Fa-f]{4})_/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
/** Text of every <t> inside a fragment, ignoring phonetic runs (<rPh>). */
const texts = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1])).join("");
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
/** Which cell styles are dates, from styles.xml: built-in date formats, or custom formats that contain date/time letters. */
function dateStyles(styles?: string): Set<number> {
  const out = new Set<number>();
  if (!styles) return out;
  const custom = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) { const id = Number(attr(m[0], "numFmtId")), code = decode(attr(m[0], "formatCode") ?? ""); if (Number.isFinite(id)) custom.set(id, code); }
  const xfs = styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/)?.[0] ?? "";
  [...xfs.matchAll(/<xf\b[^>]*>/g)].forEach((m, i) => {
    const id = Number(attr(m[0], "numFmtId") ?? 0), code = custom.get(id);
    if (BUILTIN_DATE.has(id) || (code && /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")))) out.add(i);
  });
  return out;
}
/** Excel serial date (1900 system, with its phantom 29 Feb 1900) to ISO text. Workbook dates carry no time zone; they are read as UTC. */
function serialToIso(n: number, date1904: boolean): string {
  const ms = Math.round((n - (date1904 ? -1462 : 0) - 25569) * 86400_000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(n);
  return Number.isInteger(n) ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 19).replace("T", " ");
}

/** Rows of the first worksheet as records keyed by the header row, like parseCsv. */
export function parseXlsx(file: Buffer | Uint8Array, maxRows = 20_000): Record<string, string>[] {
  const buf = Buffer.isBuffer(file) ? file : Buffer.from(file);
  const parts = unzip(buf, (n) => n === "xl/workbook.xml" || n === "xl/sharedStrings.xml" || n === "xl/styles.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetName = [...parts.keys()].filter((n) => n.startsWith("xl/worksheets/")).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new XlsxError("The workbook has no worksheet. Save it as .xlsx (not .xls or .xlsb) and try again.");
  const shared = [...(parts.get("xl/sharedStrings.xml")?.toString("utf8") ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => texts(m[1] ?? ""));
  const dates = dateStyles(parts.get("xl/styles.xml")?.toString("utf8"));
  const date1904 = /<workbookPr\b[^>]*\sdate1904="(1|true)"/.test(parts.get("xl/workbook.xml")?.toString("utf8") ?? "");
  const xml = parts.get(sheetName)!.toString("utf8"), rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    let next = 0;
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = ` ${cm[1]}`, body = cm[2] ?? "", ref = attr(tag, "r"), t = attr(tag, "t"), s = Number(attr(tag, "s") ?? -1);
      const col = ref ? colIndex(ref) : next;
      if (col < 0 || col > 500) continue; // far-right columns are not contact data
      next = col + 1;
      const v = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1];
      let val = "";
      if (t === "s") val = shared[Number(v)] ?? "";
      else if (t === "inlineStr") val = texts(body);
      else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
      else if (t === "e") val = "";
      else if (v != null) { val = decode(v); if (t !== "str" && dates.has(s) && /^-?\d+(\.\d+)?$/.test(val)) val = serialToIso(Number(val), date1904); }
      row[col] = val;
    }
    const filled = Array.from(row, (c) => c ?? "");
    if (filled.some((c) => c.trim())) rows.push(filled);
    if (rows.length > maxRows + 1) throw new XlsxError(`The worksheet has more than ${maxRows} rows`);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ""]).filter(([h]) => h)));
}
