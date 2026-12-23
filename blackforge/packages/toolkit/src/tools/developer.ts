import { LineCounter, isScalar, parseAllDocuments, visit } from "yaml";
import { ToolInputError, type Block, type ToolResult, type Values } from "../types";
import { toHex } from "../lib/bytes";
import { HTTP_STATUS } from "../lib/http-status";
import { readJsonOrThrow, writeJson } from "../lib/json";
import { assertZone, findTime, inZone } from "../lib/time";
import { parseXml, writeXml } from "../lib/xml";
import { B, N, S, check, checks, clip, formatBytes, kv, notice, plural, table, text } from "../lib/util";
type Run = (v: Values) => ToolResult | Promise<ToolResult>;
const indentOf = (v: Values) => ({ "2": "  ", "4": "    ", tab: "\t", min: "" })[S(v, "indent")] ?? "  ";

const json: Run = (v) => {
  const s = S(v, "input"), r = readJsonOrThrow(s), ind = indentOf(v);
  const out = writeJson(r.root, ind, B(v, "sort"));
  const blocks: Block[] = [notice("success", "Valid JSON")];
  if (r.duplicates.length) blocks.push(notice("warning", `${plural(r.duplicates.length, "duplicate property name")}`, `${r.duplicates.slice(0, 10).join(", ")}. Most programs keep only the last value; some keep the first.`));
  if (r.unsafe.length) blocks.push(notice("warning", "Some whole numbers are too large for many programs", `${r.unsafe.slice(0, 5).join(", ")}. JavaScript and others will round them. They are kept exactly here; consider storing them as text.`));
  return { blocks: [...blocks, text("Formatted JSON", out, { language: "json", filename: "formatted.json" }), kv("Details", [["Values", r.nodes], ["Before", formatBytes(new Blob([s]).size)], ["After", formatBytes(new Blob([out]).size)]])] };
};
const xml: Run = (v) => {
  const r = parseXml(S(v, "input")), ind = indentOf(v), nl = ind ? "\n" : "";
  const parts = [r.declaration !== null ? `<?${r.declaration}?>` : "", r.doctype ?? "", ...r.doc.kids.map((k) => writeXml(k, ind, r.unexpanded))].filter(Boolean);
  const blocks: Block[] = [notice("success", "Well-formed XML")];
  if (r.doctype) blocks.push(/<!ENTITY/i.test(r.doctype)
    ? notice("warning", "The DOCTYPE declares entities", "This is how external entity (XXE) and expansion attacks work. Nothing was expanded or loaded here. Make sure any program that reads this file has entity processing turned off.")
    : notice("info", "The document has a DOCTYPE", "It was kept as written. No external files were loaded."));
  if (r.unexpanded.length) blocks.push(notice("info", "Entities left as written", r.unexpanded.slice(0, 20).map((e) => `&${e};`).join(" ")));
  return { blocks: [...blocks, text("Formatted XML", parts.join(nl), { language: "xml", filename: "formatted.xml" }), kv("Details", [["Root element", r.root.name], ["Elements", r.count]])] };
};
const yaml: Run = (v) => {
  const s = S(v, "input"), lc = new LineCounter();
  const docs = parseAllDocuments(s, { lineCounter: lc, prettyErrors: false, uniqueKeys: true, logLevel: "silent" });
  if (!Array.isArray(docs) || !docs.length) throw new ToolInputError("No YAML content was found.", "input");
  const at = (pos: number) => { const p = lc.linePos(pos); return `Line ${p.line}, column ${p.col}`; };
  const err = docs[0].errors[0] ?? docs.find((d) => d.errors.length)?.errors[0];
  if (err) throw new ToolInputError(`${at(err.pos[0])}: ${err.message.replace(/\s+/g, " ")}`, "input");
  const items = docs.flatMap((d) => d.warnings.map((w) => check("warning", at(w.pos[0]), w.message)));
  docs.forEach((d) => visit(d, (_k, n) => {
    if (!isScalar(n) || n.type !== "PLAIN" || !n.range) return;
    const src = n.source ?? "", where = at(n.range[0]);
    if (/^(y|yes|n|no|on|off)$/i.test(src)) items.push(check("warning", `${where}: ${src} may be read as true or false`, "YAML 1.1 parsers, including many used with Ansible and Python, treat this as a boolean. YAML 1.2 treats it as text.", `Write "${src}" for text, or true/false for a boolean.`));
    else if (/^0\d+$/.test(src)) items.push(check("warning", `${where}: ${src} has a leading zero`, "Some parsers read this as an octal number.", `Write "${src}" to keep it as text.`));
    else if (/^\d+\.\d*0$/.test(src)) items.push(check("info", `${where}: ${src} is read as the number ${Number(src)}`, "Trailing zeros are lost, which breaks version numbers.", `Write "${src}" if this is a version.`));
    else if (/^\d{1,3}(:[0-5]?\d)+$/.test(src)) items.push(check("warning", `${where}: ${src} may be read as a base-60 number`, "YAML 1.1 parsers convert values such as 22:22 to a number.", `Write "${src}".`));
  }));
  let js: string[];
  try { js = docs.slice(0, 50).map((d) => JSON.stringify(d.toJS({ maxAliasCount: 100 }), (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2) ?? "null"); }
  catch { throw new ToolInputError("The aliases (*name) expand to too much data or are used before they are defined. This can be a denial-of-service pattern.", "input"); }
  return { blocks: [notice("success", `Valid YAML, ${plural(docs.length, "document")}`), ...(items.length ? [checks("Values to check", items.slice(0, 100))] : []), ...js.map((x, i) => text(js.length > 1 ? `Document ${i + 1} as JSON` : "As JSON", x, { language: "json" }))] };
};
const regex: Run = (v) => {
  const s = S(v, "input"), flags = S(v, "flags").trim();
  let re: RegExp;
  try { re = new RegExp(S(v, "pattern"), flags); }
  catch (e) { throw new ToolInputError(/flag/i.test((e as Error).message) ? `"${flags}" is not a valid set of flags. Use each of d g i m s u v y at most once, and not u with v.` : (e as Error).message.replace(/^Invalid regular expression:/, "The pattern is not valid:"), "pattern"); }
  const all = [], cap = 1000; let more = false;
  if (re.global || re.sticky) {
    const g = new RegExp(re.source, re.global ? flags : flags + "g");
    for (const m of s.matchAll(g)) { if (all.length === cap) { more = true; break; } all.push(m); }
  } else { const m = re.exec(s); if (m) all.push(m); }
  if (!all.length) return { blocks: [notice("info", "No matches", re.multiline || !/[\^$]/.test(re.source) ? undefined : "Add the m flag if ^ and $ should match at each line.")] };
  const groups = all[0].length - 1, names = all[0].groups ? Object.keys(all[0].groups) : [];
  const label = Array.from({ length: groups }, (_, i) => `Group ${i + 1}`);
  let line = 1, pos = 0;
  const rows = all.map((m, i) => { for (; pos < m.index; pos++) if (s[pos] === "\n") line++; return [i + 1, line, m.index, clip(m[0], 500), ...label.map((_, g) => (m[g + 1] === undefined ? null : clip(m[g + 1], 500)))]; });
  return { blocks: [notice("success", `${more ? "More than " : ""}${plural(all.length, "match", "matches")}`), ...table("Matches", ["#", "Line", "Position", "Match", ...label], rows, { filename: "matches.csv", numeric: [0, 1, 2] }),
    ...(names.length ? table("Named groups", ["Match", ...names], all.map((m, i) => [i + 1, ...names.map((n) => m.groups?.[n] ?? null)])) : []),
    ...(S(v, "replacement") ? [text("After replacement", clip(s.replace(re, S(v, "replacement")), 1_000_000))] : [])] };
};
const timestamp: Run = (v) => {
  const s = S(v, "input").trim(), zone = assertZone(S(v, "zone").trim() || "UTC", "zone");
  let unit = S(v, "unit"), ms: number, how: string;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (m) {
    const n = BigInt(m[2]), len = m[2].length;
    if (unit === "auto") unit = m[3] || len <= 11 ? "s" : len <= 14 ? "ms" : len <= 16 ? "us" : len === 17 || len === 18 ? "filetime" : "ns";
    const frac = Number(`0.${m[3] ?? 0}`), sign = m[1] ? -1 : 1;
    const base = unit === "s" ? Number(n) * 1000 + frac * 1000 : unit === "ms" ? Number(n) : unit === "us" ? Number(n / 1000n) : unit === "ns" ? Number(n / 1000000n) : Number(n / 10000n) - 11644473600000;
    ms = Math.floor(unit === "filetime" ? base : sign * base);
    how = { s: "Seconds", ms: "Milliseconds", us: "Microseconds", ns: "Nanoseconds", filetime: "Windows FILETIME" }[unit] ?? unit;
  } else {
    const f = findTime(s, { zone, year: new Date().getUTCFullYear(), dayFirst: true });
    if (!f || f.raw.length < s.length - 1) throw new ToolInputError("That date was not understood. Use a form such as 2024-03-31T01:30:00Z, 2024-03-31 01:30 or a Unix number.", "input");
    ms = f.ms; how = f.format;
  }
  if (Math.abs(ms) > 8.64e15 || !Number.isFinite(ms)) throw new ToolInputError("That number is outside the supported date range. Check the unit.", "input");
  const d = new Date(ms), big = BigInt(ms);
  const diff = ms - Date.now(), abs = Math.abs(diff), rtf = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
  const [u, size] = ([["year", 31557600000], ["month", 2629800000], ["day", 864e5], ["hour", 36e5], ["minute", 6e4], ["second", 1000]] as const).find(([, z]) => abs >= z) ?? ["second", 1000] as const;
  return { blocks: [kv("Time", [["UTC", d.toISOString()], [zone, inZone(ms, zone)], ["Weekday (UTC)", new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(d)], ["Relative", rtf.format(Math.trunc(diff / size), u)], ["Read as", how]]),
    kv("Other formats", [["Unix seconds", Math.floor(ms / 1000)], ["Unix milliseconds", ms], ["Unix microseconds", (big * 1000n).toString()], ["Unix nanoseconds", (big * 1000000n).toString()], ["Windows FILETIME", ((big + 11644473600000n) * 10000n).toString()], ["Email date (RFC 5322)", d.toUTCString()]])] };
};
const uuid: Run = (v) => {
  const count = N(v, "count") ?? 5, seven = S(v, "version") === "7", out: string[] = [];
  const now = Date.now(); let last = 0n;
  for (let i = 0; i < count; i++) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    if (seven) {
      // 12 bits of rand_a plus 62 of rand_b act as one counter so the batch sorts in order (RFC 9562, method 2).
      const rnd = b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
      const tail = i === 0 ? rnd & ((1n << 73n) - 1n) : last + 1n + (rnd & 0xffffffffn);
      last = tail;
      let n = (BigInt(now) << 80n) | (7n << 76n) | ((tail >> 62n) << 64n) | (2n << 62n) | (tail & ((1n << 62n) - 1n));
      for (let k = 15; k >= 0; k--) { b[k] = Number(n & 255n); n >>= 8n; }
    } else { b[6] = (b[6] & 15) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; }
    const h = toHex(b); out.push([h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-"));
  }
  return { blocks: [text(`UUID version ${seven ? 7 : 4}`, (B(v, "upper") ? out.map((x) => x.toUpperCase()) : out).join("\n"), { filename: "uuids.txt" }), kv("Details", seven ? [["Created", new Date(now).toISOString()], ["Order", "Sorted by creation"]] : [["Random bits each", 122]])] };
};
const compare: Run = async (v) => {
  const { diffBlocks, diffRows, tally } = await import("../lib/diff");
  const split = (s: string) => { const l = s.split(/\r\n|\r|\n/); if (l.at(-1) === "") l.pop(); return l; };
  const key = (s: string) => { if (B(v, "ignoreSpace")) s = s.replace(/\s+/g, " ").trim(); return B(v, "ignoreCase") ? s.toLowerCase() : s; };
  const rows = diffRows(split(S(v, "left")), split(S(v, "right")), key), t = tally(rows);
  return { blocks: [t.add + t.remove === 0 ? notice("success", "No differences") : notice("info", `${plural(t.add, "line")} added, ${plural(t.remove, "line")} removed`), kv("Summary", [["Unchanged", t.same], ["Added", t.add], ["Removed", t.remove], ["Similarity", `${((200 * t.same) / Math.max(1, 2 * t.same + t.add + t.remove)).toFixed(1)}%`]]), ...diffBlocks("Comparison", rows, B(v, "context"))] };
};
const markdown: Run = (v) => {
  const s = S(v, "input"), body = s.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "").replace(/`[^`\n]*`/g, "");
  const heads = [...body.matchAll(/^(#{1,6})\s+(.+?)\s*#*$/gm)].map((m) => [m[1].length, m[2]]);
  const links = [...body.matchAll(/(!?)\[([^\[\]\n]{0,500})\]\(\s*<?([^)\s>]{1,2000})>?[^)\n]{0,500}\)/g)].map((m) => [m[1] ? "Image" : "Link", m[2], m[3]]);
  const words = body.replace(/[#*_>|\-]/g, " ").match(/\S+/g)?.length ?? 0;
  const bad = links.filter((l) => /^(javascript|data|vbscript):/i.test(l[2]));
  return { blocks: [{ kind: "markdown", label: "Preview", source: s }, kv("Details", [["Words", words], ["Reading time", `${Math.max(1, Math.round(words / 220))} min`]]), ...(heads.length ? table("Outline", ["Level", "Heading"], heads) : []), ...(links.length ? table("Links and images", ["Kind", "Text", "Target"], links, {}, 500) : []),
    ...(bad.length ? [notice("critical", "Some links would run code", bad.map((b) => clip(b[2], 80)).slice(0, 5).join(", "))] : []), ...(/<[a-z][^<>]*>/i.test(body) ? [notice("info", "The text contains HTML", "HTML may be removed from the preview for safety.")] : [])] };
};
const sql: Run = async (v) => {
  const { format } = await import("sql-formatter");
  const ind = S(v, "indent");
  let out: string;
  try { out = format(S(v, "input"), { language: S(v, "dialect") as "sql", keywordCase: S(v, "keywords") as "upper", tabWidth: ind === "4" ? 4 : 2, useTabs: ind === "tab" }); }
  catch (e) { const m = /at line (\d+) column (\d+)/.exec((e as Error).message); throw new ToolInputError(`${m ? `Line ${m[1]}, column ${m[2]}: this` : "This"} part of the SQL was not understood. Check for unclosed quotes or brackets, or choose a different database.`, "input"); }
  const plain = S(v, "input").replace(/'(?:[^']|'')*'/g, "''").replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, " ");
  const items = plain.split(";").filter((q) => /^\s*(update|delete)\b/i.test(q) && !/\bwhere\b/i.test(q)).map((q) => check("warning", `${/^\s*(\w+)/.exec(q)![1].toUpperCase()} without WHERE`, "This statement affects every row in the table.", "Confirm that this is intended."));
  if (/\bselect\s+(\w+\.)?\*/i.test(plain)) items.push(check("info", "SELECT * is used", "It returns every column, including any sensitive ones added later.", "List the columns you need."));
  return { blocks: [text("Formatted SQL", out, { language: "sql", filename: "query.sql" }), ...(items.length ? [checks("Review", items)] : [])] };
};
const httpStatus: Run = (v) => {
  const q = S(v, "query").trim().toLowerCase(), cls = /^([1-5])(xx)?$/.exec(q);
  const rows = HTTP_STATUS.filter(([c, n, d]) => !q || (cls ? String(c)[0] === cls[1] : /^\d+$/.test(q) ? String(c).startsWith(q) : `${n} ${d}`.toLowerCase().includes(q)));
  if (!rows.length) throw new ToolInputError(`No standard status code matches "${S(v, "query")}". Try a code such as 404, a class such as 5xx, or a word such as redirect.`, "query");
  const kind = ["", "Information", "Success", "Redirect", "Client error", "Server error"];
  return { blocks: table("Status codes", ["Code", "Name", "Class", "Meaning"], rows.map(([c, n, d]) => [c, n, kind[Math.floor(c / 100)], d])) };
};
export const runs: Record<string, Run> = { "json-formatter": json, "xml-formatter": xml, "yaml-validator": yaml, "regex-tester": regex, timestamp, uuid, "text-compare": compare, markdown, "sql-formatter": sql, "http-status": httpStatus };
