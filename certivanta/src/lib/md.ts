/** A small, safe Markdown subset. It produces data, never HTML, so nothing in a document can inject markup. */
export type Inline = { t: string; b?: boolean; i?: boolean; code?: boolean; href?: string };
export type MdBlock = { type: "h"; level: 2 | 3 | 4; text: string } | { type: "p"; text: string } | { type: "ul" | "ol"; items: string[] } | { type: "table"; head: string[]; rows: string[][] } | { type: "quote"; text: string };
export function parseMd(src: string): MdBlock[] {
  const out: MdBlock[] = [], lines = src.replace(/\r/g, "").split("\n");
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  for (let i = 0; i < lines.length; ) {
    const l = lines[i]!;
    if (!l.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) { out.push({ type: "h", level: Math.max(2, h[1]!.length) as 2 | 3 | 4, text: h[2]! }); i++; continue; }
    if (l.trim().startsWith("|") && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "")) {
      const head = cells(l), rows: string[][] = []; i += 2;
      while (i < lines.length && lines[i]!.trim().startsWith("|")) rows.push(cells(lines[i++]!));
      out.push({ type: "table", head, rows }); continue;
    }
    const li = /^\s*([-*]|\d+[.)])\s+/;
    if (li.test(l)) {
      const ol = /^\s*\d/.test(l), items: string[] = [];
      while (i < lines.length && (li.test(lines[i]!) || (/^\s{2,}\S/.test(lines[i]!) && items.length))) { const x = lines[i++]!; if (li.test(x)) items.push(x.replace(li, "").replace(/^\[ \]\s*/, "")); else items[items.length - 1] += " " + x.trim(); }
      out.push({ type: ol ? "ol" : "ul", items }); continue;
    }
    if (l.startsWith(">")) { const q: string[] = []; while (lines[i]?.startsWith(">")) q.push(lines[i++]!.replace(/^>\s?/, "")); out.push({ type: "quote", text: q.join(" ") }); continue; }
    const p: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,4}\s|>|\s*([-*]|\d+[.)])\s+|\|)/.test(lines[i]!)) p.push(lines[i++]!.trim());
    if (p.length) out.push({ type: "p", text: p.join(" ") }); else { out.push({ type: "p", text: lines[i++]!.trim() }); }
  }
  return out;
}
export function parseInline(s: string): Inline[] {
  const out: Inline[] = [], re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s][^*]*)\*/g;
  let at = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > at) out.push({ t: s.slice(at, m.index) });
    if (m[1]) out.push({ t: m[1], b: true });
    else if (m[2]) out.push({ t: m[2], code: true });
    else if (m[3]) out.push(/^(https:\/\/|\/(?!\/)|#|mailto:)/.test(m[4]!) ? { t: m[3], href: m[4] } : { t: m[3] });
    else out.push({ t: m[5]!, i: true });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ t: s.slice(at) });
  return out;
}
export const plain = (s: string) => parseInline(s).map((x) => x.t).join("");
