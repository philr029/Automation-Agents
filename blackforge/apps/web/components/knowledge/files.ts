/* Import and export. A note leaves as Markdown with a short header, and the same file can be imported again without losing its kind, tags or source. */
export interface Exported { title: string; body: string; kind: string; tags: string[]; source_url: string | null; folder: string | null }
export interface Draft { title: string; body: string; kind?: string; tags?: string[]; source_url?: string; folder?: string }
export const KINDS = ["note", "study", "investigation", "glossary", "command", "resource", "template"];

export const toFile = (a: Pick<Exported, "title" | "body" | "kind" | "tags" | "source_url"> & { folder?: string | null }) =>
  `---\ntitle: ${JSON.stringify(a.title)}\nkind: ${a.kind}\n${a.tags.length ? `tags: ${JSON.stringify(a.tags)}\n` : ""}${a.source_url ? `source: ${JSON.stringify(a.source_url)}\n` : ""}${a.folder ? `folder: ${JSON.stringify(a.folder)}\n` : ""}---\n\n${a.body}${a.body.endsWith("\n") ? "" : "\n"}`;
export const safeName = (s: string) => s.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 120) || "note";

const value = (raw: string): unknown => { const s = raw.trim(); if (/^["[]/.test(s)) { try { return JSON.parse(s); } catch { /* plain YAML below */ } } if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(",").map((x) => x.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean); return s.replace(/^(['"])(.*)\1$/, "$2"); };
/** Reads one Markdown file. Only simple `key: value` headers are understood; anything else stays in the note, untouched. */
export function fromFile(name: string, source: string): Draft {
  let body = source.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n"); const meta: Record<string, unknown> = {}, head = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(body);
  if (head) { const lines = head[1].split("\n").filter((l) => l.trim()); if (lines.every((l) => /^[\w-]+:(\s|$)/.test(l) && !/^(?!title|kind|tags|source|source_url|folder)[\w-]+:/.test(l))) { for (const l of lines) { const i = l.indexOf(":"); meta[l.slice(0, i)] = value(l.slice(i + 1)); } body = body.slice(head[0].length).replace(/^\n+/, "").replace(/\n$/, ""); } }
  const text = (k: string) => (typeof meta[k] === "string" && (meta[k] as string).trim() ? (meta[k] as string).trim() : undefined);
  const h1 = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)/.exec(body); let title = text("title");
  // The first heading becomes the title, because the page already shows it.
  if (!title && h1) { title = h1[1].trim(); body = body.slice(h1[0].length).replace(/^\n+/, ""); }
  title = (title || name.replace(/\.(md|markdown|txt)$/i, "")).slice(0, 300) || "Untitled";
  const tags = Array.isArray(meta.tags) ? meta.tags : typeof meta.tags === "string" ? (meta.tags as string).split(",") : [], kind = text("kind");
  return { title, body, kind: kind && KINDS.includes(kind) ? kind : undefined, tags: tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 30), source_url: text("source") ?? text("source_url"), folder: text("folder") };
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** An uncompressed ZIP. Text files need nothing more, and it saves a dependency. */
export function zip(files: { name: string; text: string }[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), local: Uint8Array[] = [], central: Uint8Array[] = []; let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), shared = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x0800], [4, 0], [6, 0], [8, 0x21]].forEach(([o, v]) => shared.setUint16(o, v, true)); shared.setUint32(10, crc32(data), true); shared.setUint32(14, data.length, true); shared.setUint32(18, data.length, true); shared.setUint16(22, name.length, true);
    const s = new Uint8Array(shared.buffer), l = new Uint8Array([0x50, 0x4b, 3, 4, ...s, ...name]), tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, at, true);
    local.push(l, data); central.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, ...s, ...new Uint8Array(tail.buffer).slice(0, 2), 0, 0, 0, 0, ...new Uint8Array(tail.buffer).slice(6), ...name])); at += l.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  const all = [...local, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((n, c) => n + c.length, 0)); let o = 0; for (const p of all) { out.set(p, o); o += p.length; } return out;
}
/** One file per note, in a directory per folder. Repeated titles get a number instead of overwriting each other. */
export function bundle(items: Exported[]) {
  const used = new Set<string>(); return items.map((a) => { const base = `${a.folder ? `${safeName(a.folder)}/` : ""}${safeName(a.title)}`; let name = `${base}.md`; for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).md`; used.add(name.toLowerCase()); return { name, text: toFile(a) }; });
}
