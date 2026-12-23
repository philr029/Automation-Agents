import { expect, test } from "vitest";
import { isPrivate, matches, observe, type Conversation, type Packet, type Summary } from "./observations";

const sum = (x: Partial<Summary>): Summary => ({ format: "pcap", link_types: [], packets: 0, bytes: 0, first: null, last: null, duration_seconds: 0, protocols: [], timeline: [], bucket_seconds: 1, top_sources: [], top_destinations: [], conversations: [], conversation_total: 0, dns_queries: [], ports: [], malformed: 0, warnings: [], ...x });
const talk = (x: Partial<Conversation>): Conversation => ({ a: "192.0.2.1", a_port: 5000, b: "192.0.2.5", b_port: 80, protocol: "TCP", packets: 1, bytes: 60, packets_a_to_b: 1, bytes_a_to_b: 60, first: null, last: null, ...x });
const syn = (n: number, at: number): Packet => ({ n, ts: new Date(at * 1000).toISOString(), src: "192.0.2.1", dst: "192.0.2.9", sport: 4000 + n, dport: 443, proto: "TCP", len: 60, info: "SYN payload 0 bytes" });
const kinds = (s: Summary, p: Packet[] = []) => observe(s, p).map((o) => o.id.split(" ")[0]);

test("an unanswered sweep of ports is noticed, with high confidence only when nothing replied", () => {
  const ports = [21, 22, 25, 139, 445, 1433, 3306, 3389].map((b_port) => talk({ b_port }));
  expect(observe(sum({ conversations: ports }))[0]).toMatchObject({ confidence: "high", filter: { host: "192.0.2.1", peer: "192.0.2.5" } });
  expect(observe(sum({ conversations: ports.map((c, i) => (i ? c : { ...c, packets: 2 })) }))[0].confidence).toBe("medium");
  expect(kinds(sum({ conversations: ports.slice(1) }))).toEqual([]);
});
test("generated DNS names under one parent are noticed, ordinary names are not", () => {
  const ask = (name: string) => ({ name, type: "A", count: 1, clients: ["192.0.2.1"] });
  expect(kinds(sum({ dns_queries: Array.from({ length: 15 }, (_, i) => ask(`${(1e8 + i * 7919).toString(16)}0.x.example`)) }))).toEqual(["dns"]);
  expect(kinds(sum({ dns_queries: Array.from({ length: 40 }, (_, i) => ask(`host${i}.x.example`)) }))).toEqual([]);
});
test("steady connections are noticed, uneven and very fast ones are not", () => {
  const run = (f: (i: number) => number) => kinds(sum({ packets: 10 }), Array.from({ length: 10 }, (_, i) => syn(i, 1_700_000_000 + f(i))));
  expect(run((i) => i * 60)).toEqual(["beat"]); expect(run((i) => i * i * 7)).toEqual([]); expect(run((i) => i)).toEqual([]);
});
test("cleartext ports need a reply", () => { expect(kinds(sum({ conversations: [talk({ packets: 9, packets_a_to_b: 5, bytes: 900 })] }))).toEqual(["clear"]); expect(kinds(sum({ conversations: [talk({ packets: 9, packets_a_to_b: 9, bytes: 900 })] }))).toEqual([]); });
test("nothing claims a compromise", () => { const all = JSON.stringify(observe(sum({ conversations: Array.from({ length: 12 }, (_, i) => talk({ b_port: 20 + i })) }))); expect(all).not.toMatch(/compromised|malicious|infected|attacker/i); });
test("filters combine", () => { const p = syn(3, 1_700_000_000); expect(matches(p, { host: "192.0.2.9", port: "443", q: "syn" })).toBe(true); expect(matches(p, { host: "192.0.2.9", peer: "192.0.2.8" })).toBe(false); expect(isPrivate("172.16.0.1")).toBe(true); expect(isPrivate("172.32.0.1")).toBe(false); });
