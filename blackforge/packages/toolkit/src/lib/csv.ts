import { ToolInputError } from "../types";
export function detectDelimiter(s: string): string {
  const first: string[] = [];
  let q = false, line = "";
  for (const ch of s.slice(0, 20000)) {
    if (ch === '"') q = !q;
    if (ch === "\n" && !q) { first.push(line); line = ""; if (first.length === 5) break; } else if (!q) line += ch;
  }
  if (line) first.push(line);
  let best = ",", score = 0;
  for (const d of [",", ";", "\t", "|"]) {
    const counts = first.map((l) => l.split(d).length - 1);
    const sc = Math.min(...counts) * 100 + counts[0];
    if (sc > score) { score = sc; best = d; }
  }
  return best;
}
/** RFC 4180 parser: quoted fields, doubled quotes and line breaks inside quotes. */
export function parseCsv(s: string, delim: string, maxRows = 100000, field = "input"): { rows: string[][]; truncated: boolean } {
  s = s.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false, started = false, line = 1, qLine = 1;
  const endRow = () => { row.push(cur); if (row.length > 1 || row[0] !== "") rows.push(row); row = []; cur = ""; started = false; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\n") line++;
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"' && !started) { q = true; started = true; qLine = line; }
    else if (ch === delim) { row.push(cur); cur = ""; started = false; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") { i++; line++; }
      endRow();
      if (rows.length >= maxRows) return { rows, truncated: /\S/.test(s.slice(i + 1, i + 1000)) };
    } else { cur += ch; started = true; }
  }
  if (q) throw new ToolInputError(`A quoted field that starts on line ${qLine} is never closed. Add the missing double quote.`, field);
  if (cur !== "" || row.length) endRow();
  return { rows, truncated: false };
}
/** Spreadsheet programs run cells that begin with these characters as formulas. */
export const isFormula = (s: string) => /^[=+\-@\t\r]/.test(s);
export const csvCell = (x: unknown, delim = ",", neutralise = true): string => {
  let s = x === null || x === undefined ? "" : typeof x === "object" ? JSON.stringify(x) : String(x);
  if (neutralise && typeof x === "string" && isFormula(s)) s = "'" + s;
  return s.includes(delim) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: unknown[][], delim = ",", neutralise = true) => rows.map((r) => r.map((c) => csvCell(c, delim, neutralise)).join(delim)).join("\r\n") + "\r\n";
/** Rows as records with lower-cased, trimmed headings. */
export function csvRecords(s: string, field = "input", maxRows = 20000) {
  const { rows, truncated } = parseCsv(s, detectDelimiter(s), maxRows + 1, field);
  if (rows.length < 2) throw new ToolInputError("The CSV needs a heading row and at least one data row.", field);
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return { headers, original: rows[0], truncated, records: rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])) as Record<string, string>) };
}
/** First non-empty value among several possible headings. */
export const pick = (r: Record<string, string>, names: string[]): string => { for (const n of names) if (r[n]) return r[n]; return ""; };
