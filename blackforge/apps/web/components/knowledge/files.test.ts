import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { diffLines, hunks } from "./diff";
import { bundle, fromFile, toFile, zip } from "./files";

describe("files", () => {
  const a = { title: 'Say "hi": [x]', body: "# One\n\ntext ü", kind: "command", tags: ["a, b", "c"], source_url: "https://e.com", folder: "Run/books" };
  it("imports what it exports", () => expect(fromFile("x.md", toFile(a))).toEqual({ ...a }));
  it("reads ordinary Markdown", () => {
    expect(fromFile("notes.md", "\ufeff# Title\r\n\r\nBody\r\n")).toMatchObject({ title: "Title", body: "Body\n" }); expect(fromFile("My note.markdown", "plain")).toMatchObject({ title: "My note", body: "plain" });
    expect(fromFile("x.md", "---\ntitle: T\ntags: [one, two]\nkind: nonsense\n---\nB")).toMatchObject({ title: "T", tags: ["one", "two"], kind: undefined, body: "B" });
    const odd = "---\ntitle: T\nauthors:\n  - me\n---\nB"; expect(fromFile("x.md", odd).body).toBe(odd);
  });
  it("writes a ZIP other tools accept", () => {
    const dir = mkdtempSync(join(tmpdir(), "bf-zip-")), f = join(dir, "x.zip"); writeFileSync(f, zip(bundle([a, a])));
    const out = JSON.parse(execFileSync("python3", ["-I", "-c", "import zipfile,json,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps({n:z.read(n).decode() for n in z.namelist()}))", f], { encoding: "utf8" }));
    expect(Object.keys(out)).toEqual(['Run-books/Say -hi- [x].md', 'Run-books/Say -hi- [x] (2).md']); expect(Object.values(out)[0]).toBe(toFile(a)); expect(readFileSync(f).length).toBeGreaterThan(100);
  });
});
describe("diff", () => {
  const apply = (l: ReturnType<typeof diffLines>, op: string) => l.filter((x) => x.op !== op).map((x) => x.text).join("\n");
  it.each([["a\nb\nc", "a\nx\nc"], ["", "a"], ["a\nb", ""], ["a\nb\nc\nd\ne", "b\nc\nz\ne\nf"], ["x", "x"], ["1\n2\n3", "3\n2\n1"]])("rebuilds both sides", (a, b) => { const d = diffLines(a, b); expect(apply(d, "add")).toBe(a); expect(apply(d, "del")).toBe(b); });
  it("finds the smallest change and folds the rest", () => { const a = Array.from({ length: 50 }, (_, i) => `l${i}`), b = [...a]; b.splice(25, 1, "new"); const d = diffLines(a.join("\n"), b.join("\n")); expect(d.filter((l) => l.op !== "same").map((l) => l.op)).toEqual(["del", "add"]); expect(hunks(d)[0]).toEqual({ skip: 22 }); });
  it("rebuilds random texts", () => { let s = 7; const r = (n: number) => (s = (s * 16807) % 2147483647) % n; for (let k = 0; k < 200; k++) { const g = () => Array.from({ length: r(12) }, () => "abcd"[r(4)]).join("\n"), a = g(), b = g(), d = diffLines(a, b); expect(apply(d, "add")).toBe(a); expect(apply(d, "del")).toBe(b); } });
});
