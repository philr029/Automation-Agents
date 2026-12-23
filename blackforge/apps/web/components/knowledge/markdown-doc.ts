import { Marked, type Token, type Tokens } from "marked";

/* Markdown ⇄ editor document. The body stored in the database is always Markdown, so the rich editor may only open a note it can write back
   without loss: `lossless` proves that before it opens, and `survives` proves it again after each edit. Parsing uses the same library as the reading view. */
export interface Node { type: string; attrs?: Record<string, any>; content?: Node[]; text?: string; marks?: Mark[] }
export interface Mark { type: string; attrs?: Record<string, any> }

const marked = new Marked({ gfm: true, extensions: [{ name: "wiki", level: "inline", start: (s: string) => { const i = s.indexOf("[["); return i < 0 ? undefined : i; }, tokenizer(s: string) { const m = /^\[\[([^\]\n]{1,255})\]\]/.exec(s); return m ? { type: "wiki", raw: m[0], title: m[1] } : undefined; } }] });
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

/* --- Markdown to document --- */
export function toDoc(md: string): { doc: Node; problems: string[] } {
  const problems = new Set<string>();
  const decode = (s: string) => s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, (all, e: string) => {
    if (e[0] === "#") { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "\ufffd"; }
    if (NAMED[e]) return NAMED[e]; problems.add("special character codes"); return all;
  });
  const inline = (tokens: Token[] | undefined, marks: Mark[] = []): Node[] => (tokens ?? []).flatMap((raw): Node[] => {
    const t = raw as any, text = (s: string): Node[] => (s ? [{ type: "text", text: s, ...(marks.length ? { marks } : {}) }] : []);
    switch (t.type) {
      case "text": return t.tokens ? inline(t.tokens, marks) : text(decode(t.text));
      case "escape": return text(t.text);
      case "codespan": return text(t.text).map((n) => ({ ...n, marks: [...marks, { type: "code" }] }));
      case "strong": return inline(t.tokens, [...marks, { type: "bold" }]);
      case "em": return inline(t.tokens, [...marks, { type: "italic" }]);
      case "del": return inline(t.tokens, [...marks, { type: "strike" }]);
      case "link": if (!/^(https?:|mailto:|\/(?!\/)|#)/i.test(t.href)) problems.add("links to unsupported addresses"); return inline(t.tokens, [...marks, { type: "link", attrs: { href: t.href, title: t.title ?? null } }]);
      case "wiki": return [{ type: "wikiLink", attrs: { title: t.title }, ...(marks.length ? { marks } : {}) }];
      case "br": return [{ type: "hardBreak" }];
      case "checkbox": return [];
      case "image": problems.add("images"); return text(t.text);
      default: problems.add(t.type === "html" ? "HTML" : `“${t.type}” blocks`); return text(t.raw ?? "");
    }
  });
  const para = (content: Node[]): Node => (content.length ? { type: "paragraph", content } : { type: "paragraph" });
  const blocks = (tokens: Token[]): Node[] => tokens.flatMap((raw): Node[] => {
    const t = raw as any;
    switch (t.type) {
      case "space": case "def": case "checkbox": return [];
      case "heading": { const c = inline(t.tokens); return [{ type: "heading", attrs: { level: t.depth }, ...(c.length ? { content: c } : {}) }]; }
      case "paragraph": case "text": return [para(inline(t.tokens ?? [t]))];
      case "code": return [{ type: "codeBlock", attrs: { language: t.lang || null }, ...(t.text ? { content: [{ type: "text", text: t.text }] } : {}) }];
      case "blockquote": { const c = blocks(t.tokens); return [{ type: "blockquote", content: c.length ? c : [para([])] }]; }
      case "hr": return [{ type: "horizontalRule" }];
      case "list": {
        const list = t as Tokens.List, tasks = list.items.filter((i) => i.task).length, task = tasks > 0;
        if (task && (list.ordered || tasks !== list.items.length)) problems.add("lists that mix checkboxes with ordinary items");
        const items = list.items.map((i): Node => { const c = blocks(i.tokens); if (c[0]?.type !== "paragraph") c.unshift(para([])); return task ? { type: "taskItem", attrs: { checked: !!i.checked }, content: c } : { type: "listItem", content: c }; });
        return [task ? { type: "taskList", content: items } : list.ordered ? { type: "orderedList", attrs: { start: Number(list.start) || 0 }, content: items } : { type: "bulletList", content: items }];
      }
      case "table": {
        const row = (cells: Tokens.TableCell[], type: string): Node => ({ type: "tableRow", content: cells.map((c, i) => ({ type, attrs: { align: t.align[i] ?? null }, content: [para(inline(c.tokens))] })) });
        return [{ type: "table", content: [row(t.header, "tableHeader"), ...t.rows.map((r: Tokens.TableCell[]) => row(r, "tableCell"))] }];
      }
      default: problems.add(t.type === "html" ? "HTML" : `“${t.type}” blocks`); return [para([{ type: "text", text: String(t.raw ?? "").trim() || " " }])];
    }
  });
  const content = blocks(marked.lexer(md));
  return { doc: { type: "doc", content: content.length ? content : [para([])] }, problems: [...problems] };
}

/* --- Document to Markdown --- */
const key = (m: Mark) => (m.type === "link" ? `link ${m.attrs?.href} ${m.attrs?.title ?? ""}` : m.type), DELIM: Record<string, string> = { bold: "**", italic: "*", strike: "~~" };
function escapeText(s: string, strict: boolean): string {
  if (strict) return s.replace(/[\\`*_[\]~<!|]/g, "\\$&").replace(/&(?=#?\w+;)/g, "&amp;").replace(/:\/\//g, ":\\/\\/").replace(/(www)\./gi, "$1\\.").replace(/(\w)@(?=\w)/g, "$1\\@");
  const tilde = (s.match(/~/g) ?? []).length > 1;
  return s.replace(/\\(?=[!-/:-@[-`{-~]|$)/g, "\\\\").replace(/`/g, "\\`").replace(/\*/g, (c, i: number) => (/\s/.test(s[i - 1] ?? "x") && /\s/.test(s[i + 1] ?? "x") ? c : "\\*"))
    .replace(/_/g, (c, i: number) => (/[^\W_]/.test(s[i - 1] ?? "") && /[^\W_]/.test(s[i + 1] ?? "") ? c : "\\_")).replace(/~/g, tilde ? "\\~" : "~")
    .replace(/\[(?=\[|[^\]]*\][([:])/g, "\\[").replace(/<(?=[a-z/!?])/gi, "\\<").replace(/&(?=#?\w+;)/g, "&amp;");
}
/** Characters that would start a block when they begin a line. */
const escapeStart = (s: string) => s.replace(/^[ \t]+/gm, "").replace(/^(#{1,6}|[-+*=])(?=\s|$)/gm, "\\$1").replace(/^([-=])(?=\1)/gm, "\\$1").replace(/^(\d{1,9})([.)])(?=\s|$)/gm, "$1\\$2").replace(/^>/gm, "\\>").replace(/^\[(?=[ xX]\] )/, "\\[");
const ticks = (s: string, min: number) => "`".repeat(Math.max(min, ...(s.match(/`+/g) ?? []).map((t) => t.length + 1)));

export function toMarkdown(doc: Node, strict = false): string {
  const inline = (nodes: Node[] = [], open: string[] = []): string => {
    let out = "";
    for (let i = 0; i < nodes.length; ) {
      const n = nodes[i], todo = (n.marks ?? []).filter((m) => m.type !== "code" && !open.includes(key(m)));
      if (!todo.length) {
        if (n.type === "hardBreak") out += "\\\n";
        else if (n.type === "wikiLink") out += `[[${n.attrs?.title}]]`;
        else if (n.marks?.some((m) => m.type === "code")) { const t = n.text ?? "", f = ticks(t, 1), pad = /^`|`$|^ .* $/s.test(t) ? " " : ""; out += f + pad + t + pad + f; }
        else out += escapeText(n.text ?? "", strict);
        i++; continue;
      }
      // Wrap the longest run first, so marks nest instead of overlapping.
      let best = todo[0], end = i + 1;
      for (const m of todo) { let j = i + 1; while (j < nodes.length && nodes[j].marks?.some((x) => key(x) === key(m))) j++; if (j > end || (j === end && m.type === "link")) { best = m; end = j; } }
      const inner = inline(nodes.slice(i, end), [...open, key(best)]);
      if (best.type === "link") {
        const href = String(best.attrs?.href ?? ""), plain = nodes.slice(i, end).map((x) => x.text ?? "").join(""), title = best.attrs?.title;
        out += !strict && !title && end === i + 1 && n.marks!.length === 1 && (plain === href || `mailto:${plain}` === href) ? plain : `[${inner}](${/[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href}${title ? ` "${String(title).replace(/"/g, '\\"')}"` : ""})`;
      } else { const [, a, core, b] = /^(\s*)(.*?)(\s*)$/s.exec(inner)!, d = DELIM[best.type] ?? ""; out += core ? a + d + core + d + b : inner; }
      i = end;
    }
    return out;
  };
  const cell = (n: Node) => (n.content ?? []).map((p) => inline(p.content)).join(" ").replace(/\\?\n/g, " ").replace(/\|/g, (c, i: number, s: string) => (s[i - 1] === "\\" ? c : "\\|")).trim();
  const indent = (s: string, pad: string) => s.replace(/\n(?=[^\n])/g, `\n${pad}`);
  const blocks = (nodes: Node[] = []): string => {
    let alt = false, last = "";
    return nodes.map((n, i): string | null => {
      const list = /List$/.test(n.type), kind = n.type === "orderedList" ? "o" : "b"; alt = list && last === kind ? !alt : false; if (list) last = kind; else if (n.type !== "paragraph" || n.content?.length) last = "";
      switch (n.type) {
        case "paragraph": { const t = escapeStart(inline(n.content)).trim(); return t || null; }
        case "heading": return `${"#".repeat(n.attrs?.level ?? 2)} ${inline(n.content).replace(/(\s)(#+)$/, "$1\\$2")}`.trimEnd();
        case "codeBlock": { const t = n.content?.map((c) => c.text ?? "").join("") ?? "", f = ticks(t, 3); return `${f}${n.attrs?.language ?? ""}\n${t}${t ? "\n" : ""}${f}`; }
        case "blockquote": return blocks(n.content).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
        case "horizontalRule": return "---";
        case "bulletList": case "orderedList": case "taskList": {
          const items = n.content ?? [], tight = items.every((it) => (it.content ?? []).every((c, k) => (k === 0 && c.type === "paragraph") || (k > 0 && /List$/.test(c.type)))), start = n.attrs?.start ?? 1;
          return items.map((it, k) => {
            const mark = n.type === "orderedList" ? `${start + k}${alt ? ")" : "."} ` : alt ? "* " : "- ", first = it.content?.[0], rest = it.content?.slice(1) ?? [];
            const box = n.type === "taskList" ? `[${it.attrs?.checked ? "x" : " "}] ` : "", lead = first ? blocks([first]) : "", tail = blocks(rest);
            return (mark + box + indent([lead, tail].filter(Boolean).join(tight ? "\n" : "\n\n"), " ".repeat(mark.length))).trimEnd();
          }).join(tight ? "\n" : "\n\n");
        }
        case "table": {
          const rows = (n.content ?? []).map((r) => r.content ?? []), [head, ...body] = rows; if (!head) return null;
          const line = (r: Node[]) => `| ${r.map(cell).join(" | ")} |`;
          return [line(head), `| ${head.map((c) => ({ left: ":--", right: "--:", center: ":-:" })[c.attrs?.align as string] ?? "---").join(" | ")} |`, ...body.map(line)].join("\n");
        }
        default: return i >= 0 ? inline([n]) : null;
      }
    }).filter((s): s is string => s !== null).join("\n\n");
  };
  const md = blocks(doc.content);
  // Light escaping keeps the source readable. If it changes the meaning, escape everything that could matter.
  return !strict && !same(toDoc(md).doc, doc) ? toMarkdown(doc, true) : md;
}

/* --- Proof --- */
function canonical(n: Node, top = true): any {
  const kids: any[] = [];
  for (const c of n.content ?? []) {
    if (c.type === "paragraph" && !c.content?.length && (top || n.type === "blockquote" || kids.length)) continue;
    const x = canonical(c, false), prev = kids[kids.length - 1];
    if (x.type === "text" && prev?.type === "text" && JSON.stringify(prev.marks) === JSON.stringify(x.marks)) prev.text += x.text; else kids.push(x);
  }
  if (["paragraph", "heading"].includes(n.type)) {
    // Spaces at the edge of a line, and formatting on spaces alone, do not exist in Markdown.
    if (kids[0]?.type === "text") kids[0].text = kids[0].text.trimStart(); const z = kids[kids.length - 1]; if (z?.type === "text") z.text = z.text.trimEnd();
  }
  const attrs = n.type === "heading" ? n.attrs?.level : n.type === "codeBlock" ? n.attrs?.language || null : n.type === "orderedList" ? (n.attrs?.start ?? 1) : n.type === "taskItem" ? !!n.attrs?.checked : n.type === "wikiLink" ? n.attrs?.title : /^table(Cell|Header)$/.test(n.type) ? n.attrs?.align ?? null : undefined;
  return { type: n.type, attrs, text: n.type === "text" ? (n.text ?? "").replace(/[ \t]*\n[ \t]*/g, "\n") : undefined, marks: n.marks?.map(key).sort() ?? [], content: kids.length ? kids.filter((k) => k.type !== "text" || k.text) : undefined };
}
const same = (a: Node, b: Node) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
/** True when this document comes back identical after being saved as Markdown and opened again. */
export const survives = (doc: Node, md: string) => { const r = toDoc(md); return !r.problems.length && same(r.doc, doc); };
/** Can the rich editor hold this Markdown without losing anything? */
export function lossless(md: string): { ok: boolean; doc: Node; problems: string[] } {
  const { doc, problems } = toDoc(md);
  if (problems.length) return { ok: false, doc, problems };
  return survives(doc, toMarkdown(doc)) ? { ok: true, doc, problems } : { ok: false, doc, problems: ["formatting the visual editor would change"] };
}
/** Titles a note links to with [[double brackets]], ignoring code. */
export function wikiTitles(md: string): string[] {
  const out = new Map<string, string>(); marked.walkTokens(marked.lexer(md), (t) => { if (t.type === "wiki") { const s = String((t as any).title).trim(); if (s) out.set(s.toLowerCase(), s); } }); return [...out.values()];
}
export const lex = (md: string) => marked.lexer(md);
