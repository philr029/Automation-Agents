import { ToolInputError } from "../types";
import { fmt4, fmt6 } from "./ip";
import { inc } from "./util";
/** Bounds-checked reader for classic pcap (both byte orders, µs and ns) and pcapng. */
export interface Packet { time: number | null; len: number; cap: number; link: number; data: Uint8Array }
export function readCapture(b: Uint8Array, max: number): { format: string; packets: Packet[]; truncated: boolean; damaged: string | null } {
  if (b.length < 24) throw new ToolInputError("The file is too short to be a packet capture.", "file");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), magic = dv.getUint32(0, false);
  const packets: Packet[] = []; let truncated = false, damaged: string | null = null;
  const kind = ({ 0xa1b2c3d4: [false, 1e3], 0xd4c3b2a1: [true, 1e3], 0xa1b23c4d: [false, 1e6], 0x4d3cb2a1: [true, 1e6] } as Record<number, [boolean, number]>)[magic];
  if (kind) {
    const [le, div] = kind, link = dv.getUint32(20, le) & 0x0fffffff; let o = 24;
    while (o < b.length) {
      if (o + 16 > b.length) { damaged = "The last packet record is incomplete."; break; }
      if (packets.length >= max) { truncated = true; break; }
      const cap = dv.getUint32(o + 8, le), len = dv.getUint32(o + 12, le);
      if (cap > b.length - o - 16) { damaged = `Packet ${packets.length + 1} claims more data than the file holds.`; break; }
      packets.push({ time: dv.getUint32(o, le) * 1000 + dv.getUint32(o + 4, le) / div, len, cap, link, data: b.subarray(o + 16, o + 16 + cap) });
      o += 16 + cap;
    }
    return { format: `pcap (${le ? "little" : "big"}-endian, ${div === 1e3 ? "micro" : "nano"}second times)`, packets, truncated, damaged };
  }
  if (magic !== 0x0a0d0d0a) throw new ToolInputError("This is not a pcap or pcapng file. If it came from another program, export it again as pcap.", "file");
  let o = 0, le = true, ifs: { link: number; perMs: number; snap: number }[] = [];
  while (o + 12 <= b.length) {
    if (dv.getUint32(o, false) === 0x0a0d0d0a) {
      const bom = dv.getUint32(o + 8, false); if (bom === 0x4d3c2b1a) le = true; else if (bom === 0x1a2b3c4d) le = false; else { damaged = "A section header is damaged."; break; }
      ifs = [];
    }
    const type = dv.getUint32(o, le), size = dv.getUint32(o + 4, le);
    if (size < 12 || size % 4 || size > b.length - o) { damaged = "A block has an impossible length, so reading stopped there."; break; }
    const end = o + size - 4;
    if (type === 1 && size >= 20) {
      let perMs = 1e3, p = o + 16;
      while (p + 4 <= end) { const code = dv.getUint16(p, le), l = dv.getUint16(p + 2, le); if (code === 0 || p + 4 + l > end) break; if (code === 9 && l >= 1) { const r = b[p + 4]; perMs = (r & 0x80 ? 2 ** (r & 0x7f) : 10 ** r) / 1000; } p += 4 + ((l + 3) & ~3); }
      ifs.push({ link: dv.getUint16(o + 8, le), perMs, snap: dv.getUint32(o + 12, le) });
    } else if ((type === 6 && size >= 32) || (type === 3 && size >= 16)) {
      if (packets.length >= max) { truncated = true; break; }
      const epb = type === 6, itf = ifs[epb ? dv.getUint32(o + 8, le) : 0], at = o + (epb ? 28 : 12);
      if (!itf) { damaged = "A packet refers to an unknown interface."; break; }
      const len = dv.getUint32(o + (epb ? 24 : 8), le), cap = epb ? dv.getUint32(o + 20, le) : Math.min(len, itf.snap || len, end - at);
      if (cap > end - at) { damaged = `Packet ${packets.length + 1} claims more data than its block holds.`; break; }
      packets.push({ time: epb ? (dv.getUint32(o + 12, le) * 2 ** 32 + dv.getUint32(o + 16, le)) / itf.perMs : null, len, cap, link: itf.link, data: b.subarray(at, at + cap) });
    }
    o += size;
  }
  if (!damaged && !truncated && o < b.length) damaged = "The file ends in the middle of a block.";
  return { format: "pcapng", packets, truncated, damaged };
}
const big = (b: Uint8Array) => b.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
export interface Info { proto: string; src?: string; dst?: string; sport?: number; dport?: number; flags?: number; vlan?: number; dns?: { name: string; type: number; response: boolean; rcode: number }; arp?: string }
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
export function dissect(link: number, b: Uint8Array): Info {
  let et = 0, o = 0; const out: Info = { proto: "Other" };
  if (link === 1) { if (b.length < 14) return { proto: "Malformed" }; et = u16(b, 12); o = 14; }
  else if (link === 113) { if (b.length < 16) return { proto: "Malformed" }; et = u16(b, 14); o = 16; }
  else if (link === 276) { if (b.length < 20) return { proto: "Malformed" }; et = u16(b, 0); o = 20; }
  else if (link === 0 || link === 108) { if (b.length < 5) return { proto: "Malformed" }; o = 4; et = b[4] >> 4 === 6 ? 0x86dd : 0x800; }
  else if (link === 101 || link === 12 || link === 14 || link === 228 || link === 229) { if (!b.length) return { proto: "Malformed" }; et = b[0] >> 4 === 6 ? 0x86dd : 0x800; }
  else return { proto: `Link type ${link}` };
  for (let k = 0; k < 4 && (et === 0x8100 || et === 0x88a8 || et === 0x9100); k++) { if (b.length < o + 4) return { proto: "Malformed" }; out.vlan ??= u16(b, o) & 0xfff; et = u16(b, o + 2); o += 4; }
  if (et === 0x806) {
    if (b.length < o + 28) return { ...out, proto: "Malformed" };
    const s = fmt4(big(b.subarray(o + 14, o + 18))), d = fmt4(big(b.subarray(o + 24, o + 28)));
    return { ...out, proto: "ARP", src: s, dst: d, arp: u16(b, o + 6) === 1 ? "request" : "reply" };
  }
  let p: number, end = b.length, frag = false;
  if (et === 0x800) {
    if (b.length < o + 20 || b[o] >> 4 !== 4) return { ...out, proto: "Malformed" };
    const ihl = (b[o] & 15) * 4, tot = u16(b, o + 2); if (ihl < 20 || b.length < o + ihl) return { ...out, proto: "Malformed" };
    out.src = fmt4(big(b.subarray(o + 12, o + 16))); out.dst = fmt4(big(b.subarray(o + 16, o + 20))); p = b[o + 9]; frag = (u16(b, o + 6) & 0x1fff) !== 0;
    if (tot >= ihl) end = Math.min(end, o + tot); o += ihl;
  } else if (et === 0x86dd) {
    if (b.length < o + 40 || b[o] >> 4 !== 6) return { ...out, proto: "Malformed" };
    out.src = fmt6(big(b.subarray(o + 8, o + 24))); out.dst = fmt6(big(b.subarray(o + 24, o + 40))); p = b[o + 6]; const pl = u16(b, o + 4); o += 40; if (pl) end = Math.min(end, o + pl);
    for (let k = 0; k < 8 && [0, 43, 44, 60, 51].includes(p); k++) { if (end < o + 8) return { ...out, proto: "IPv6" }; if (p === 44 && (u16(b, o + 2) & 0xfff8) !== 0) frag = true; const n = b[o]; o += p === 44 ? 8 : p === 51 ? (b[o + 1] + 2) * 4 : (b[o + 1] + 1) * 8; p = n; }
  } else return { ...out, proto: ({ 0x88cc: "LLDP", 0x888e: "802.1X", 0x8863: "PPPoE", 0x8864: "PPPoE" } as Record<number, string>)[et] ?? (link === 1 && et < 1536 ? "802.3 (STP or similar)" : `EtherType 0x${et.toString(16)}`) };
  out.proto = ({ 1: "ICMP", 2: "IGMP", 6: "TCP", 17: "UDP", 47: "GRE", 50: "ESP", 58: "ICMPv6", 89: "OSPF", 132: "SCTP" } as Record<number, string>)[p] ?? `IP protocol ${p}`;
  if ((p === 6 || p === 17 || p === 132) && !frag && end >= o + 4) {
    out.sport = u16(b, o); out.dport = u16(b, o + 2);
    if (p === 6 && end >= o + 14) out.flags = b[o + 13];
    if (p === 17 && (out.sport === 53 || out.dport === 53)) out.dns = readDns(b.subarray(o + 8, end));
  }
  return out;
}
function readDns(b: Uint8Array): Info["dns"] {
  if (b.length < 17 || u16(b, 4) < 1) return undefined;
  let o = 12, name = "";
  for (let k = 0; k < 128; k++) {
    if (o >= b.length) return undefined; const l = b[o++]; if (!l) break; if (l > 63 || o + l > b.length || name.length > 253) return undefined;
    name += (name ? "." : "") + String.fromCharCode(...b.subarray(o, o + l)).replace(/[^\x21-\x7e]/g, "?"); o += l;
  }
  if (o + 4 > b.length) return undefined;
  return { name: name || ".", type: u16(b, o), response: (b[2] & 0x80) !== 0, rcode: b[3] & 15 };
}
export const DNS_TYPE: Record<number, string> = { 1: "A", 2: "NS", 5: "CNAME", 6: "SOA", 12: "PTR", 15: "MX", 16: "TXT", 28: "AAAA", 33: "SRV", 43: "DS", 48: "DNSKEY", 64: "SVCB", 65: "HTTPS", 252: "AXFR", 255: "ANY" };
export function summarise(pk: Packet[]) {
  const protos = new Map<string, number>(), hosts = new Map<string, { out: number; in: number; pk: number }>(), conv = new Map<string, { a: string; b: string; proto: string; port: number | null; pk: number; bytes: number; first: number | null; last: number | null }>();
  const ports = new Map<number, number>(), dns = new Map<string, { type: string; n: number; nx: number }>(), syn = new Map<string, Set<string>>(), vlans = new Set<number>(); let bytes = 0, lo = Infinity, hi = -Infinity, malformed = 0;
  const times: number[] = [];
  for (const p of pk) {
    const i = dissect(p.link, p.data); bytes += p.len; if (p.time !== null) { times.push(p.time); if (p.time < lo) lo = p.time; if (p.time > hi) hi = p.time; }
    inc(protos, i.proto); if (i.proto === "Malformed") malformed++; if (i.vlan !== undefined) vlans.add(i.vlan);
    if (!i.src || !i.dst) continue;
    const h = (k: string) => hosts.get(k) ?? hosts.set(k, { out: 0, in: 0, pk: 0 }).get(k)!; const s = h(i.src), d = h(i.dst); s.out += p.len; d.in += p.len; s.pk++; if (s !== d) d.pk++;
    let port: number | null = null;
    if (i.sport !== undefined && i.dport !== undefined) {
      // The server side is the SYN target, or else the lower port.
      port = i.flags !== undefined && (i.flags & 0x12) === 2 ? i.dport : i.flags !== undefined && (i.flags & 0x12) === 0x12 ? i.sport : Math.min(i.sport, i.dport); inc(ports, port);
      if (i.flags !== undefined && (i.flags & 0x12) === 2) (syn.get(i.src) ?? syn.set(i.src, new Set()).get(i.src)!).add(`${i.dst}|${i.dport}`);
    }
    const [a, b] = i.src < i.dst ? [i.src, i.dst] : [i.dst, i.src], key = `${a}|${b}|${i.proto}|${port}`; const c = conv.get(key) ?? conv.set(key, { a, b, proto: i.proto, port, pk: 0, bytes: 0, first: p.time, last: p.time }).get(key)!; c.pk++; c.bytes += p.len; c.last = p.time;
    if (i.dns) { const t = DNS_TYPE[i.dns.type] ?? `TYPE${i.dns.type}`, k = `${i.dns.name.toLowerCase()}|${t}`; const q = dns.get(k) ?? dns.set(k, { type: t, n: 0, nx: 0 }).get(k)!; if (!i.dns.response) q.n++; else if (i.dns.rcode === 3) q.nx++; }
  }
  return { protos, hosts, conv, ports, dns, syn, vlans, bytes, times, lo, hi, malformed };
}
