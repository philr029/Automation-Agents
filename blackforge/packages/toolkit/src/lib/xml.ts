import { ToolInputError } from "../types";
import { lineCol } from "./json";
/** Minimal well-formedness parser. It never loads DTDs and never expands declared entities. */
export interface XEl { name: string; attrs: [string, string][]; kids: XNode[] }
export type XNode = XEl | { text: string; raw: string } | { cdata: string } | { comment: string } | { pi: string };
export const isEl = (n: XNode): n is XEl => "name" in n;
const NAME = /[A-Za-z_:\u00C0-\uFFFD][\w:.\-\u00B7-\uFFFD]*/y;
const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function parseXml(s: string, field = "input") {
  let i = s[0] === "\uFEFF" ? 1 : 0, count = 0;
  let doctype: string | null = null, declaration: string | null = null;
  const unexpanded = new Set<string>();
  const start0 = i;
  const fail = (m: string, p = i): never => { const { line, col } = lineCol(s, p); throw new ToolInputError(`Line ${line}, column ${col}: ${m}`, field); };
  const name = (): string => { NAME.lastIndex = i; const m = NAME.exec(s); if (!m) return fail("Expected a name here."); i += m[0].length; return m[0]; };
  const until = (end: string, what: string): string => { const e = s.indexOf(end, i); if (e < 0) return fail(`This ${what} is never closed with ${end}.`); const r = s.slice(i, e); i = e + end.length; return r; };
  const decode = (raw: string, at: number): string => raw.replace(/&([^;&\s<]*)(;?)/g, (all, n: string, semi: string, off: number) => {
    if (!semi || !n) return fail("A bare & must be written as &amp;.", at + off);
    if (n[0] === "#") {
      const cp = /^#x[0-9a-f]+$/i.test(n) ? parseInt(n.slice(2), 16) : /^#\d+$/.test(n) ? parseInt(n.slice(1), 10) : NaN;
      if (!(cp > 0 && cp <= 0x10ffff) || (cp >= 0xd800 && cp < 0xe000)) return fail(`&${n}; is not a valid character reference.`, at + off);
      return String.fromCodePoint(cp);
    }
    if (Object.hasOwn(ENT, n)) return ENT[n];
    if (doctype === null) return fail(`&${n}; is not defined. XML only predefines lt, gt, amp, quot and apos.`, at + off);
    unexpanded.add(n); return all;
  });
  const doc: XEl = { name: "#document", attrs: [], kids: [] };
  const stack: { el: XEl; at: number }[] = [{ el: doc, at: 0 }];
  while (i < s.length) {
    const top = stack[stack.length - 1].el;
    if (s[i] !== "<") {
      const at = i, e = s.indexOf("<", i); i = e < 0 ? s.length : e;
      const raw = s.slice(at, i);
      if (top === doc) { const off = raw.search(/\S/); if (off >= 0) fail("Text is not allowed outside the root element.", at + off); continue; }
      if (raw.includes("]]>")) fail("]]> must be written as ]]&gt; in text.", at + raw.indexOf("]]>"));
      top.kids.push({ text: decode(raw, at), raw }); continue;
    }
    const at = i;
    if (s.startsWith("<!--", i)) {
      i += 4; const c = until("-->", "comment"); if (c.includes("--") || c.endsWith("-")) fail("Comments cannot contain two hyphens in a row.", at);
      top.kids.push({ comment: c });
    } else if (s.startsWith("<![CDATA[", i)) {
      if (top === doc) fail("CDATA is not allowed outside the root element.");
      i += 9; top.kids.push({ cdata: until("]]>", "CDATA section") });
    } else if (s.startsWith("<?", i)) {
      i += 2; const p = until("?>", "processing instruction");
      if (/^xml(\s|$)/i.test(p)) { if (at !== start0) fail("The XML declaration must be the very first thing in the document.", at); declaration = p; } else top.kids.push({ pi: p });
    } else if (s.startsWith("<!DOCTYPE", i)) {
      if (top !== doc || doctype !== null || doc.kids.some(isEl)) fail("DOCTYPE must appear once, before the root element.");
      let depth = 0, q = "";
      for (i += 9; ; i++) {
        if (i >= s.length) fail("This DOCTYPE is never closed.", at);
        const c = s[i];
        if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c;
        else if (s.startsWith("<!--", i)) { const e = s.indexOf("-->", i); if (e < 0) fail("This comment is never closed."); i = e + 2; }
        else if (c === "[") depth++; else if (c === "]") depth--; else if (c === ">" && depth <= 0) { i++; break; }
      }
      doctype = s.slice(at, i);
    } else if (s[i + 1] === "/") {
      i += 2; const n = name(); while (/\s/.test(s[i] ?? "")) i++;
      if (s[i] !== ">") fail(`Expected > to finish </${n}.`); i++;
      if (top === doc) fail(`</${n}> closes an element that was never opened.`, at);
      if (top.name !== n) { const o = lineCol(s, stack[stack.length - 1].at); fail(`</${n}> does not match <${top.name}>, opened on line ${o.line}.`, at); }
      stack.pop();
    } else {
      i++; const el: XEl = { name: name(), attrs: [], kids: [] };
      if (top === doc && doc.kids.some(isEl)) fail("There can only be one root element.", at);
      if (++count > 200000) fail("The document has more than 200,000 elements, which is the limit for this tool.");
      for (;;) {
        const had = /\s/.test(s[i] ?? ""); while (/\s/.test(s[i] ?? "")) i++;
        if (i >= s.length) fail(`The <${el.name}> tag is never finished.`, at);
        if (s[i] === ">") { i++; if (stack.length > 500) fail("Elements are nested more than 500 levels deep."); stack.push({ el, at }); break; }
        if (s.startsWith("/>", i)) { i += 2; break; }
        if (!had) fail("Expected a space, > or /> here.");
        const p = i, n = name(); while (/\s/.test(s[i] ?? "")) i++;
        if (s[i] !== "=") fail(`Attribute ${n} needs a value, for example ${n}="value".`); i++;
        while (/\s/.test(s[i] ?? "")) i++;
        const q = s[i]; if (q !== '"' && q !== "'") fail(`The value of ${n} must be in quotes.`);
        i++; const vAt = i, v = until(q, "attribute value");
        if (v.includes("<")) fail("< is not allowed in an attribute value. Use &lt;.", vAt + v.indexOf("<"));
        if (el.attrs.some(([k]) => k === n)) fail(`Attribute ${n} appears twice on <${el.name}>.`, p);
        el.attrs.push([n, decode(v, vAt)]);
      }
      top.kids.push(el);
    }
  }
  if (stack.length > 1) { const t = stack[stack.length - 1]; fail(`<${t.el.name}> is never closed.`, t.at); }
  const root = doc.kids.find(isEl);
  if (!root) throw new ToolInputError("No XML element was found. Paste a complete document, for example <root></root>.", field);
  return { doc, root, count, doctype, declaration, unexpanded: [...unexpanded] };
}
const escAttr = (s: string, keep: string[]) => s.replace(/&(\w+;)?/g, (m, n?: string) => (n && keep.includes(n.slice(0, -1)) ? m : "&amp;" + (n ?? "")))
  .replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;").replace(/\t/g, "&#9;");
export function writeXml(n: XNode, indent: string, keep: string[] = [], pad = ""): string {
  if ("text" in n) return n.raw;
  if ("cdata" in n) return `<![CDATA[${n.cdata}]]>`;
  if ("comment" in n) return `<!--${n.comment}-->`;
  if ("pi" in n) return `<?${n.pi}?>`;
  const open = `<${n.name}${n.attrs.map(([k, v]) => ` ${k}="${escAttr(v, keep)}"`).join("")}`;
  const mixed = n.kids.some((k) => ("text" in k && k.text.trim()) || "cdata" in k) || n.attrs.some(([k, v]) => k === "xml:space" && v === "preserve");
  const kids = mixed ? n.kids : n.kids.filter((k) => !("text" in k));
  if (!kids.length) return open + "/>";
  if (mixed || !indent) return `${open}>${kids.map((k) => writeXml(k, "", keep)).join("")}</${n.name}>`;
  return `${open}>\n${kids.map((k) => pad + indent + writeXml(k, indent, keep, pad + indent)).join("\n")}\n${pad}</${n.name}>`;
}
export const local = (n: string) => n.slice(n.indexOf(":") + 1);
export const child = (e: XEl | undefined, n: string): XEl | undefined => e?.kids.filter(isEl).find((k) => local(k.name) === n);
export const attr = (e: XEl | undefined, n: string): string => e?.attrs.find(([k]) => local(k) === n)?.[1] ?? "";
export const textOf = (e: XEl | undefined): string => (e ? e.kids.map((k) => ("text" in k ? k.text : "cdata" in k ? k.cdata : isEl(k) ? textOf(k) : "")).join("") : "").trim();
