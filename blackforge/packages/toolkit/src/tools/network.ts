import { ToolInputError, type Block, type Cell, type ToolResult, type Values } from "../types";
import { toHex } from "../lib/bytes";
import { csvRecords, parseCsv, pick } from "../lib/csv";
import { aggregate, classify, eui64, expand6, fmt, fmt4, fmt6, fmtNet, makeNet, parseIp, parseMac, parseNet, prefixMask, rangeToNets, type Net, type V } from "../lib/ip";
import { PORTS, RISKY } from "../lib/ports";
import { B, N, S, bars, check, checks, clip, duration0, inc, isObj, kv, lines, notice, plural, str, table, text, textInput, type Check } from "../lib/util";
type Run = (v: Values) => ToolResult | Promise<ToolResult>;
const big = (n: bigint) => n.toLocaleString("en-GB");
const v4mask = (p: number) => fmt4(prefixMask(4, p));

const subnet: Run = (v) => {
  const n = parseNet(S(v, "input"), "input");
  if (n.v !== 4) throw new ToolInputError("This is an IPv6 network. Use the IPv6 inspector or CIDR calculator instead.", "input");
  const range = (x: Net): [string, string, bigint] => (x.prefix >= 31 ? [fmt4(x.start), fmt4(x.end), x.end - x.start + 1n] : [fmt4(x.start + 1n), fmt4(x.end - 1n), x.end - x.start - 1n]);
  const [a, b, hosts] = range(n), c = classify(4, n.start);
  const blocks: Block[] = [kv("Network", [["Network", fmtNet(n)], ["Subnet mask", v4mask(n.prefix)], ["Wildcard mask", fmt4(prefixMask(4, n.prefix) ^ 0xffffffffn)], ["Network address", fmt4(n.start)], ["Broadcast address", n.prefix >= 31 ? "None" : fmt4(n.end), n.prefix === 31 ? "A /31 is a point-to-point link (RFC 3021)" : undefined], ["First usable host", a], ["Last usable host", b], ["Usable hosts", big(hosts)], ["Total addresses", big(n.end - n.start + 1n)], ["Address type", c.name, c.rfc || undefined]]),
    text("Mask in binary", v4mask(n.prefix).split(".").map((o) => (+o).toString(2).padStart(8, "0")).join("."))];
  if (n.host !== n.start) blocks.push(notice("info", `${fmt4(n.host)} is ${n.host === n.end && n.prefix < 31 ? "the broadcast address" : "a host address"} inside this network`));
  const split = N(v, "split");
  if (split !== null) {
    if (split < n.prefix) throw new ToolInputError(`To split a /${n.prefix}, enter a prefix from ${n.prefix} to 32.`, "split");
    const count = 2 ** (split - n.prefix), shown = Math.min(count, 1024), step = 1n << BigInt(32 - split);
    blocks.push(...table(`Subnets (/${split})`, ["#", "Network", "First host", "Last host", "Broadcast", "Usable hosts"], Array.from({ length: shown }, (_, i) => { const s = makeNet(4, n.start + BigInt(i) * step, split), [x, y, h] = range(s); return [i + 1, fmtNet(s), x, y, split >= 31 ? null : fmt4(s.end), Number(h)]; }), { filename: "subnets.csv", numeric: [0, 5] }, 1024));
    if (count > shown) blocks.push(notice("info", `Showing the first 1,024 of ${count.toLocaleString("en-GB")} subnets`));
  }
  return { blocks };
};
const macText = (b: Uint8Array) => toHex(b, ":").toUpperCase();
const ipv6: Run = (v) => {
  const raw = S(v, "input").trim(), [addr, pfx, extra] = raw.split("/");
  const ip = parseIp(addr);
  if (!ip || ip.v !== 6 || extra !== undefined) throw new ToolInputError(parseIp(addr)?.v === 4 ? "This is an IPv4 address. Use the IPv4 subnet calculator." : `"${clip(raw, 60)}" is not a valid IPv6 address. It needs eight groups of hexadecimal digits, with :: used at most once.`, "input");
  if (pfx !== undefined && (!/^\d{1,3}$/.test(pfx) || +pfx > 128)) throw new ToolInputError("The prefix must be a number from 0 to 128.", "input");
  const n = ip.n, c = classify(6, n), hex = n.toString(16).padStart(32, "0"), iid = n & ((1n << 64n) - 1n);
  const blocks: Block[] = [kv("Address", [["Compressed (RFC 5952)", fmt6(n)], ["Expanded", expand6(n)], ...(ip.zone ? [["Interface zone", ip.zone] as [string, string]] : []), ["Type", c.name, c.rfc || undefined], ["Globally routable", c.isPublic], ["Reverse DNS name", [...hex].reverse().join(".") + ".ip6.arpa"], ["Decimal", n.toString()]])];
  if (pfx !== undefined) { const net = makeNet(6, n, +pfx); blocks.push(kv("Network", [["Network", fmtNet(net)], ["First address", fmt6(net.start)], ["Last address", fmt6(net.end)], ["Addresses", big(net.end - net.start + 1n)], ...(+pfx <= 64 ? [["/64 networks inside", big(1n << BigInt(64 - +pfx))] as [string, string]] : [])])); }
  const detail: [string, Cell, string?][] = [];
  const top = n >> 112n;
  if (n >> 32n === 0xffffn || n >> 32n === 0x64ff9bn << 64n) detail.push(["Embedded IPv4 address", fmt4(n & 0xffffffffn)]);
  if (top === 0x2002n) detail.push(["6to4 IPv4 address", fmt4((n >> 80n) & 0xffffffffn)]);
  if (n >> 96n === 0x20010000n) detail.push(["Teredo server", fmt4((n >> 64n) & 0xffffffffn)], ["Teredo client address", fmt4((n & 0xffffffffn) ^ 0xffffffffn)], ["Teredo client port", Number((n >> 32n) & 0xffffn) ^ 0xffff]);
  if (n >> 120n === 0xffn) detail.push(["Multicast scope", ({ 1: "Interface", 2: "Link", 4: "Admin", 5: "Site", 8: "Organisation", 14: "Global" } as Record<number, string>)[Number((n >> 112n) & 15n)] ?? "Other"]);
  else detail.push(["Solicited-node multicast", fmt6((0xff02n << 112n) | (1n << 32n) | (0xffn << 24n) | (n & 0xffffffn))]);
  const euiLike = ((iid >> 24n) & 0xffffn) === 0xfffen && n >> 120n !== 0xffn;
  if (euiLike) { const h = iid.toString(16).padStart(16, "0"), m = (h.slice(0, 6) + h.slice(10)).match(/../g)!.map((x) => parseInt(x, 16)); m[0] ^= 2; detail.push(["Likely MAC address", macText(Uint8Array.from(m)), "The ff:fe pattern shows an EUI-64 interface identifier"]); }
  blocks.push(kv("Decoded details", detail));
  if (euiLike) blocks.push(notice("warning", "This address may reveal the device's MAC address", "The device can be recognised on any network it joins. Privacy addresses (RFC 8981) avoid this."));
  const macRaw = S(v, "mac").trim();
  if (macRaw) {
    const m = parseMac(macRaw); if (!m) throw new ToolInputError("That MAC address is not valid. Use a form such as 00:11:22:33:44:55.", "mac");
    const e = eui64(m); blocks.push(kv("From the MAC address", [["EUI-64 identifier", expand6(e).slice(20)], ["Link-local address", fmt6((0xfe80n << 112n) | e)], ["Address in this /64", fmt6(((n >> 64n) << 64n) | e)]]));
  }
  return { blocks };
};
interface Span { v: V; start: bigint; end: bigint; raw: string }
function spans(s: string, field: string): Span[] {
  const items = s.split(/[\n;,]+/).map((l) => l.replace(/\s+#.*$/, "").trim()).filter((l) => l && !l.startsWith("#"));
  if (!items.length) throw new ToolInputError("Enter at least one network, address or range.", field);
  if (items.length > 5000) throw new ToolInputError(`There are ${items.length.toLocaleString("en-GB")} entries. The limit is 5,000.`, field);
  return items.map((l) => {
    const m = /^(\S+?)\s*(?:-|–|\bto\b)\s*(\S+)$/.exec(l);
    if (!m) { const n = parseNet(l, field); return { v: n.v, start: n.start, end: n.end, raw: l }; }
    const a = parseIp(m[1]); let b = parseIp(m[2]);
    if (a?.v === 4 && !b && /^\d{1,3}$/.test(m[2]) && +m[2] < 256) b = { v: 4, n: (a.n & ~255n) | BigInt(m[2]) };
    if (!a || !b || a.v !== b.v) throw new ToolInputError(`"${clip(l, 80)}" is not a valid range. Use a form such as 192.0.2.10 - 192.0.2.20.`, field);
    if (a.n > b.n) throw new ToolInputError(`"${clip(l, 80)}" is backwards. Put the lower address first.`, field);
    return { v: a.v, start: a.n, end: b.n, raw: l };
  });
}
const cidr: Run = (v) => {
  const mode = S(v, "mode"), src = spans(S(v, "input"), "input");
  if (mode === "to-range") return { blocks: table("Ranges", ["Input", "First address", "Last address", "Addresses"], src.map((s) => [s.raw, fmt(s.v, s.start), fmt(s.v, s.end), big(s.end - s.start + 1n)]), { filename: "ranges.csv" }) };
  if (mode === "contains") {
    const t = spans(S(v, "targets"), "targets"); let hits = 0;
    const rows = t.map((x) => { const inside = src.filter((s) => s.v === x.v && s.start <= x.start && s.end >= x.end), part = src.filter((s) => s.v === x.v && s.start <= x.end && s.end >= x.start); if (inside.length) hits++; return [x.raw, inside.length ? "Contained" : part.length ? "Partly covered" : "Not contained", (inside.length ? inside : part).slice(0, 10).map((s) => s.raw).join(", ")]; });
    return { blocks: [notice("info", `${hits} of ${plural(t.length, "entry", "entries")} fully contained`), ...table("Results", ["Looked for", "Result", "Matching networks"], rows, { filename: "containment.csv" })] };
  }
  if (mode === "aggregate") {
    const out = aggregate(src), overlap = src.map((s) => ({ ...s })).sort((a, b) => a.v - b.v || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)).filter((s, i, a) => i > 0 && a[i - 1].v === s.v && s.start <= a[i - 1].end).length;
    return { blocks: [notice("success", `${plural(src.length, "entry", "entries")} merged into ${plural(out.length, "block")}`, overlap ? `${plural(overlap, "entry", "entries")} overlapped another.` : undefined), text("Merged list", out.map(fmtNet).join("\n"), { filename: "networks.txt" })] };
  }
  const rows = src.flatMap((s) => rangeToNets(s.v, s.start, s.end).map((n) => [s.raw, fmtNet(n), big(n.end - n.start + 1n)]));
  return { blocks: [text("CIDR blocks", rows.map((r) => r[1]).join("\n"), { filename: "networks.txt" }), ...table("Details", ["Range", "Block", "Addresses"], rows)] };
};
const validator: Run = (v) => {
  const items = S(v, "input").split(/[\s,;]+/).filter(Boolean);
  if (!items.length) throw new ToolInputError("Paste at least one address.", "input");
  const kinds = new Map<string, number>(), seen = new Map<string, number>(); let bad = 0, pub = 0;
  const rows = items.slice(0, 10000).map((x): Cell[] => {
    const ip = parseIp(x);
    if (!ip) { bad++; inc(kinds, "Invalid"); const why = /^\d+(\.\d+){3}$/.test(x) ? (x.split(".").some((o) => +o > 255) ? "A part is above 255" : "Leading zeros are ambiguous (some programs read them as octal)") : /^\d+(\.\d+)*$/.test(x) ? "Needs exactly four parts" : x.includes("/") ? "Contains a prefix; use the CIDR calculator" : x.includes(":") ? "Malformed IPv6, or an address with a port" : "Not an IP address"; return [clip(x, 100), false, null, null, null, why]; }
    const c = classify(ip.v, ip.n), canon = fmt(ip.v, ip.n) + (ip.zone ? `%${ip.zone}` : ""); inc(kinds, c.name); inc(seen, canon); if (c.isPublic) pub++;
    return [x, true, `IPv${ip.v}`, canon, c.name, c.rfc];
  });
  const dup = [...seen].filter(([, n]) => n > 1).length;
  return { blocks: [kv("Summary", [["Checked", rows.length], ["Valid", rows.length - bad], ["Invalid", bad], ["Public", pub], ["Repeated", dup]]), ...(items.length > 10000 ? [notice("warning", `Only the first 10,000 of ${items.length.toLocaleString("en-GB")} entries were checked`)] : []), bars("Address types", kinds), ...table("Addresses", ["Input", "Valid", "Version", "Standard form", "Type", "Note"], rows, { filename: "addresses.csv" }, 2000)] };
};
const macs: Run = (v) => {
  const items = S(v, "input").split(/[\s,;]+/).filter(Boolean).slice(0, 5001);
  if (items.length > 5000) throw new ToolInputError("Enter up to 5,000 addresses at a time.", "input");
  const bad: string[] = [];
  const rows = items.flatMap((x): Cell[][] => { const m = parseMac(x); if (!m) { bad.push(clip(x, 40)); return []; } const h = toHex(m), all = h === "ffffffffffff"; return [[macText(m), h.toUpperCase().match(/../g)!.join("-"), h.match(/..../g)!.join("."), h.toUpperCase(), all ? "Broadcast" : m[0] & 1 ? "Multicast" : "Unicast", m[0] & 2 ? "Locally administered" : "Manufacturer assigned", h.slice(0, 6).toUpperCase()]]; });
  if (!rows.length) throw new ToolInputError("No valid MAC address was found. Use 12 hexadecimal digits, for example 00:11:22:33:44:55.", "input");
  const rnd = rows.filter((r) => r[4] === "Unicast" && r[5] === "Locally administered").length;
  return { blocks: [...table("MAC addresses", ["Colon", "Hyphen", "Dotted (Cisco)", "Plain", "Traffic", "Assignment", "First 24 bits"], rows, { filename: "mac-addresses.csv" }), ...(rnd ? [notice("info", `${plural(rnd, "address", "addresses")} locally administered`, "Phones, laptops and virtual machines often use random addresses of this kind, so they do not identify a manufacturer or a device over time.")] : []), ...(bad.length ? [notice("warning", `${plural(bad.length, "entry", "entries")} could not be read`, bad.slice(0, 10).join(", "))] : [])] };
};
const UNIT: Record<string, [number, string]> = { bps: [1, "bit/s"], Kbps: [1e3, "kbit/s"], Mbps: [1e6, "Mbit/s"], Gbps: [1e9, "Gbit/s"], Tbps: [1e12, "Tbit/s"], Bps: [8, "byte/s"], KBps: [8e3, "kB/s"], MBps: [8e6, "MB/s"], GBps: [8e9, "GB/s"], KiBps: [8192, "KiB/s"], MiBps: [8 * 2 ** 20, "MiB/s"], GiBps: [8 * 2 ** 30, "GiB/s"] };
const SIZE: Record<string, number> = { MB: 1e6, MiB: 2 ** 20, GB: 1e9, GiB: 2 ** 30, TB: 1e12, TiB: 2 ** 40 };
const speed: Run = (v) => {
  const s = N(v, "speed");
  if (s === null || !(s > 0)) throw new ToolInputError("Enter a speed greater than zero.", "speed");
  const bps = s * UNIT[S(v, "unit")][0], sig = (n: number) => (n >= 1e15 || n < 1e-6 ? n.toExponential(4) : n.toLocaleString("en-GB", { maximumSignificantDigits: 8 }));
  const size = N(v, "size") ?? 0, over = (N(v, "overhead") ?? 0) / 100, bytes = size * SIZE[S(v, "sizeUnit")], net = bps * (1 - over);
  return { blocks: [...table("Speed", ["Unit", "Value"], Object.values(UNIT).map(([f, l]) => [l, sig(bps / f)])),
    ...(size > 0 ? [kv("Transfer time", [["Size", `${size} ${S(v, "sizeUnit")}`], ["At full speed", duration0((bytes * 8) / bps)], [`With ${Math.round(over * 100)}% overhead`, duration0((bytes * 8) / net)], ["Useful data per hour", `${sig((net * 3600) / 8e9)} GB`]]), ...table("The same transfer on other links", ["Link", "Time"], [["10 Mbit/s", 1e7], ["100 Mbit/s", 1e8], ["1 Gbit/s", 1e9], ["10 Gbit/s", 1e10]].map(([l, r]) => [l, duration0((bytes * 8) / ((r as number) * (1 - over)))]))] : [])] };
};

interface RR { name: string; ttl: number | null; type: string; data: string; line: number }
function ttlValue(s: string): number | null {
  if (/^\d+$/.test(s)) return +s;
  if (!/^(\d+[smhdw])+$/i.test(s)) return null;
  return [...s.matchAll(/(\d+)([smhdw])/gi)].reduce((n, m) => n + +m[1] * ({ s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[m[2].toLowerCase()] ?? 1), 0);
}
const TYPES = /^(A|AAAA|AFSDB|APL|CAA|CDNSKEY|CDS|CNAME|DHCID|DNAME|DNSKEY|DS|HINFO|HTTPS|LOC|MX|NAPTR|NS|NSEC|NSEC3|NSEC3PARAM|OPENPGPKEY|PTR|RP|RRSIG|SMIMEA|SOA|SPF|SRV|SSHFP|SVCB|TLSA|TXT|URI|ZONEMD|TYPE\d+)$/i;
function parseZone(s: string, originIn: string) {
  let origin = originIn ? originIn.replace(/\.?$/, ".").toLowerCase() : "", ttl: number | null = null, last = "";
  const rrs: RR[] = [], problems: string[] = [], skipped: string[] = [];
  const abs = (n: string) => (n === "@" ? origin || "@" : n.endsWith(".") ? n.toLowerCase() : `${n}.${origin}`.toLowerCase());
  let toks: { t: string; q: boolean }[] = [], depth = 0, start = 1, blank = false, truncated = false;
  const ls = lines(s);
  for (let ln = 0; ln < ls.length; ln++) {
    const l = ls[ln];
    if (depth === 0) { toks = []; start = ln + 1; blank = /^\s/.test(l); }
    const re = /"((?:[^"\\]|\\.)*)"|;.*|([()])|((?:[^\s;()"\\]|\\.)+)|(")/g;
    let bad = false;
    for (let m = re.exec(l); m; m = re.exec(l)) { if (m[1] !== undefined) toks.push({ t: m[1], q: true }); else if (m[2]) depth += m[2] === "(" ? 1 : -1; else if (m[3]) toks.push({ t: m[3], q: false }); else if (m[4]) bad = true; }
    if (bad) { problems.push(`Line ${ln + 1}: a quote is never closed`); }
    if (depth < 0) { problems.push(`Line ${ln + 1}: closing bracket without an opening one`); depth = 0; }
    if (depth > 0 || !toks.length) continue;
    const t = toks; toks = [];
    if (t[0].t[0] === "$" && !t[0].q) { const d = t[0].t.toUpperCase(); if (d === "$ORIGIN" && t[1]) origin = t[1].t.endsWith(".") ? t[1].t.toLowerCase() : abs(t[1].t); else if (d === "$TTL" && t[1]) ttl = ttlValue(t[1].t); else skipped.push(`Line ${start}: ${d}`); continue; }
    let i = 0;
    if (!blank) last = abs(t[i++].t);
    let rttl = ttl;
    for (let k = 0; k < 2 && i < t.length; k++) { if (/^(IN|CH|HS)$/i.test(t[i].t)) i++; else { const x = ttlValue(t[i].t); if (x !== null && !TYPES.test(t[i].t)) { rttl = x; i++; } } }
    const type = t[i]?.t.toUpperCase();
    if (!type || !TYPES.test(type) || !last) { problems.push(`Line ${start}: ${!last ? "no name to attach this record to" : `"${clip(type ?? "", 30)}" is not a known record type`}`); continue; }
    const rest = t.slice(i + 1);
    if (!rest.length) { problems.push(`Line ${start}: the ${type} record has no value`); continue; }
    if (rrs.length >= 20000) { truncated = true; break; }
    const names: Record<string, number> = { CNAME: 0, NS: 0, PTR: 0, DNAME: 0, MX: 1, SRV: 3 };
    const vals = rest.map((x, k) => (names[type] === k ? abs(x.t) : x.t));
    const data = type === "TXT" || type === "SPF" ? vals.join("") : vals.join(" ");
    if (type === "A" && parseIp(vals[0])?.v !== 4) problems.push(`Line ${start}: "${clip(vals[0], 40)}" is not an IPv4 address`);
    if (type === "AAAA" && parseIp(vals[0])?.v !== 6) problems.push(`Line ${start}: "${clip(vals[0], 40)}" is not an IPv6 address`);
    rrs.push({ name: last, ttl: rttl, type, data, line: start });
  }
  if (depth > 0) problems.push(`Line ${start}: an opening bracket is never closed`);
  return { rrs, problems, skipped, origin, truncated };
}
const zone: Run = async (v) => {
  const { rrs, problems, skipped, origin, truncated } = parseZone(await textInput(v, "input", "file"), S(v, "origin").trim());
  if (!rrs.length) throw new ToolInputError(`No DNS records were found.${problems[0] ? ` ${problems[0]}.` : " Paste a zone file with lines such as: www IN A 192.0.2.1"}`, "input");
  const soa = rrs.find((r) => r.type === "SOA"), apex = soa?.name ?? origin, of = (type: string, name?: string) => rrs.filter((r) => r.type === type && (name === undefined || r.name === name)), items: Check[] = [];
  const byName = new Map<string, Set<string>>(); rrs.forEach((r) => (byName.get(r.name) ?? byName.set(r.name, new Set()).get(r.name)!).add(r.type));
  problems.slice(0, 30).forEach((p) => items.push(check("warning", "Line could not be fully read", p)));
  if (skipped.length) items.push(check("info", "Directives not followed", skipped.slice(0, 10).join("; ")));
  if (!soa) items.push(check("warning", "No SOA record", "A complete zone file starts with one. This may be only part of a zone."));
  const ns = of("NS", apex); if (ns.length < 2) items.push(check("warning", `${ns.length ? "Only one name server" : "No name servers"} at the top of the zone`, "If it fails, the domain stops resolving.", "Use at least two name servers on separate networks."));
  for (const [n, ts] of byName) if (ts.has("CNAME") && [...ts].some((x) => !["CNAME", "RRSIG", "NSEC"].includes(x))) items.push(check("critical", `${n} has a CNAME and other records`, `Found ${[...ts].join(", ")}. This is not allowed and resolvers may give inconsistent answers.`, "Keep the CNAME or the other records, not both."));
  const spf = of("TXT").filter((r) => /^v=spf1(\s|$)/i.test(r.data)), spfApex = spf.filter((r) => r.name === apex);
  if (spfApex.length > 1) items.push(check("critical", "More than one SPF record", "Receivers treat this as a permanent error and SPF fails.", "Merge them into a single record."));
  if (!spfApex.length) items.push(check("warning", "No SPF record at the top of the zone", "Others can more easily send mail that claims to come from this domain.", "Publish v=spf1 -all if the domain sends no mail."));
  spf.forEach((r) => { if (/(^|\s)\+?all\b/i.test(r.data)) items.push(check("critical", `${r.name}: SPF allows every sender`, r.data, "End the record with -all or ~all.")); else if (/\?all\b/i.test(r.data)) items.push(check("warning", `${r.name}: SPF is neutral`, r.data, "End the record with -all or ~all.")); });
  const dmarc = of("TXT", `_dmarc.${apex}`).find((r) => /^v=DMARC1/i.test(r.data));
  if (!dmarc) items.push(check("warning", "No DMARC record", "Receivers are not told what to do with mail that fails SPF and DKIM.", `Publish a TXT record at _dmarc.${apex}`));
  else if (/;\s*p\s*=\s*none/i.test(dmarc.data)) items.push(check("info", "DMARC only monitors", dmarc.data, "Move to p=quarantine or p=reject once reports look right."));
  if (!of("CAA", apex).length) items.push(check("info", "No CAA record", "Any public certificate authority may issue certificates for this domain.", "Add CAA records naming the authorities you use."));
  const wild = [...byName.keys()].filter((n) => n.startsWith("*.")); if (wild.length) items.push(check("info", "Wildcard records", `${wild.slice(0, 10).join(", ")} answer for any name, which can hide mistakes and support phishing if misused.`));
  const priv = rrs.filter((r) => { const ip = /^A{1,4}$/.test(r.type) ? parseIp(r.data) : null; return ip && /^(Private|Unique local|Loopback|Link-local|Carrier)/.test(classify(ip.v, ip.n).name); }); if (priv.length) items.push(check("warning", "Internal addresses in the zone", `${priv.slice(0, 10).map((r) => `${r.name} → ${r.data}`).join("; ")}. In a public zone this reveals internal layout.`, "Move these to internal DNS."));
  [...of("MX"), ...of("NS")].forEach((r) => { const target = r.data.split(" ").at(-1)!; if (byName.get(target)?.has("CNAME")) items.push(check("warning", `${r.type} points to an alias`, `${r.name} → ${target}, which is a CNAME. The standards forbid this.`, "Point it at a name with A or AAAA records.")); else if (target !== "." && apex !== "@" && (target === apex || target.endsWith("." + apex)) && !byName.has(target)) items.push(check("warning", `${r.type} target has no address`, `${target} is inside this zone but has no record here.`)); });
  const types = new Map<string, number>(); rrs.forEach((r) => inc(types, r.type));
  const sv = soa?.data.split(" ") ?? [];
  return { blocks: [kv("Zone", [["Name", apex || "unknown"], ["Records", rrs.length], ["Names", byName.size], ...(soa ? ([["Primary server", sv[0]], ["Contact", sv[1]], ["Serial", sv[2] ?? ""]] as [string, string][]) : [])]), checks("Checks", items.length ? items : [check("success", "No problems found", "The common mistakes this tool checks for were not present.")]), bars("Record types", types), ...table("Records", ["Name", "TTL", "Type", "Value", "Line"], rrs.map((r) => [r.name, r.ttl, r.type, clip(r.data, 2000), r.line]), { filename: "dns-records.csv", numeric: [1, 4] }, 2000), ...(truncated ? [notice("warning", "Only the first 20,000 records were read")] : [])] };
};

interface Rule { line: number; chain: string; action: "allow" | "deny" | "log" | "other"; target: string; proto: string; src: string; dst: string; port: string; iface: string; extra: string; logged: boolean; inbound: boolean; raw: string }
const isAny = (s: string) => /^(|any|any4|any6|\*|all|0\.0\.0\.0(\/0)?|::(\/0)?|0\.0\.0\.0 0\.0\.0\.0|0\.0\.0\.0 255\.255\.255\.255|internet|anywhere)$/i.test(s.trim());
const act = (s: string): Rule["action"] => (/^(accept|allow|permit|pass|allowed|permitted)$/i.test(s) ? "allow" : /^(drop|deny|reject|block|denied|blocked|discard)$/i.test(s) ? "deny" : /^(log|nflog|ulog)$/i.test(s) ? "log" : "other");
function parseIptables(s: string) {
  const rules: Rule[] = [], policy = new Map<string, string>(); let tbl = "filter";
  lines(s).forEach((l, i) => {
    let m = /^\*(\w+)/.exec(l); if (m) { tbl = m[1]; return; }
    m = /^:(\S+)\s+(\S+)/.exec(l) ?? /^(?:ip6?tables\s+)?-P\s+(\S+)\s+(\S+)/.exec(l); if (m) { if (tbl === "filter" && m[2] !== "-") policy.set(m[1], m[2]); return; }
    const body = l.replace(/^\s*(sudo\s+)?ip6?tables\s+(-t\s+(\S+)\s+)?/, (_a, _b, _c, t2?: string) => { if (t2) tbl = t2; return ""; }).replace(/^\[\d+:\d+\]\s*/, "");
    if (!/^(-A|--append|-I|--insert)\s/.test(body) || tbl !== "filter") return;
    const t: string[] = body.match(/"[^"]*"|\S+/g) ?? [], get = (...f: string[]) => { const k = t.findIndex((x) => f.includes(x)); return k < 0 ? "" : (t[k - 1] === "!" ? "not " : "") + (t[k + 1] ?? "").replace(/^"|"$/g, ""); };
    const chain = t[1], target = get("-j", "--jump", "-g"), inIf = get("-i", "--in-interface"), outIf = get("-o", "--out-interface");
    rules.push({ line: i + 1, chain, action: act(target), target, proto: get("-p", "--protocol") || "any", src: get("-s", "--source") || get("--match-set") || "any", dst: get("-d", "--destination") || "any", port: get("--dport", "--dports", "--destination-port") || "any", iface: [inIf && `in ${inIf}`, outIf && `out ${outIf}`].filter(Boolean).join(", "), extra: [get("--state", "--ctstate"), get("--comment"), t.includes("limit") ? "rate limited" : "", get("--icmp-type", "--sport", "--mac-source")].filter(Boolean).join("; "), logged: false, inbound: !/^OUTPUT$/.test(chain), raw: body });
  });
  // A LOG rule applies to a later rule in the same chain with the same match.
  const strip = (r: Rule) => [r.chain, r.proto, r.src, r.dst, r.port, r.iface].join("|");
  rules.forEach((r, i) => { r.logged = rules.slice(0, i).some((q) => q.action === "log" && q.chain === r.chain && (strip(q) === strip(r) || [q.proto, q.src, q.dst, q.port, q.iface || "any"].every((x) => x === "any"))); });
  return { rules, policy };
}
function parseRuleCsv(s: string): Rule[] {
  const { records, headers } = csvRecords(s, "input", 5001);
  const A = ["action", "access", "target", "permission"]; if (!headers.some((h) => A.includes(h))) throw new ToolInputError(`The CSV needs an "action" column. Useful headings are: name, action, protocol, source, destination, port, direction, log.`, "input");
  return records.map((r, i) => { const a = pick(r, A), dir = pick(r, ["direction", "dir"]); return { line: i + 2, chain: pick(r, ["name", "rule", "rule name", "chain", "zone", "id"]), action: act(a), target: a, proto: pick(r, ["protocol", "proto", "service protocol"]) || "any", src: pick(r, ["source", "src", "from", "source address", "remoteaddress", "source addresses"]) || "any", dst: pick(r, ["destination", "dst", "to", "destination address", "localaddress", "destination addresses"]) || "any", port: pick(r, ["port", "ports", "dport", "destination port", "destination ports", "service", "localport"]) || "any", iface: pick(r, ["interface", "iface"]), extra: pick(r, ["comment", "description", "state", "enabled"]), logged: /^(1|y|yes|true|on|log|enabled|session-end|session-start)$/i.test(pick(r, ["log", "logging", "logged"])), inbound: !/^out/i.test(dir), raw: "" }; });
}
function parseGeneric(s: string) {
  const rules: Rule[] = [], unread: number[] = [];
  lines(s).forEach((l, i) => {
    const t = l.replace(/^\s*(\[\s*\d+\]|\d+[.):]?)\s+/, "").trim(); if (!t || /^[#!;]/.test(t)) return;
    const m = /\b(allow|permit|accept|pass|deny|drop|reject|block)\b/i.exec(t); if (!m) { unread.push(i + 1); return; }
    const toks = t.toLowerCase().split(/[\s,]+/), ai = toks.findIndex((x) => x === m[1].toLowerCase());
    let proto = "any", src = "", dst = "", port = ""; const named: Record<string, number> = { ssh: 22, www: 80, http: 80, https: 443, telnet: 23, ftp: 21, smtp: 25, domain: 53, dns: 53, rdp: 3389, smb: 445, snmp: 161 };
    // "22/tcp ALLOW IN Anywhere" is ufw status output.
    const ufw = ai > 0 ? /^(\d+(?::\d+)?)(?:\/(tcp|udp))?$/.exec(toks[0]) : null;
    if (ufw) { port = ufw[1].replace(":", "-"); proto = ufw[2] ?? "any"; src = toks.slice(ai + 1).find((x) => !/^(in|out|fwd)$/.test(x)) ?? "any"; }
    const rest = toks.slice(ai + 1); const addrs: string[] = [];
    if (!ufw) for (let k = 0; k < rest.length; k++) {
      const x = rest[k], nx = rest[k + 1] ?? "";
      if (/^(tcp|udp|icmp|ip|esp|gre)$/.test(x)) proto = x === "ip" ? "any" : x;
      else if (x === "from" && nx) { src = nx; k++; } else if (x === "to" && nx) { dst = nx; k++; }
      else if (x === "host" && nx) { addrs.push(nx); k++; }
      else if (/^(port|eq|dport)$/.test(x) && nx) { port = String(named[nx] ?? nx).replace(":", "-"); k++; }
      else if (x === "range" && rest[k + 2]) { port = `${nx}-${rest[k + 2]}`; k += 2; }
      else if (x === "any") addrs.push("any");
      else if (/^[\d.]+$/.test(x) && x.includes(".")) { if (/^[\d.]+$/.test(nx) && nx.includes(".")) { addrs.push(`${x} ${nx}`); k++; } else addrs.push(x); }
      else if (/^[\d.a-f:]+\/\d+$/.test(x) && parseIp(x.split("/")[0])) addrs.push(x);
      else { const p = /^(\d+(?:[:-]\d+)?)(?:\/(tcp|udp))?$/.exec(x); if (p) { port = p[1].replace(":", "-"); if (p[2]) proto = p[2]; } else if (named[x]) port = String(named[x]); }
    }
    src ||= addrs.shift() ?? "any"; dst ||= addrs.shift() ?? "any";
    rules.push({ line: i + 1, chain: "", action: act(m[1]), target: m[1], proto, src, dst, port: port || "any", iface: "", extra: "", logged: /\blog\b/i.test(t), inbound: !/\bout\b/i.test(t), raw: t });
  });
  return { rules, unread };
}
const portHits = (p: string, list: number[]): number[] => { if (/^not /.test(p)) return []; const r = p.split(/[,\s]+/).map((x) => /^(?:tcp|udp)?\/?(\d+)(?:[:-](\d+))?$/i.exec(x.trim())).filter((x) => x !== null); return list.filter((n) => r.some((m) => n >= +m[1] && n <= +(m[2] ?? m[1]))); };
const firewall: Run = async (v) => {
  const s = await textInput(v, "input", "file"); let f = S(v, "format");
  if (f === "auto") f = /^\s*(\*filter|:(INPUT|FORWARD)|(sudo\s+)?(ip6?tables\s+.*)?-[AI]\s+\w+)/m.test(s) ? "iptables" : /\b(action|access|target|permission)\b/i.test(lines(s.trim())[0]) && /[,;\t]/.test(lines(s.trim())[0]) ? "csv" : "generic";
  let rules: Rule[], policy = new Map<string, string>(), unread: number[] = [];
  if (f === "iptables") ({ rules, policy } = parseIptables(s)); else if (f === "csv") rules = parseRuleCsv(s); else ({ rules, unread } = parseGeneric(s));
  if (!rules.length) throw new ToolInputError("No firewall rules were recognised. Paste iptables-save output, a CSV with an action column, or lines such as: allow tcp from any to 192.0.2.10 port 443", "input");
  const total = rules.length; rules = rules.slice(0, 5000);
  const items: Check[] = [], where = (r: Rule) => `Line ${r.line}${r.chain ? ` (${r.chain})` : ""}`;
  for (const [c, p] of policy) if (c !== "OUTPUT") items.push(p === "ACCEPT" ? check("warning", `${c} accepts by default`, "Traffic that matches no rule is let through.", `Set the default policy to DROP: iptables -P ${c} DROP`) : check("success", `${c} blocks by default`, `The default policy is ${p}.`));
  const open: { r: Rule; i: number }[] = []; let noLog = 0;
  rules.forEach((r, i) => {
    if (r.action === "deny" && !r.logged) noLog++;
    const benign = /\blo\b/.test(r.iface) || /ESTABLISHED|RELATED/.test(r.extra), narrowed = r.iface !== "" || r.extra !== "" || !isAny(r.proto);
    if (r.action !== "allow" || benign) return;
    if (r.inbound && isAny(r.src) && isAny(r.dst) && isAny(r.port) && !/^icmp|^ipv6-icmp/i.test(r.proto)) {
      items.push(check(narrowed ? "warning" : "critical", `${where(r)}: allows anything from anywhere`, `Any source, destination and port${isAny(r.proto) ? "" : ` over ${r.proto}`}${r.iface ? ` on ${r.iface}` : ""}.`, "Replace it with rules for the specific services you need."));
    } else if (r.inbound && isAny(r.src)) { const h = portHits(r.port, RISKY); if (h.length) items.push(check(h.some((p) => p !== 22) ? "critical" : "warning", `${where(r)}: ${h.slice(0, 6).map((p) => `${PORTS[p]} (${p})`).join(", ")} open to any address`, "These services are common targets for password guessing and exploits.", "Limit the source addresses or put the service behind a VPN.")); }
    if (!narrowed && isAny(r.src) && isAny(r.dst) && isAny(r.port)) open.push({ r, i });
  });
  for (const { r, i } of open) { const n = rules.slice(i + 1).filter((q) => q.chain === r.chain && f !== "csv"); if (n.length) items.push(check("warning", `${plural(n.length, "rule")} after line ${r.line} may never be used`, "The rule on that line already matches all traffic, so later rules in the same list have no effect.", "Remove it or move it to the end.")); }
  if (noLog) items.push(check("info", `${plural(noLog, "blocking rule")} without logging`, "Blocked attempts leave no trace for investigation.", "Log blocked traffic, with a rate limit."));
  if (f !== "iptables" && !rules.some((r) => r.action === "deny" && isAny(r.src) && isAny(r.dst) && isAny(r.port))) items.push(check("info", "No explicit deny-all rule", "Check that the device blocks unmatched traffic by default.", "End the list with a logged deny rule."));
  const seen = new Map<string, number>(); rules.forEach((r) => { const k = [r.chain, r.target, r.proto, r.src, r.dst, r.port, r.iface, r.extra].join("|"); const first = seen.get(k); if (first !== undefined && f !== "csv") items.push(check("info", `${where(r)} repeats line ${first}`, "The two rules look identical.", "Remove one of them.")); else seen.set(k, r.line); });
  if (unread.length) items.push(check("warning", `${plural(unread.length, "line")} not understood`, `Lines ${unread.slice(0, 15).join(", ")}. They were not reviewed.`));
  if (!items.some((x) => x.tone === "critical" || x.tone === "warning")) items.push(check("success", "No open rules found", "None of the checks in this tool found an overly open rule."));
  const c = (a: string) => rules.filter((r) => r.action === a).length;
  return { blocks: [kv("Summary", [["Format", { iptables: "iptables-save", csv: "CSV", generic: "Allow and deny lines" }[f] ?? f], ["Rules", total], ["Allow", c("allow")], ["Deny", c("deny")], ["Log", c("log")], ["Other", c("other")]]), checks("Findings", items.slice(0, 200)), ...table("Rules", ["Line", "Chain or name", "Action", "Protocol", "Source", "Destination", "Port", "Interface", "Details", "Logged"], rules.map((r) => [r.line, r.chain, r.target, r.proto, r.src, r.dst, r.port, r.iface, r.extra, r.logged]), { filename: "firewall-rules.csv", numeric: [0] }, 2000), ...(total > 5000 ? [notice("warning", "Only the first 5,000 rules were reviewed")] : [])] };
};
const SENS = /\b(password|secret|snmp|community|telnet|ssh|crypto|access-list|access-group|permit|deny|acl|aaa|tacacs|radius|username|enable|logging|ntp|http server|transport|shutdown|firewall|policy|nat|vlan|trunk|route|vpn|key)\b/i;
const netConfig: Run = async (v) => {
  const { diffBlocks, diffRows, tally } = await import("../lib/diff");
  const order = B(v, "ignoreOrder"), cm = B(v, "ignoreComments");
  const prep = (s: string) => {
    const ls = lines(s).map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim() && !(cm && /^\s*[!#;]/.test(l)));
    if (!order) return ls;
    // Keep each setting attached to its parent section so equal lines in different sections stay distinct.
    const st: { d: number; t: string }[] = [];
    return ls.map((l) => { const d = l.length - l.trimStart().length; while (st.length && st.at(-1)!.d >= d) st.pop(); const path = [...st.map((x) => x.t), l.trim()].join(" › "); st.push({ d, t: l.trim() }); return path; }).sort();
  };
  const rows = diffRows(prep(S(v, "left")), prep(S(v, "right")), (s) => s.replace(/(\S)\s+/g, "$1 ")), t = tally(rows);
  const hot = rows.filter((r) => r.op !== "same" && SENS.test(r.text));
  return { blocks: [t.add + t.remove ? notice("info", `${plural(t.add, "line")} added, ${plural(t.remove, "line")} removed`) : notice("success", "The configurations match", "Differences you chose to ignore are not counted."),
    ...(hot.length ? table("Changes worth a security review", ["Change", "Line"], hot.map((r) => [r.op === "add" ? "Added" : "Removed", r.text.trim()]), { filename: "security-changes.csv" }, 500) : []), ...diffBlocks("Comparison", rows, B(v, "context"))] };
};
const topology: Run = (v) => {
  const s = S(v, "input").trim(); const nodes = new Map<string, { id: string; label: string; group?: string }>(); const edges: { from: string; to: string; label?: string }[] = [];
  const add = (id: string) => { if (!nodes.has(id)) nodes.set(id, { id, label: id }); };
  const link = (from: string, to: string, label: string, where: string) => { if (!from || !to) throw new ToolInputError(`${where} needs both a "from" and a "to" value.`, "input"); add(from); add(to); edges.push({ from, to, ...(label ? { label } : {}) }); };
  if (/^[[{]/.test(s)) {
    let j: unknown; try { j = JSON.parse(s); } catch { throw new ToolInputError("The JSON is not valid. Use the JSON formatter to find the error.", "input"); }
    const ns = isObj(j) && Array.isArray(j.nodes) ? j.nodes : [], es = Array.isArray(j) ? j : isObj(j) ? (j.edges ?? j.links) : null;
    if (!Array.isArray(es)) throw new ToolInputError("The JSON needs an \"edges\" list, or can itself be a list of links.", "input");
    for (const n of ns) { const id = isObj(n) ? str(n.id) || str(n.name) : str(n); if (!id) throw new ToolInputError("Every node needs an \"id\".", "input"); const g = isObj(n) ? str(n.group) || str(n.type) : ""; nodes.set(id, { id, label: (isObj(n) && str(n.label)) || id, ...(g ? { group: g } : {}) }); }
    es.forEach((e: unknown, i) => (Array.isArray(e) ? link(str(e[0]), str(e[1]), str(e[2]), `Link ${i + 1}`) : isObj(e) ? link(str(e.from) || str(e.source), str(e.to) || str(e.target), str(e.label), `Link ${i + 1}`) : link("", "", "", `Link ${i + 1}`)));
  } else {
    const rows = parseCsv(s, s.includes("\t") ? "\t" : s.includes(";") && !s.includes(",") ? ";" : ",", 5000).rows;
    if (/^(from|source|src)$/i.test(rows[0]?.[0]?.trim() ?? "")) rows.shift();
    rows.forEach((r, i) => link(r[0]?.trim() ?? "", r[1]?.trim() ?? "", r[2]?.trim() ?? "", `Link ${i + 1}`));
  }
  if (!nodes.size) throw new ToolInputError("Add at least one link, for example: router,switch", "input");
  if (nodes.size > 200 || edges.length > 1000) throw new ToolInputError(`This network has ${nodes.size} devices and ${edges.length} links. The limit is 200 devices and 1,000 links.`, "input");
  const adj = new Map<string, Set<string>>([...nodes.keys()].map((k) => [k, new Set<string>()])); edges.forEach((e) => { if (e.from !== e.to) { adj.get(e.from)!.add(e.to); adj.get(e.to)!.add(e.from); } });
  const comps = (skip?: string) => { const seen = new Set<string>(skip === undefined ? [] : [skip]); let n = 0; for (const k of nodes.keys()) { if (seen.has(k)) continue; n++; const q = [k]; seen.add(k); while (q.length) for (const x of adj.get(q.pop()!)!) if (!seen.has(x)) { seen.add(x); q.push(x); } } return n; };
  const base = comps(), spof = [...nodes.keys()].filter((k) => adj.get(k)!.size > 1 && comps(k) > base), lab = (k: string) => nodes.get(k)!.label, items: Check[] = [];
  if (spof.length) items.push(check("warning", `${plural(spof.length, "single point")} of failure`, `${spof.map(lab).join(", ")}. If one of these fails, part of the network is cut off.`, "Add a second path where availability matters."));
  if (base > 1) items.push(check("info", `${base} separate networks`, "Some devices have no path to each other. This is good for isolation if intended."));
  const lone = [...nodes.keys()].filter((k) => !adj.get(k)!.size); if (lone.length) items.push(check("info", "Unconnected devices", lone.map(lab).join(", ")));
  if (!items.length) items.push(check("success", "No single point of failure", "Removing any one device leaves the rest connected."));
  const g = [...nodes.values()].map((n) => ({ ...n, group: n.group ?? (spof.includes(n.id) ? "Critical link" : adj.get(n.id)!.size > 1 ? "Connected" : "Endpoint") }));
  return { blocks: [{ kind: "graph", label: "Topology", nodes: g, edges }, checks("Findings", items), ...table("Devices", ["Device", "Group", "Connections", "Neighbours"], g.map((n) => [n.label, n.group, adj.get(n.id)!.size, [...adj.get(n.id)!].map(lab).join(", ")]).sort((a, b) => (b[2] as number) - (a[2] as number)), { filename: "devices.csv", numeric: [2] })] };
};
export const runs: Record<string, Run> = { "ipv4-subnet": subnet, "ipv6-inspector": ipv6, cidr, "ip-validator": validator, "mac-formatter": macs, "network-speed": speed, "dns-zone": zone, "firewall-rules": firewall, "network-config-compare": netConfig, topology };
