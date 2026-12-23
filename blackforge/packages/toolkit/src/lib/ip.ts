import { ToolInputError } from "../types";
export type V = 4 | 6;
export interface Addr { v: V; n: bigint; zone?: string }
export interface Net { v: V; start: bigint; end: bigint; prefix: number; host: bigint }
export const bits = (v: V) => (v === 4 ? 32 : 128);

export function parse4(s: string): bigint | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  let n = 0n;
  for (const o of m.slice(1)) { if ((o.length > 1 && o[0] === "0") || +o > 255) return null; n = (n << 8n) | BigInt(o); }
  return n;
}
export function parse6(s: string): bigint | null {
  if (!/^[0-9a-f:.]+$/i.test(s) || !s.includes(":")) return null;
  const tail = s.slice(s.lastIndexOf(":") + 1);
  if (tail.includes(".")) {
    const q = parse4(tail); if (q === null) return null;
    s = s.slice(0, s.length - tail.length) + (q >> 16n).toString(16) + ":" + (q & 0xffffn).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const g = halves.map((h) => (h === "" ? [] : h.split(":")));
  if (g.flat().some((x) => !/^[0-9a-f]{1,4}$/i.test(x))) return null;
  const total = g.flat().length;
  if (halves.length === 1 ? total !== 8 : total > 7) return null;
  const all = halves.length === 1 ? g[0] : [...g[0], ...Array(8 - total).fill("0"), ...g[1]];
  return all.reduce((n: bigint, x: string) => (n << 16n) | BigInt("0x" + x), 0n);
}
export function parseIp(raw: string): Addr | null {
  const s = raw.trim(), a = parse4(s);
  if (a !== null) return { v: 4, n: a };
  const [addr, zone, extra] = s.replace(/^\[(.*)\]$/, "$1").split("%");
  if (extra !== undefined || zone === "") return null;
  const b = parse6(addr);
  return b === null ? null : { v: 6, n: b, ...(zone ? { zone } : {}) };
}
export const fmt4 = (n: bigint) => [24n, 16n, 8n, 0n].map((x) => (n >> x) & 255n).join(".");
const groups = (n: bigint) => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - i * 16)) & 0xffffn));
export const expand6 = (n: bigint) => groups(n).map((g) => g.toString(16).padStart(4, "0")).join(":");
/** RFC 5952 canonical text. */
export function fmt6(n: bigint): string {
  if (n >> 32n === 0xffffn) return "::ffff:" + fmt4(n & 0xffffffffn);
  const g = groups(n);
  let bs = -1, bl = 1;
  for (let i = 0; i < 8; ) { let j = i; while (j < 8 && g[j] === 0) j++; if (j - i > bl) { bs = i; bl = j - i; } i = Math.max(j, i + 1); }
  const h = g.map((x) => x.toString(16));
  return bs < 0 ? h.join(":") : h.slice(0, bs).join(":") + "::" + h.slice(bs + bl).join(":");
}
export const fmt = (v: V, n: bigint) => (v === 4 ? fmt4(n) : fmt6(n));
export function maskToPrefix(m: bigint): number | null {
  const inv = m ^ 0xffffffffn;
  return (inv & (inv + 1n)) === 0n ? 32 - (inv === 0n ? 0 : inv.toString(2).length) : null;
}
export const prefixMask = (v: V, p: number) => ((1n << BigInt(p)) - 1n) << BigInt(bits(v) - p);
export function makeNet(v: V, host: bigint, prefix: number): Net {
  const start = host & prefixMask(v, prefix);
  return { v, start, prefix, host, end: start + (1n << BigInt(bits(v) - prefix)) - 1n };
}
/** Accepts 192.0.2.0/24, 192.0.2.0/255.255.255.0, "192.0.2.0 255.255.255.0", or a bare address. */
export function parseNet(raw: string, field?: string): Net {
  const s = raw.trim(), [a, p, extra] = s.split(/\s*\/\s*|\s+/);
  const ip = parseIp(a);
  if (!ip || extra !== undefined) throw new ToolInputError(`"${s}" is not a valid network. Use a form such as 192.0.2.0/24 or 2001:db8::/32.`, field);
  let prefix = bits(ip.v);
  if (p !== undefined) {
    if (/^\d{1,3}$/.test(p)) prefix = +p;
    else { const m = ip.v === 4 ? parse4(p) : null, q = m === null ? null : maskToPrefix(m); if (q === null) throw new ToolInputError(`"${p}" is not a valid prefix length or subnet mask.`, field); prefix = q; }
    if (prefix > bits(ip.v)) throw new ToolInputError(`/${p} is too long. IPv${ip.v} prefixes run from /0 to /${bits(ip.v)}.`, field);
  }
  return makeNet(ip.v, ip.n, prefix);
}
export const fmtNet = (n: Net) => `${fmt(n.v, n.start)}/${n.prefix}`;
export function rangeToNets(v: V, a: bigint, b: bigint): Net[] {
  const out: Net[] = [];
  while (a <= b) {
    let size = a === 0n ? BigInt(bits(v)) : BigInt((a & -a).toString(2).length - 1);
    while (a + (1n << size) - 1n > b) size--;
    out.push(makeNet(v, a, bits(v) - Number(size)));
    a += 1n << size;
  }
  return out;
}
export function aggregate(nets: { v: V; start: bigint; end: bigint }[]): Net[] {
  const out: Net[] = [];
  for (const v of [4, 6] as V[]) {
    const r = nets.filter((n) => n.v === v).sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0));
    let cur: { a: bigint; b: bigint } | null = null;
    for (const n of r) {
      if (cur && n.start <= cur.b + 1n) { if (n.end > cur.b) cur.b = n.end; }
      else { if (cur) out.push(...rangeToNets(v, cur.a, cur.b)); cur = { a: n.start, b: n.end }; }
    }
    if (cur) out.push(...rangeToNets(v, cur.a, cur.b));
  }
  return out;
}
/** Special-purpose ranges from the IANA registries; the most specific match wins. */
const SPECIAL: [string, string, string][] = [
  ["0.0.0.0/8", "This network", "RFC 791"], ["10.0.0.0/8", "Private", "RFC 1918"], ["100.64.0.0/10", "Carrier-grade NAT", "RFC 6598"],
  ["127.0.0.0/8", "Loopback", "RFC 1122"], ["169.254.0.0/16", "Link-local", "RFC 3927"], ["172.16.0.0/12", "Private", "RFC 1918"],
  ["192.0.0.0/24", "IETF protocol assignments", "RFC 6890"], ["192.0.2.0/24", "Documentation", "RFC 5737"], ["192.88.99.0/24", "Deprecated 6to4 relay", "RFC 7526"],
  ["192.168.0.0/16", "Private", "RFC 1918"], ["198.18.0.0/15", "Benchmarking", "RFC 2544"], ["198.51.100.0/24", "Documentation", "RFC 5737"],
  ["203.0.113.0/24", "Documentation", "RFC 5737"], ["224.0.0.0/4", "Multicast", "RFC 5771"], ["240.0.0.0/4", "Reserved", "RFC 1112"], ["255.255.255.255/32", "Limited broadcast", "RFC 919"],
  ["::/128", "Unspecified", "RFC 4291"], ["::1/128", "Loopback", "RFC 4291"], ["::ffff:0:0/96", "IPv4-mapped", "RFC 4291"], ["64:ff9b::/96", "NAT64", "RFC 6052"],
  ["64:ff9b:1::/48", "Local-use NAT64", "RFC 8215"], ["100::/64", "Discard only", "RFC 6666"], ["2001::/23", "IETF protocol assignments", "RFC 2928"], ["2001::/32", "Teredo", "RFC 4380"], ["2001:db8::/32", "Documentation", "RFC 3849"],
  ["3fff::/20", "Documentation", "RFC 9637"], ["2002::/16", "6to4", "RFC 3056"], ["fc00::/7", "Unique local (private)", "RFC 4193"], ["fe80::/10", "Link-local", "RFC 4291"], ["ff00::/8", "Multicast", "RFC 4291"],
  ["2000::/3", "Global unicast", "RFC 4291"],
];
let special: { net: Net; name: string; rfc: string }[] | null = null;
export function classify(v: V, n: bigint): { name: string; rfc: string; isPublic: boolean } {
  special ??= SPECIAL.map(([c, name, rfc]) => ({ net: parseNet(c), name, rfc })).sort((a, b) => b.net.prefix - a.net.prefix);
  const m = special.find((s) => s.net.v === v && n >= s.net.start && n <= s.net.end);
  if (!m) return v === 4 ? { name: "Public", rfc: "", isPublic: true } : { name: "Unassigned or reserved", rfc: "RFC 4291", isPublic: false };
  return { name: m.name, rfc: m.rfc, isPublic: m.name === "Global unicast" };
}
export function eui64(mac: Uint8Array): bigint {
  const b = [mac[0] ^ 2, mac[1], mac[2], 0xff, 0xfe, mac[3], mac[4], mac[5]];
  return b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
}
export function parseMac(s: string): Uint8Array | null {
  const t = s.trim();
  if (!/^(?:[0-9a-f]{12}|[0-9a-f]{1,2}([:-])(?:[0-9a-f]{1,2}\1){4}[0-9a-f]{1,2}|[0-9a-f]{4}([.-])[0-9a-f]{4}\2[0-9a-f]{4})$/i.test(t)) return null;
  const parts = t.split(/[:-]/);
  const h = parts.length === 6 ? parts.map((x) => x.padStart(2, "0")).join("") : t.replace(/[.\-]/g, "");
  return Uint8Array.from({ length: 6 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
}
