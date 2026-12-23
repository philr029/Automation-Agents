import { decodeTextBytes, fromBase64 } from "./bytes";
export interface Header { name: string; value: string }
/** Unfolds headers and stops at the first blank line. */
export function parseEmailHeaders(s: string): Header[] {
  const out: Header[] = [];
  for (const l of s.replace(/^\s*\n/, "").split(/\r\n|\r|\n/)) {
    if (!l.trim()) { if (out.length) break; continue; }
    if (/^[ \t]/.test(l) && out.length) { out[out.length - 1].value += " " + l.trim(); continue; }
    const m = /^([!-9;-~]+)\s*:\s?(.*)$/.exec(l); if (m) out.push({ name: m[1], value: m[2].trim() });
  }
  return out;
}
/** RFC 2047 encoded words. */
export const decodeWords = (s: string) => s.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, "$1").replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (all, cs: string, enc: string, t: string) => {
  try {
    const b = enc.toLowerCase() === "b" ? fromBase64(t) : Uint8Array.from(t.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), (c) => c.charCodeAt(0));
    return /^utf-?8$/i.test(cs) ? decodeTextBytes(b) : new TextDecoder(cs).decode(b);
  } catch { return all; }
});
export function mailbox(v: string): { name: string; addr: string; domain: string } {
  const s = decodeWords(v), a = /<([^<>]*)>\s*$/.exec(s), addr = (a ? a[1] : (/[^\s<>",;]+@[^\s<>",;]+/.exec(s)?.[0] ?? "")).trim();
  return { name: a ? s.slice(0, a.index).trim().replace(/^"|"$/g, "") : "", addr, domain: addr.split("@")[1]?.toLowerCase() ?? "" };
}
/** Same organisation, judged by name only: equal, or one is a subdomain of the other. */
export const aligned = (a: string, b: string) => a === b || (!!a && !!b && (a.endsWith("." + b) || b.endsWith("." + a)));
