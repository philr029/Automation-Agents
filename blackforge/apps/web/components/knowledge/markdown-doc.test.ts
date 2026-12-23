import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lossless, survives, toDoc, toMarkdown, wikiTitles, type Node } from "./markdown-doc";

const trip = (md: string) => toMarkdown(toDoc(md).doc);
describe("Markdown survives the visual editor", () => {
  it.each([
    "See [[Kerberos basics]] and [[A_b_c]].", "```bash\nif [[ -f x ]]; then\n  echo \"a\"\nfi\n```", "````md\n```\nx\n```\n````", "- a\n  - b\n    - c\n- d\n\nThen\n\n1. one\n2. two\n   - x", "3. three\n4. four",
    "- [ ] todo\n- [x] done\n  - [ ] sub", "| A | B |\n| --- | :-: |\n| `x` | a \\| b |\n| **b** | [l](https://e.com) |", "**b** *i* ~~s~~ `c` [l](https://e.com \"t\") https://e.com a@example.com", "snake_case_word, 2 * 3 * 4, a < b & c > d, C:\\Users\\bob, [ERROR] x, in~ y",
    "\\# not a heading\n\n1\\. not a list\n\n\\- nor this", "line one\\\nline two\nsoft wrap", "> q1\n>\n> - li\n>\n> > nested", "a\n\n---\n\nb", "use ``a ` b`` ok", "# H1\n\n## H2 `c`\n\n#### C#", "1. step\n\n   ```sh\n   ls\n     x\n   ```\n\n   more\n\n2. next", "- a\n\n* b", "**bold *both* and `code`**",
  ])("exactly: %s", (md) => { expect(lossless(md)).toMatchObject({ ok: true }); expect(trip(md)).toBe(md); });
  it.each(["<https://e.com>", "[a][1]\n\n[1]: https://e.com", "__b__ and _i_", "&lt;script&gt; AT&T &amp;amp;", "\\[a\\](b) \\*x\\* \\~~y\\~~", "+ a\n+ b", "Setext\n===\n\nx", "    indented code", "a\n\n\n\nb", "***x***", "1) a\n2) b", ""])("in meaning: %s", (md) => { const r = lossless(md); expect(r.problems).toEqual([]); expect(r.ok).toBe(true); expect(trip(trip(md))).toBe(trip(md)); });
  it.each([["text <b>bold</b>", "HTML"], ["<div>x</div>", "HTML"], ["![alt](https://evil.example/x.png)", "images"], ["- [ ] a\n- b", "lists that mix checkboxes with ordinary items"], ["x[^1]\n\n[^1]: note", "links to unsupported addresses"], ["[x](javascript:alert(1))", "links to unsupported addresses"]])("refuses %s", (md, why) => { expect(lossless(md)).toMatchObject({ ok: false, problems: [why] }); });
  it("holds every lesson in the Academy", () => { const dir = join(import.meta.dirname, "../../../../packages/content/paths"); let n = 0; for (const f of readdirSync(dir)) for (const l of JSON.parse(readFileSync(join(dir, f), "utf8")).lessons) { expect([f, l.slug, lossless(l.body).ok]).toEqual([f, l.slug, true]); n++; } expect(n).toBeGreaterThan(50); });
  it("escapes text typed into the editor", () => {
    const p = (...t: Node[]): Node => ({ type: "doc", content: [{ type: "paragraph", content: t }] }), text = (s: string, ...m: string[]): Node => ({ type: "text", text: s, marks: m.map((type) => ({ type })) });
    for (const s of ["# x", "- x", "1. x", "> x", "| a | b |\n|---|---|", "*x*", "_x_", "`x`", "<b>x</b>", "&lt;", "[a](b)", "[[x]]", "~~x~~", "---", "===", "https://e.com", "www.e.com", "a@b.com", "\\", "![x](y)", "[ ] x", "```"]) { const d = p(text(s)); expect([s, survives(d, toMarkdown(d))]).toEqual([s, true]); }
    const d = p(text("a "), text("bold ", "bold"), text("both", "bold", "italic"), text(" end")); expect(toMarkdown(d)).toBe("a **bold *both*** end"); expect(survives(d, toMarkdown(d))).toBe(true);
  });
  it("finds wiki links outside code", () => expect(wikiTitles("[[A]] `[[b]]` [[a]] [[C d]]\n\n```\n[[e]]\n```")).toEqual(["a", "C d"]));
});
