import type { ToolMeta } from "../types";
import { area, file, maker, select, toggle } from "./shared";
const t = maker("network");
export const network: ToolMeta[] = [
  t(21, "ipv4-subnet", "IPv4 subnet calculator", "Work out the addresses in an IPv4 network and split it into smaller ones.", "ipv4 subnet mask cidr broadcast hosts split", {
    instructions: ["Enter an address with a prefix or mask.", "Optionally enter a longer prefix to split the network."],
    limitations: ["Up to 1,024 subnets are listed."],
    fields: [{ id: "input", label: "Network", type: "text", required: true, mono: true, placeholder: "192.0.2.0/24", maxLength: 60 }, { id: "split", label: "Split into prefix (optional)", type: "number", min: 0, max: 32, step: 1 }],
    example: { input: "192.0.2.77/24", split: 26 } }),
  t(22, "ipv6-inspector", "IPv6 inspector", "Compress, expand and explain an IPv6 address.", "ipv6 compress expand eui-64 link-local teredo", {
    instructions: ["Enter an IPv6 address, with or without a prefix.", "Optionally add a MAC address to build its EUI-64 address."],
    limitations: ["An address pattern can suggest a MAC address but does not prove it."],
    fields: [{ id: "input", label: "IPv6 address", type: "text", required: true, mono: true, maxLength: 100 }, { id: "mac", label: "MAC address (optional)", type: "text", mono: true, maxLength: 30 }],
    example: { input: "2001:db8:0:1:211:22ff:fe33:4455/64", mac: "00:11:22:33:44:55" } }),
  t(23, "cidr", "CIDR calculator", "Convert between ranges and CIDR blocks, merge lists and check what contains what.", "cidr range aggregate supernet contains ip", {
    instructions: ["Choose what to do.", "Enter one network, address or range per line."],
    limitations: ["Up to 5,000 lines. Results list the first 1,000 rows."],
    fields: [select("mode", "Task", [["to-range", "CIDR to address range"], ["to-cidr", "Address range to CIDR"], ["aggregate", "Merge into the fewest blocks"], ["contains", "Check containment"]]), area({ label: "Networks", placeholder: "192.0.2.0/24\n198.51.100.10 - 198.51.100.40", maxLength: 300_000 }), area({ id: "targets", label: "Addresses or networks to look for", required: true, rows: 4, maxLength: 300_000, showWhen: { field: "mode", in: ["contains"] } })],
    example: { mode: "aggregate", input: "192.0.2.0/25\n192.0.2.128/25\n198.51.100.10 - 198.51.100.17\n2001:db8::/33\n2001:db8:8000::/33" } }),
  t(24, "ip-validator", "IP address validator", "Check a list of IP addresses and say what kind each one is.", "ip validate ipv4 ipv6 private public bulk", {
    instructions: ["Paste addresses, one per line or separated by commas or spaces."],
    limitations: ["Does not look up location, ownership or reputation.", "Up to 10,000 addresses."],
    fields: [area({ label: "Addresses", maxLength: 500_000 })],
    example: { input: "192.0.2.1\n10.0.0.5\n2001:DB8:0:0::1\n256.1.1.1\n010.0.0.1\nfe80::1%eth0\n127.0.0.1" } }),
  t(25, "mac-formatter", "MAC address formatter", "Rewrite MAC addresses in every common style and read their flag bits.", "mac address ethernet oui randomised", {
    instructions: ["Paste one or more MAC addresses."],
    limitations: ["Does not look up the manufacturer.", "Up to 5,000 addresses."],
    fields: [area({ label: "MAC addresses", rows: 5, maxLength: 200_000 })],
    example: { input: "00-00-5E-00-53-01\n0200.5e10.0001\n01:00:5e:00:00:fb" } }),
  t(26, "network-speed", "Network speed converter", "Convert bandwidth units and estimate transfer times.", "bandwidth mbps gbps transfer time download speed", {
    instructions: ["Enter a speed and unit.", "Enter a file size to estimate the transfer time."],
    limitations: ["Times are estimates. Real transfers depend on latency, congestion and the other end."],
    fields: [{ id: "speed", label: "Speed", type: "number", required: true, default: 100, min: 0, step: 0.1 }, select("unit", "Speed unit", [["bps", "bit/s"], ["Kbps", "kbit/s"], ["Mbps", "Mbit/s"], ["Gbps", "Gbit/s"], ["Bps", "byte/s"], ["KBps", "kB/s"], ["MBps", "MB/s"], ["GBps", "GB/s"], ["MiBps", "MiB/s"], ["GiBps", "GiB/s"]], "Mbps"), { id: "size", label: "Transfer size", type: "number", default: 1, min: 0, step: 0.1 }, select("sizeUnit", "Size unit", [["MB", "MB"], ["MiB", "MiB"], ["GB", "GB"], ["GiB", "GiB"], ["TB", "TB"], ["TiB", "TiB"]], "GB"), { id: "overhead", label: "Protocol overhead (%)", type: "number", default: 5, min: 0, max: 90, step: 1 }],
    example: { speed: 100, unit: "Mbps", size: 10, sizeUnit: "GB", overhead: 5 } }),
  t(27, "dns-zone", "DNS zone file viewer", "Read a DNS zone file as a table and check it for common mistakes.", "dns zone bind records spf dmarc caa", {
    instructions: ["Paste a zone file or choose one.", "Add the domain if the file has no $ORIGIN line.", "Review the records and checks."],
    limitations: ["Reads only the file. It does not query live DNS.", "$INCLUDE and $GENERATE lines are reported, not followed.", "Up to 20,000 records."],
    fields: [{ id: "origin", label: "Domain (optional)", type: "text", placeholder: "example.com", maxLength: 255 }, area({ required: false, label: "Zone file", rows: 12 }), file({ accept: ".zone,.db,.txt" }, 5)],
    example: { input: "$ORIGIN example.com.\n$TTL 3600\n@ IN SOA ns1.example.com. hostmaster.example.com. (\n    2024010101 ; serial\n    7200 3600 1209600 300 )\n  IN NS ns1\n  IN NS ns2\n@ IN MX 10 mail\n@ IN TXT \"v=spf1 mx +all\"\nns1 IN A 192.0.2.1\nns2 IN A 192.0.2.2\nmail IN A 192.0.2.25\nwww 300 IN CNAME example.com.\nwww IN A 192.0.2.80\n*.dev IN A 10.0.0.5\n" } }),
  t(28, "firewall-rules", "Firewall rule viewer", "Read firewall rules and flag ones that are too open.", "firewall iptables rules acl ports exposure ufw", {
    instructions: ["Paste iptables-save output, a CSV export, or simple allow and deny lines.", "Review the findings, then the rule table."],
    limitations: ["A review aid, not a complete policy simulation. Address groups, NAT, zones and custom chains are not resolved.", "nftables and vendor-specific formats are only read if the lines look like allow or deny rules.", "Up to 5,000 rules."],
    fields: [select("format", "Format", [["auto", "Detect automatically"], ["iptables", "iptables-save"], ["csv", "CSV"], ["generic", "Allow and deny lines"]]), area({ required: false, label: "Rules", rows: 12 }), file({ accept: ".txt,.rules,.csv,.conf" }, 5)],
    example: { format: "auto", input: "*filter\n:INPUT ACCEPT [0:0]\n:FORWARD DROP [0:0]\n:OUTPUT ACCEPT [0:0]\n-A INPUT -i lo -j ACCEPT\n-A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT\n-A INPUT -p tcp -m tcp --dport 443 -j ACCEPT\n-A INPUT -p tcp -m tcp --dport 3389 -j ACCEPT\n-A INPUT -s 192.0.2.0/24 -p tcp -m tcp --dport 22 -j ACCEPT\n-A INPUT -j ACCEPT\n-A INPUT -p tcp --dport 8080 -j DROP\nCOMMIT\n" } }),
  t(29, "network-config-compare", "Network configuration comparison", "Compare two device configurations and highlight security-related changes.", "cisco router switch config diff change drift", {
    instructions: ["Paste the old and new configurations.", "Choose whether order and comments matter."],
    limitations: ["Ignoring order suits settings lists. Keep order on for access lists, where sequence changes meaning.", "Remove passwords and keys before sharing the result: lines are shown as written."], sensitive: true, timeoutMs: 15000,
    fields: [area({ id: "left", label: "Before" }), area({ id: "right", label: "After" }), toggle("ignoreOrder", "Ignore line order"), toggle("ignoreComments", "Ignore comments", true, "Lines starting with !, # or ;"), toggle("context", "Only show changes with 3 lines around them")],
    example: { left: "hostname edge-01\n!\ninterface Gi0/1\n ip address 192.0.2.1 255.255.255.0\n no shutdown\n!\nsnmp-server community example-ro RO\nline vty 0 4\n transport input ssh\n", right: "hostname edge-01\n!\ninterface Gi0/1\n ip address 192.0.2.1 255.255.255.0\n description uplink\n no shutdown\n!\nline vty 0 4\n transport input telnet ssh\n" } }),
  t(30, "topology", "Network topology visualiser", "Draw a network from a list of links and find single points of failure.", "topology graph network diagram links map", {
    instructions: ["Paste links as CSV (from,to,label) or JSON.", "In JSON, use {\"nodes\":[{\"id\",\"label\",\"group\"}],\"edges\":[{\"from\",\"to\",\"label\"}]}."],
    limitations: ["Up to 200 devices and 1,000 links.", "Links are treated as working in both directions."],
    fields: [area({ label: "Links", rows: 12, maxLength: 500_000 })],
    example: { input: "from,to,label\ninternet,firewall,WAN\nfirewall,core-switch,trunk\ncore-switch,web-01,VLAN 10\ncore-switch,db-01,VLAN 20\ncore-switch,access-switch,trunk\naccess-switch,laptop-01,VLAN 30\naccess-switch,printer-01,VLAN 30" } }),
];
