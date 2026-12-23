import { ToolInputError } from "../types";
/** A JSON reader that keeps numbers and strings exactly as written, so formatting never changes data. */
export type JNode = { t: "obj"; e: [string, JNode][] } | { t: "arr"; e: JNode[] } | { t: "raw"; raw: string };
export function lineCol(s: string, pos: number) {
  const before = s.slice(0, pos);
  return { line: before.split("\n").length, col: pos - before.lastIndexOf("\n") };
}
export class JsonSyntaxError extends Error { constructor(m: string, public pos: number) { super(m); } }

export function readJson(s: string) {
  let i = 0, nodes = 0, depth = 0;
  const duplicates: string[] = [], unsafe: string[] = [];
  const fail = (m: string, p = i): never => { throw new JsonSyntaxError(m, p); };
  const show = () => (i >= s.length ? "the end of the text" : `"${s[i]}"`);
  const ws = () => { while (i < s.length && " \t\r\n".includes(s[i])) i++; if (s[i] === "/" && (s[i + 1] === "/" || s[i + 1] === "*")) fail("JSON does not allow comments. Remove this one."); };
  const string = (): string => {
    const start = i++;
    for (;;) {
      if (i >= s.length) fail("This string is never closed. Add a double quote.", start);
      const c = s[i];
      if (c === '"') return s.slice(start, ++i);
      if (c < " ") fail(c === "\n" || c === "\r" ? "A string cannot contain a line break. Close the quote or use \\n." : "Control characters inside strings must be escaped.");
      if (c === "\\") {
        const n = s[i + 1];
        if (n === "u") { if (!/^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) fail("\\u must be followed by four hexadecimal digits."); i += 6; }
        else if (n && '"\\/bfnrt'.includes(n)) i += 2;
        else fail(`\\${n ?? ""} is not a valid escape. Use \\\\ for a backslash.`);
      } else i++;
    }
  };
  const value = (path: string): JNode => {
    ws(); nodes++;
    if (++depth > 1000) fail("The data is nested more than 1,000 levels deep, which this tool does not support.");
    const c = s[i];
    let out: JNode;
    if (c === "{") {
      i++; const e: [string, JNode][] = [], seen = new Set<string>(); ws();
      if (s[i] === "}") i++;
      else for (;;) {
        ws();
        if (s[i] !== '"') fail(s[i] === "}" ? "Remove the comma before this closing brace." : `Expected a property name in double quotes but found ${show()}.`);
        const k = string(), name = JSON.parse(k) as string;
        if (seen.has(name)) duplicates.push(`${path}.${name}`); seen.add(name);
        ws(); if (s[i] !== ":") fail(`Expected a colon after ${k} but found ${show()}.`); i++;
        e.push([k, value(`${path}.${name}`)]); ws();
        if (s[i] === ",") { i++; continue; }
        if (s[i] === "}") { i++; break; }
        fail(`Expected a comma or closing brace but found ${show()}.`);
      }
      out = { t: "obj", e };
    } else if (c === "[") {
      i++; const e: JNode[] = []; ws();
      if (s[i] === "]") i++;
      else for (;;) {
        ws(); if (s[i] === "]") fail("Remove the comma before this closing bracket.");
        e.push(value(`${path}[${e.length}]`)); ws();
        if (s[i] === ",") { i++; continue; }
        if (s[i] === "]") { i++; break; }
        fail(`Expected a comma or closing bracket but found ${show()}.`);
      }
      out = { t: "arr", e };
    } else if (c === '"') out = { t: "raw", raw: string() };
    else {
      const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.+-])/.exec(s.slice(i, i + 2000));
      if (!m) fail(c === "'" ? "JSON strings use double quotes, not single quotes." : `Expected a value but found ${show()}.`);
      const raw = m![0];
      if (/^-?\d+$/.test(raw) && !Number.isSafeInteger(Number(raw))) unsafe.push(`${path} = ${raw}`);
      i += raw.length; out = { t: "raw", raw };
    }
    depth--;
    return out;
  };
  if (s[0] === "\uFEFF") i = 1;
  const root = value("$"); ws();
  if (i < s.length) fail(`Unexpected ${show()} after the end of the JSON value.`);
  return { root, nodes, duplicates, unsafe };
}
export function writeJson(n: JNode, indent: string, sort: boolean, pad = ""): string {
  if (n.t === "raw") return n.raw;
  const open = n.t === "obj" ? "{" : "[", close = n.t === "obj" ? "}" : "]";
  if (!n.e.length) return open + close;
  const nl = indent ? "\n" : "", inner = pad + indent;
  let items: string[];
  if (n.t === "obj") {
    const e = sort ? [...n.e].sort((a, b) => { const x = JSON.parse(a[0]), y = JSON.parse(b[0]); return x < y ? -1 : x > y ? 1 : 0; }) : n.e;
    items = e.map(([k, v]) => `${inner}${k}:${indent ? " " : ""}${writeJson(v, indent, sort, inner)}`);
  } else items = n.e.map((v) => inner + writeJson(v, indent, sort, inner));
  return open + nl + items.join("," + nl) + nl + pad + close;
}
export function readJsonOrThrow(s: string, field = "input") {
  try { return readJson(s); } catch (e) {
    if (!(e instanceof JsonSyntaxError)) throw e;
    const { line, col } = lineCol(s, e.pos);
    throw new ToolInputError(`Line ${line}, column ${col}: ${e.message}`, field);
  }
}
