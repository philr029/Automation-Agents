/** The capture engine's shapes, and cautious observations worked out from them in the browser. */
export interface Counted { name: string; packets: number; bytes: number }
export interface Conversation { a: string; a_port: number | null; b: string; b_port: number | null; protocol: string; packets: number; bytes: number; packets_a_to_b: number; bytes_a_to_b: number; first: string | null; last: string | null }
export interface Packet { n: number; ts: string | null; src: string | null; dst: string | null; sport: number | null; dport: number | null; proto: string; len: number; info: string }
export interface Summary { format: string; link_types: string[]; packets: number; bytes: number; first: string | null; last: string | null; duration_seconds: number; protocols: Counted[]; timeline: { start: string; packets: number; bytes: number }[]; bucket_seconds: number; top_sources: Counted[]; top_destinations: Counted[]; conversations: Conversation[]; conversation_total: number; dns_queries: { name: string; type: string; count: number; clients: string[] }[]; ports: { port: number; protocol: string; packets: number; service: string | null }[]; malformed: number; warnings: string[]; isolation?: Record<string, boolean> }
export interface Capture { id: string; file_id: string | null; name: string; description: string | null; status: string; error: string | null; summary: Partial<Summary>; packets?: Packet[]; is_demo: boolean; created_at: string }
export interface PacketFilter { host?: string; peer?: string; port?: string; proto?: string; q?: string }
export interface Observation { id: string; title: string; detail: string; confidence: "low" | "medium" | "high"; reason: string; benign: string[]; filter?: PacketFilter }

export const isPrivate = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(ip) || /^(::1$|f[cd]|fe[89ab])/i.test(ip);
export const matches = (p: Packet, f: PacketFilter) => {
  if (f.proto && p.proto !== f.proto) return false;
  if (f.host && p.src !== f.host && p.dst !== f.host) return false;
  if (f.peer && p.src !== f.peer && p.dst !== f.peer) return false;
  if (f.port && String(p.sport) !== f.port && String(p.dport) !== f.port) return false;
  return !f.q || `${p.n} ${p.src ?? ""} ${p.dst ?? ""} ${p.sport ?? ""} ${p.dport ?? ""} ${p.proto} ${p.info}`.toLowerCase().includes(f.q.toLowerCase());
};
const CLEAR: Record<number, string> = { 21: "FTP", 23: "Telnet", 80: "HTTP", 110: "POP3", 143: "IMAP", 389: "LDAP" };
export const LIMITS = { sweepPorts: 8, sweepHosts: 12, dnsNames: 15, dnsLabel: 8, beats: 8, spread: 0.2, clearBytes: 200 };
const list = (xs: (string | number)[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.join(", "));
const group = <T,>(xs: T[], key: (x: T) => string | null) => { const m = new Map<string, T[]>(); for (const x of xs) { const k = key(x); if (k !== null) { const g = m.get(k); if (g) g.push(x); else m.set(k, [x]); } } return m; };

/** Each one says what was counted. None of them can say why it happened. */
export function observe(s: Summary, packets: Packet[] = []): Observation[] {
  const out: Observation[] = [], partial = packets.length < s.packets, tcp = s.conversations.filter((c) => c.protocol === "TCP" && c.b_port !== null);
  // Short conversations only: a busy client legitimately holds long ones on several ports.
  const brief = tcp.filter((c) => c.packets <= 6);
  for (const [k, cs] of group(brief, (c) => `${c.a} ${c.b}`)) {
    const ports = [...new Set(cs.map((c) => c.b_port!))].sort((x, y) => x - y); if (ports.length < LIMITS.sweepPorts) continue; const [a, b] = k.split(" "), quiet = cs.filter((c) => c.packets === c.packets_a_to_b).length;
    out.push({ id: `ports ${k}`, title: `${a} tried ${ports.length} TCP ports on ${b}`, detail: `Ports ${list(ports, 12)}. ${quiet === cs.length ? "None" : `${quiet} of ${cs.length}`} of these short conversations ${quiet === cs.length ? "had a reply" : "had no reply"} in the capture. This pattern is consistent with a port scan.`, confidence: quiet === cs.length ? "high" : "medium", reason: quiet === cs.length ? "The attempts are recorded directly, and none was answered. Who ran them, and why, is not recorded." : "The attempts are recorded, but some were answered, which also fits normal use of several services.", benign: ["A vulnerability scanner or asset inventory you run", "Monitoring that checks many services", "An administrator testing a firewall change"], filter: { host: a, peer: b } });
  }
  for (const [k, cs] of group(brief, (c) => `${c.a} ${c.b_port}`)) {
    const hosts = [...new Set(cs.map((c) => c.b))]; if (hosts.length < LIMITS.sweepHosts) continue; const [a, port] = k.split(" ");
    out.push({ id: `hosts ${k}`, title: `${a} contacted ${hosts.length} addresses on TCP port ${port}`, detail: `The conversations were short. Addresses include ${list(hosts)}. This is consistent with a search for one service across the network.`, confidence: "medium", reason: "The connections are recorded, but many ordinary programs also contact numerous addresses on one port.", benign: ["Web browsing, when the port is 80 or 443", "A management server contacting its clients", "Network discovery by monitoring software"], filter: { host: a, port } });
  }
  const parents = group(s.dns_queries.filter((d) => d.name.split(".").length > 2), (d) => d.name.split(".").slice(1).join("."));
  for (const [parent, ds] of parents) {
    const labels = ds.map((d) => d.name.split(".")[0]), odd = labels.filter((l) => l.length >= LIMITS.dnsLabel && /\d/.test(l)); if (odd.length < LIMITS.dnsNames) continue; const clients = [...new Set(ds.flatMap((d) => d.clients))];
    out.push({ id: `dns ${parent}`, title: `${odd.length} different generated-looking names looked up under ${parent}`, detail: `Asked by ${list(clients)}. Examples: ${list(odd, 3)}. This is consistent with data carried in DNS names, and with several ordinary services.`, confidence: "medium", reason: "The lookups are recorded directly. Whether a name is generated is judged only from its length and digits, and answers are not analysed.", benign: ["Antivirus or reputation lookups", "Content delivery and advertising networks", "Mail filtering and tracking services"], filter: { q: parent } });
  }
  const starts = packets.filter((p) => p.proto === "TCP" && p.ts && /^SYN payload/.test(p.info));
  for (const [k, ps] of group(starts, (p) => `${p.src} ${p.dst} ${p.dport}`)) {
    if (ps.length < LIMITS.beats) continue; const t = ps.map((p) => +new Date(p.ts!) / 1000).sort((x, y) => x - y), gaps = t.slice(1).map((x, i) => x - t[i]), mean = gaps.reduce((x, y) => x + y, 0) / gaps.length; if (mean < 5) continue;
    const spread = Math.sqrt(gaps.reduce((x, y) => x + (y - mean) ** 2, 0) / gaps.length) / mean; if (spread > LIMITS.spread) continue; const [a, b, port] = k.split(" ");
    out.push({ id: `beat ${k}`, title: `${a} connected to ${b}:${port} about every ${mean < 120 ? `${Math.round(mean)} seconds` : `${Math.round(mean / 60)} minutes`}`, detail: `${ps.length} connections with a steady gap (${Math.round(spread * 100)}% variation). Regular timing is consistent with software checking in on a schedule, whatever that software is.`, confidence: "low", reason: `Timing alone separates people from software, not wanted software from unwanted.${partial ? " Only the packets kept in the list were checked." : ""}`, benign: ["Update checks and telemetry", "Monitoring agents", "Mail, chat and sync clients"], filter: { host: a, peer: b, port } });
  }
  for (const [port, cs] of group(tcp.filter((c) => CLEAR[c.b_port!] && c.packets > c.packets_a_to_b && c.bytes >= LIMITS.clearBytes), (c) => String(c.b_port))) {
    const ends = [...new Set(cs.map((c) => c.b))];
    out.push({ id: `clear ${port}`, title: `Two-way traffic on the usual ${CLEAR[+port]} port`, detail: `${cs.length} ${cs.length === 1 ? "conversation" : "conversations"} with ${list(ends)} on TCP port ${port}. ${CLEAR[+port]} does not encrypt by default, so sign-ins and content could be readable on the network.`, confidence: "medium", reason: "The port and the replies are recorded. The protocol is assumed from the port number, and contents are not inspected.", benign: ["The connection may switch to TLS after it opens", "A different service may be using this port", "HTTP that only redirects to HTTPS"], filter: { port } });
  }
  return out.slice(0, 30);
}
