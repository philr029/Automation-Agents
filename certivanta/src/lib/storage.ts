import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { safeEqual, sha256, sign } from "./crypto";
import type { Query } from "./db";
import { UserError } from "./records";
import { MAX_FILE, TOO_BIG } from "./upload-limits";

// Type is decided by content, not by what the browser claims. No HTML, SVG, macros or executables.
const zip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
const has = (b: Uint8Array, s: string) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).includes(s);
const types: Record<string, { mime: string; ok: (b: Uint8Array) => boolean }> = {
  pdf: { mime: "application/pdf", ok: (b) => Buffer.from(b.subarray(0, 5)).toString() === "%PDF-" },
  png: { mime: "image/png", ok: (b) => Buffer.from(b.subarray(1, 4)).toString() === "PNG" },
  jpg: { mime: "image/jpeg", ok: (b) => b[0] === 0xff && b[1] === 0xd8 }, jpeg: { mime: "image/jpeg", ok: (b) => b[0] === 0xff && b[1] === 0xd8 },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ok: (b) => zip(b) && has(b, "word/") && !has(b, "vbaProject") },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ok: (b) => zip(b) && has(b, "xl/") && !has(b, "vbaProject") },
  csv: { mime: "text/csv", ok: isText }, txt: { mime: "text/plain", ok: isText }, md: { mime: "text/markdown", ok: isText },
};
function isText(b: Uint8Array) { try { return !new TextDecoder("utf-8", { fatal: true }).decode(b).includes("\0"); } catch { return false; } }
export const acceptedExtensions = Object.keys(types).map((x) => "." + x).join(",");

const local = () => path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR ?? ".data/storage");
const supa = () => ({ base: `${process.env.SUPABASE_URL}/storage/v1/object/${process.env.SUPABASE_BUCKET ?? "evidence"}`, headers: { authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` } });
const remote = () => process.env.STORAGE_DRIVER === "supabase";
const safeKey = (k: string) => { if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(k)) throw new Error("Bad storage key"); return k; };
export async function putObject(key: string, data: Uint8Array, mime: string) {
  if (remote()) { const r = await fetch(`${supa().base}/${safeKey(key)}`, { method: "POST", headers: { ...supa().headers, "content-type": mime }, body: Buffer.from(data) }); if (!r.ok) throw new Error(`Storage upload failed: ${r.status}`); return; }
  const f = path.join(local(), safeKey(key)); await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, data, { mode: 0o600 });
}
export async function getObject(key: string): Promise<Buffer> {
  if (remote()) { const r = await fetch(`${supa().base}/${safeKey(key)}`, { headers: supa().headers }); if (!r.ok) throw new Error(`Storage read failed: ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
  return readFile(path.join(local(), safeKey(key)));
}
/** For downloads. Hosts limit the size of a buffered response, but not of a streamed one. */
export async function streamObject(key: string): Promise<ReadableStream> {
  if (remote()) { const r = await fetch(`${supa().base}/${safeKey(key)}`, { headers: supa().headers }); if (!r.ok || !r.body) throw new Error(`Storage read failed: ${r.status}`); return r.body; }
  const f = path.join(local(), safeKey(key)); await stat(f); return Readable.toWeb(createReadStream(f)) as ReadableStream;
}
export async function removeObject(key: string) { if (remote()) await fetch(`${supa().base}/${safeKey(key)}`, { method: "DELETE", headers: supa().headers }); else await rm(path.join(local(), safeKey(key)), { force: true }); }

/** Sends bytes to the configured scanner. Without one, files are labelled "not scanned", never "clean". */
async function scan(data: Uint8Array): Promise<"clean" | "rejected" | "not_scanned"> {
  if (has(data, "EICAR-STANDARD-ANTIVIRUS-TEST-FILE")) return "rejected";
  if (!process.env.MALWARE_SCAN_URL) return "not_scanned";
  const r = await fetch(process.env.MALWARE_SCAN_URL, { method: "POST", body: Buffer.from(data), signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new UserError("The file could not be scanned, so it was not saved. Please try again.");
  return (await r.json()).clean === true ? "clean" : "rejected";
}
const extOf = (name: string) => name.split(".").at(-1)!.toLowerCase(), wrongType = () => new UserError("Upload a PDF, Word, Excel, image, CSV or text file. The contents must match the file type.");
/** Refuses the wrong kind of file by name, before anything large is sent. The contents are still checked when it is stored. */
export const checkName = (name: string) => { if (!Object.hasOwn(types, extOf(name))) throw wrongType(); };
export async function storeFile(q: Query, orgId: string, userId: string, file: File) {
  if (!file.size) throw new UserError("That file is empty.");
  if (file.size > MAX_FILE) throw new UserError(TOO_BIG);
  checkName(file.name); const ext = extOf(file.name), t = types[ext]!, data = new Uint8Array(await file.arrayBuffer());
  if (!t.ok(data)) throw wrongType();
  const status = await scan(data);
  if (status === "rejected") throw new UserError("That file was rejected by the malware check and has not been saved.");
  const key = `${orgId}/${randomUUID()}`, name = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(-150);
  const text = ["txt", "md", "csv"].includes(ext) ? new TextDecoder().decode(data).slice(0, 200_000) : null;
  await putObject(key, data, t.mime);
  try {
    return (await q<{ id: string; name: string }>("insert into files (org_id, name, mime, size, sha256, storage_key, scan_status, text_content, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id, name", [orgId, name, t.mime, data.length, sha256(data), key, status, text, userId]))[0]!;
  } catch (e) { await removeObject(key); throw e; }
}
/** Links expire after five minutes and only work for the signed-in user they were made for. RLS is checked again on download. */
export function signedFileUrl(fileId: string, userId: string) { const exp = Math.floor(Date.now() / 1000) + 300; return `/api/files/${fileId}?exp=${exp}&sig=${sign("file", `${fileId}.${userId}.${exp}`)}`; }
export const checkFileSig = (fileId: string, userId: string, exp: string, sig: string) => Number(exp) * 1000 > Date.now() && safeEqual(sig, sign("file", `${fileId}.${userId}.${exp}`));
