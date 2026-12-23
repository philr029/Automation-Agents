import { ToolInputError } from "../types";
export type Bytes = Uint8Array<ArrayBuffer>;

export const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
/** Strict UTF-8: null when the bytes are not valid text. */
export function utf8Decode(b: Uint8Array): string | null {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
}
export async function readBytes(f: Blob): Promise<Bytes> {
  try { return new Uint8Array(await f.arrayBuffer()); }
  catch { throw new ToolInputError("The file could not be read. Choose it again."); }
}
/** Text files: honours a byte order mark, then UTF-8, then Windows-1252. */
export function decodeTextBytes(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
export const toHex = (b: Uint8Array, sep = ""): string => Array.from(b, (x) => HEX[x]).join(sep);
export function fromHex(s: string, field = "input"): Bytes {
  const clean = s.replace(/0x|\\x/gi, " ").replace(/[\s:,\-]+/g, "");
  const bad = clean.match(/[^0-9a-f]/i);
  if (bad) throw new ToolInputError(`"${bad[0]}" is not a hexadecimal digit. Use only 0-9 and A-F, with optional spaces, colons or 0x prefixes.`, field);
  if (clean.length % 2) throw new ToolInputError(`There is an odd number of hexadecimal digits (${clean.length}). Each byte needs two, for example 0A rather than A.`, field);
  return Uint8Array.from({ length: clean.length / 2 }, (_, i) => parseInt(clean.slice(i * 2, i * 2 + 2), 16));
}
export function toBase64(b: Uint8Array, urlSafe = false, pad = true): string {
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  let s = btoa(bin);
  if (urlSafe) s = s.replace(/\+/g, "-").replace(/\//g, "_");
  return pad ? s : s.replace(/=+$/, "");
}
export function fromBase64(s: string, field = "input"): Bytes {
  const c = s.replace(/\s+/g, "");
  const bad = c.match(/[^A-Za-z0-9+/_=-]/);
  if (bad) throw new ToolInputError(`"${bad[0]}" is not a Base64 character. Remove it and try again.`, field);
  const body = c.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  if (body.includes("=")) throw new ToolInputError("Padding (=) may only appear at the end. If this is several Base64 values joined together, decode them one at a time.", field);
  if (body.length % 4 === 1) throw new ToolInputError("The Base64 text is incomplete: its length is impossible for valid Base64. Check that the end was not cut off.", field);
  return Uint8Array.from(atob(body + "=".repeat((4 - (body.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
}
export function hexDump(b: Uint8Array, max = 512): string {
  const out: string[] = [];
  for (let i = 0; i < Math.min(b.length, max); i += 16) {
    const row = b.subarray(i, Math.min(i + 16, max));
    out.push(`${i.toString(16).padStart(8, "0")}  ${toHex(row, " ").padEnd(47)}  ${Array.from(row, (x) => (x > 31 && x < 127 ? String.fromCharCode(x) : ".")).join("")}`);
  }
  return out.join("\n");
}
export type Algo = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";
export const digest = async (a: Algo, b: Bytes): Promise<string> => toHex(new Uint8Array(await crypto.subtle.digest(a, b)));

/** MD5 is only here to match hashes in older reports and tools; it is not secure. */
export function md5(b: Uint8Array): string {
  const sh = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  const len = ((b.length + 8) >> 6) * 64 + 64;
  const m = new Uint8Array(len); m.set(b); m[b.length] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(len - 8, (b.length * 8) >>> 0, true); dv.setUint32(len - 4, Math.floor(b.length / 2 ** 29), true);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  const w = new Int32Array(16);
  for (let o = 0; o < len; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4, true);
    let A = a0, X = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (X & C) | (~X & D); g = i; }
      else if (i < 32) { f = (D & X) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { f = X ^ C ^ D; g = (3 * i + 5) & 15; }
      else { f = C ^ (X | ~D); g = (7 * i) & 15; }
      f = (f + A + K[i] + w[g]) | 0;
      const r = sh[(i >> 4) * 4 + (i & 3)];
      A = D; D = C; C = X; X = (X + ((f << r) | (f >>> (32 - r)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + X) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((x, i) => out.setInt32(i * 4, x, true));
  return toHex(new Uint8Array(out.buffer));
}
export function entropy(b: Uint8Array): number {
  if (!b.length) return 0;
  const c = new Float64Array(256);
  for (const x of b) c[x]++;
  let e = 0;
  for (const n of c) if (n) e -= (n / b.length) * Math.log2(n / b.length);
  return Math.abs(e);
}
