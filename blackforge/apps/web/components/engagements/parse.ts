/** Reads another tool's findings export. Everything here runs in the browser and treats the file as untrusted text. */
export interface Sheet { columns: string[]; rows: string[][] }
export const TARGETS = [
  { key: "title", label: "Title", match: /^(title|name|finding|finding ?(name|title)|issue|vulnerability|plugin ?name|summary)$/ }, { key: "severity", label: "Severity", match: /^(severity|risk|risk ?(rating|level)|criticality|rating|threat)$/ },
  { key: "description", label: "Description", match: /^(description|details?|synopsis|observation|technical ?detail)$/ }, { key: "impact", label: "Impact", match: /^(impact|consequence|business ?impact)$/ },
  { key: "recommendation", label: "Recommendation", match: /^(recommendations?|solution|remediation|fix|mitigation)$/ }, { key: "cvss_vector", label: "CVSS vector", match: /^(cvss.*vector|vector|cvss ?v?3(\.[01])?)$/ },
  { key: "status", label: "Status", match: /^(status|state)$/ }, { key: "category", label: "Category", match: /^(category|type|family|plugin ?family|cwe)$/ }, { key: "found_on", label: "Found on", match: /^(found( ?on)?|date|date ?found|discovered|first ?(seen|found))$/ },
  { key: "due_on", label: "Due on", match: /^(due( ?(on|date))?|target ?date)$/ }, { key: "reference_links", label: "References", match: /^(references?|reference ?links|links|see ?also|cves?)$/ },
] as const;
export type Target = (typeof TARGETS)[number]["key"];
export type Mapping = Partial<Record<Target, number>>;
export type DateOrder = "dmy" | "mdy";
export const LIMITS = { bytes: 8 * 1024 * 1024, rows: 5000, batch: 500, body: 3 * 1024 * 1024 };

export function parseCsv(text: string): Sheet {
  text = text.replace(/^\uFEFF/, ""); const first = text.split(/\r?\n/, 1)[0];
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new Error("A quoted value is never closed, so the rows can’t be separated. Export the file again.");
  if (cell || row.length) { row.push(cell); out.push(row); }
  const [head = [], ...rows] = out.filter((r) => r.some((c) => c.trim()));
  return check({ columns: head.map((h, i) => h.trim() || `Column ${i + 1}`), rows });
}
const flat = (v: unknown): string => v == null ? "" : Array.isArray(v) ? v.map(flat).filter(Boolean).join("\n") : typeof v === "object" ? JSON.stringify(v) : String(v);
export function parseJson(text: string): Sheet {
  let data: unknown; try { data = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new Error("This is not valid JSON."); }
  const records = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && !Array.isArray(x));
  const found = records(data) ? data : data && typeof data === "object" ? Object.values(data).find(records) : undefined;
  if (!found) throw new Error("No list of findings was found. The file should be a list of objects, or an object that contains one.");
  // One level of nesting is opened up, so {"risk": {"severity": "high"}} offers "risk severity".
  const open = found.map((r) => new Map(Object.entries(r).flatMap(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v).map(([n, x]) => [`${k} ${n}`, flat(x)] as [string, string]) : [[k, flat(v)] as [string, string]]))));
  const columns = [...new Set(open.flatMap((m) => [...m.keys()]))];
  return check({ columns, rows: open.map((m) => columns.map((c) => m.get(c) ?? "")) });
}
function check(s: Sheet): Sheet {
  if (!s.columns.length || !s.rows.length) throw new Error("There are no rows in this file.");
  if (s.rows.length > LIMITS.rows) throw new Error(`This file has ${s.rows.length.toLocaleString("en-GB")} rows. Import up to ${LIMITS.rows.toLocaleString("en-GB")} at a time.`);
  return s;
}
export function guess(columns: string[]): Mapping {
  const names = columns.map((c) => c.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim()), used = new Set<number>(), out: Mapping = {};
  // Whole names first, then the last word, which finds "risk severity" and "overall rating".
  for (const read of [(n: string) => n, (n: string) => n.split(" ").at(-1)!]) for (const t of TARGETS) { if (out[t.key] !== undefined) continue; const i = names.findIndex((n, x) => !used.has(x) && t.match.test(read(n))); if (i >= 0) { out[t.key] = i; used.add(i); } }
  return out;
}

const SEV: Record<string, string> = { critical: "critical", crit: "critical", severe: "critical", high: "high", important: "high", medium: "medium", moderate: "medium", med: "medium", low: "low", minor: "low", info: "info", informational: "info", information: "info", none: "info", note: "info" };
const STATUS: Record<string, string> = { open: "open", new: "open", active: "open", "in progress": "in_progress", ongoing: "in_progress", remediated: "remediated", fixed: "remediated", resolved: "remediated", accepted: "accepted", "risk accepted": "accepted", closed: "closed", "false positive": "false_positive" };
const scoreBand = (n: number) => (n >= 9 ? "critical" : n >= 7 ? "high" : n >= 4 ? "medium" : n > 0 ? "low" : "info");
export function parseDate(v: string, order: DateOrder): string | null {
  const s = v.trim(); let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T ])/.exec(s), y = 0, mo = 0, d = 0;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else { m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:$|[T ,])/.exec(s); if (!m) return null; [d, mo, y] = order === "dmy" ? [+m[1], +m[2], +m[3]] : [+m[2], +m[1], +m[3]]; }
  const at = new Date(Date.UTC(y, mo - 1, d)); return at.getUTCMonth() === mo - 1 && at.getUTCDate() === d && y >= 1970 && y <= 2200 ? at.toISOString().slice(0, 10) : null;
}
export interface Ready { row: number; item: Record<string, string>; problems: string[]; notes: string[]; duplicate: boolean }

/** `problems` stop a row being imported. `notes` say where a value was changed or left out, so nothing is altered silently. */
export function prepare(sheet: Sheet, map: Mapping, order: DateOrder, existing: Set<string>): Ready[] {
  const seen = new Set(existing);
  return sheet.rows.map((cells, i) => {
    const item: Record<string, string> = {}, problems: string[] = [], notes: string[] = [];
    // Undo the apostrophe a careful exporter adds in front of a value that looks like a formula.
    const get = (k: Target) => (map[k] === undefined ? "" : (cells[map[k]!] ?? "").replace(/\0/g, "").trim().replace(/^'(?=[=+\-@])/, ""));
    const title = get("title").replace(/\s+/g, " "); if (!title) problems.push("No title"); else if (title.length > 300) { item.title = `${title.slice(0, 299)}…`; notes.push("Title shortened to 300 characters"); } else item.title = title;
    const sev = get("severity"), low = sev.toLowerCase();
    if (!sev) { item.severity = "medium"; notes.push("No severity: medium used"); }
    else if (SEV[low]) item.severity = SEV[low]; else if (/^\d+(\.\d+)?$/.test(sev) && +sev <= 10) { item.severity = scoreBand(+sev); notes.push(`Severity ${sev} read as a CVSS score: ${item.severity}`); }
    else { item.severity = "medium"; notes.push(`Severity “${sev.slice(0, 30)}” not recognised: medium used`); }
    for (const k of ["description", "impact", "recommendation", "reference_links"] as const) { const v = get(k); if (v.length > 100_000) problems.push(`${k.replace("_", " ")} is longer than 100,000 characters`); else if (v) item[k] = v; }
    const cat = get("category"); if (cat) { item.category = cat.slice(0, 500); if (cat.length > 500) notes.push("Category shortened"); }
    const vector = get("cvss_vector"); if (vector) { if (/^CVSS:3\.[01](\/[A-Za-z]{1,3}:[A-Za-z]){8,}$/.test(vector) && vector.length <= 200) item.cvss_vector = vector; else notes.push("CVSS vector left out: only v3.0 and v3.1 vectors are supported"); }
    const st = get("status"); if (st) { const v = STATUS[st.toLowerCase().replace(/[_-]+/g, " ")]; if (v) item.status = v; else notes.push(`Status “${st.slice(0, 30)}” not recognised: open used`); }
    for (const k of ["found_on", "due_on"] as const) { const v = get(k); if (!v) continue; const d = parseDate(v, order); if (d) item[k] = d; else notes.push(`${k === "found_on" ? "Found" : "Due"} date “${v.slice(0, 30)}” not recognised: left out`); }
    const key = (item.title ?? "").toLowerCase(), duplicate = !!key && seen.has(key); if (key) seen.add(key);
    return { row: i + 1, item, problems, notes, duplicate };
  });
}
/** The API takes 500 findings and about 4 MB in one request, and saves each request completely or not at all. */
export function batches(rows: Ready[]): Ready[][] {
  const out: Ready[][] = []; let now: Ready[] = [], size = 0; const enc = new TextEncoder();
  for (const r of rows) { const n = enc.encode(JSON.stringify(r.item)).length + 1; if (now.length && (now.length >= LIMITS.batch || size + n > LIMITS.body)) { out.push(now); now = []; size = 0; } now.push(r); size += n; }
  if (now.length) out.push(now); return out;
}
/** "Row 3: …" and "items.2.title: …" refer to the request. This points them at the row in the file. */
export const locate = (message: string, batch: Ready[]) => message.replace(/\bRow (\d+)\b/g, (m, n) => (batch[+n - 1] ? `Row ${batch[+n - 1].row}` : m)).replace(/\bitems\.(\d+)\.(\w+)/g, (m, n, f) => (batch[+n] ? `Row ${batch[+n].row}, ${String(f).replace(/_/g, " ")}` : m));
