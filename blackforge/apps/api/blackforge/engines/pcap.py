"""Summarise packet captures without exposing payloads.

The pcap and pcapng containers are read by a small bounds-checked reader here, because a hostile
length field must never cause a large allocation. dpkt decodes the packets themselves.
"""

from __future__ import annotations

import os
import struct
from array import array
from collections import Counter
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any, BinaryIO

import dpkt
from pydantic import BaseModel, Field

from . import sandbox
from ._common import ParseFailure, clean

MAX_BYTES = 256 * 1024 * 1024
MAX_PACKETS = 500_000
MAX_CAPTURE = 262_144
MAX_BLOCK = 16 * 1024 * 1024
MAX_BUCKETS = 120
MAX_CONVERSATIONS = 500
MAX_INDEX = 5_000
MAX_TRACKED = 100_000
MAX_DNS = 500
TOP = 25
LATEST = 4_102_444_800  # 2100-01-01


class Counted(BaseModel):
    name: str
    packets: int
    bytes: int


class Bucket(BaseModel):
    start: datetime
    packets: int
    bytes: int


class Conversation(BaseModel):
    a: str
    a_port: int | None
    b: str
    b_port: int | None
    protocol: str
    packets: int
    bytes: int
    packets_a_to_b: int
    bytes_a_to_b: int
    first: datetime | None
    last: datetime | None


class DnsQuery(BaseModel):
    name: str
    type: str
    count: int
    clients: list[str]


class PortCount(BaseModel):
    port: int
    protocol: str
    packets: int
    service: str | None


class PacketRow(BaseModel):
    n: int
    ts: datetime | None
    src: str | None
    dst: str | None
    sport: int | None
    dport: int | None
    proto: str
    len: int
    info: str


class PcapSummary(BaseModel):
    format: str
    link_types: list[str]
    packets: int
    bytes: int
    """Bytes on the wire, as recorded in the capture, not bytes stored."""
    first: datetime | None
    last: datetime | None
    duration_seconds: float
    protocols: list[Counted]
    timeline: list[Bucket]
    bucket_seconds: float
    top_sources: list[Counted]
    top_destinations: list[Counted]
    conversations: list[Conversation]
    conversation_total: int
    dns_queries: list[DnsQuery]
    ports: list[PortCount]
    """Counted by the lower port of each TCP/UDP packet, which is usually the service."""
    index: list[PacketRow]
    malformed: int
    warnings: list[str] = Field(default_factory=list)


_SERVICES = {
    20: "FTP data", 21: "FTP", 22: "SSH", 23: "Telnet", 25: "SMTP", 53: "DNS", 67: "DHCP", 68: "DHCP", 80: "HTTP",
    88: "Kerberos", 110: "POP3", 123: "NTP", 135: "RPC", 137: "NetBIOS", 138: "NetBIOS", 139: "NetBIOS", 143: "IMAP",
    161: "SNMP", 389: "LDAP", 443: "HTTPS", 445: "SMB", 465: "SMTPS", 514: "Syslog", 587: "SMTP submission",
    636: "LDAPS", 853: "DNS over TLS", 993: "IMAPS", 995: "POP3S", 1433: "SQL Server", 1883: "MQTT", 3306: "MySQL",
    3389: "RDP", 5353: "mDNS", 5432: "PostgreSQL", 5985: "WinRM", 6379: "Redis", 8080: "HTTP alternate",
}  # fmt: skip
_DNS_TYPES = {1: "A", 2: "NS", 5: "CNAME", 6: "SOA", 10: "NULL", 12: "PTR", 15: "MX", 16: "TXT", 28: "AAAA", 33: "SRV",
              35: "NAPTR", 43: "DS", 48: "DNSKEY", 64: "SVCB", 65: "HTTPS", 252: "AXFR", 255: "ANY", 257: "CAA"}  # fmt: skip
_LINKS = {0: "Loopback", 1: "Ethernet", 12: "Raw IP", 14: "Raw IP", 101: "Raw IP", 108: "Loopback", 113: "Linux cooked",
          228: "Raw IPv4", 229: "Raw IPv6", 276: "Linux cooked v2"}  # fmt: skip

Packet = tuple[float | None, int, int, bytes]
"""(timestamp, wire length, link type, captured bytes)"""


class _Warnings(list[str]):
    def add(self, message: str) -> None:
        if message not in self:
            self.append(message)


def _stamp(seconds: float) -> float | None:
    return seconds if 0 < seconds < LATEST else None


def _read_pcap(handle: BinaryIO, magic: bytes, warnings: _Warnings) -> Iterator[Packet]:
    order = "<" if magic in (b"\xd4\xc3\xb2\xa1", b"\x4d\x3c\xb2\xa1") else ">"
    divisor = 1e9 if magic in (b"\x4d\x3c\xb2\xa1", b"\xa1\xb2\x3c\x4d") else 1e6
    header = handle.read(20)
    if len(header) < 20:
        raise ParseFailure("The capture ends inside its file header.")
    link = struct.unpack(order + "HHiIII", header)[5] & 0x0FFFFFFF
    while True:
        record = handle.read(16)
        if not record:
            return
        if len(record) < 16:
            warnings.add("The capture is cut off at the end.")
            return
        seconds, fraction, stored, wire = struct.unpack(order + "IIII", record)
        if stored > MAX_CAPTURE:
            warnings.add("A packet has an impossible length, so reading stopped there.")
            return
        data = handle.read(stored)
        if len(data) < stored:
            warnings.add("The capture is cut off at the end.")
            return
        yield _stamp(seconds + fraction / divisor), max(wire, stored), link, data


def _read_pcapng(handle: BinaryIO, warnings: _Warnings) -> Iterator[Packet]:
    order = "<"
    interfaces: list[tuple[int, float]] = []
    first = True
    while True:
        head = b"\x0a\x0d\x0d\x0a" + handle.read(4) if first else handle.read(8)
        if not head:
            return
        if len(head) < 8:
            warnings.add("The capture is cut off at the end.")
            return
        section = head[:4] == b"\x0a\x0d\x0d\x0a"
        first = False
        prefix = b""
        if section:
            # The byte-order mark follows the length, so it has to be read before the length is trusted.
            prefix = handle.read(4)
            if prefix == b"\x4d\x3c\x2b\x1a":
                order = "<"
            elif prefix == b"\x1a\x2b\x3c\x4d":
                order = ">"
            else:
                raise ParseFailure("The capture has an invalid section header.")
            interfaces = []
        kind, length = struct.unpack(order + "II", head)
        if length < 12 + len(prefix) or length % 4 or length > MAX_BLOCK:
            warnings.add("A block has an impossible length, so reading stopped there.")
            return
        body = prefix + handle.read(length - 8 - len(prefix))
        if len(body) < length - 8:
            warnings.add("The capture is cut off at the end.")
            return
        body = body[:-4]
        if section:
            continue
        if kind == 1 and len(body) >= 8:  # interface description
            if len(interfaces) < 1024:
                interfaces.append((struct.unpack_from(order + "H", body)[0], _resolution(body[8:], order)))
        elif kind in (2, 6) and len(body) >= 20:  # packet, enhanced packet
            if kind == 6:
                interface, high, low, stored, wire = struct.unpack_from(order + "IIIII", body)
            else:
                interface, _, high, low, stored, wire = struct.unpack_from(order + "HHIIII", body)
            if interface >= len(interfaces) or stored > len(body) - 20:
                warnings.add("Some packet blocks were inconsistent and were skipped.")
                continue
            link, unit = interfaces[interface]
            yield _stamp(((high << 32) | low) * unit), max(wire, stored), link, body[20 : 20 + min(stored, MAX_CAPTURE)]
        elif kind == 3 and len(body) >= 4 and interfaces:  # simple packet: no timestamp
            wire = struct.unpack_from(order + "I", body)[0]
            yield None, wire, interfaces[0][0], body[4 : 4 + min(wire, MAX_CAPTURE)]


def _resolution(options: bytes, order: str) -> float:
    position = 0
    while position + 4 <= len(options):
        code, length = struct.unpack_from(order + "HH", options, position)
        if code == 0:
            break
        if code == 9 and length >= 1 and position + 4 < len(options):
            value = options[position + 4]
            return 2.0 ** -(value & 0x7F) if value & 0x80 else 10.0 ** -min(value, 30)
        position += 4 + length + (-length % 4)
    return 1e-6


def _packets(handle: BinaryIO, warnings: _Warnings) -> tuple[str, Iterator[Packet]]:
    magic = handle.read(4)
    if magic in (b"\xd4\xc3\xb2\xa1", b"\xa1\xb2\xc3\xd4", b"\x4d\x3c\xb2\xa1", b"\xa1\xb2\x3c\x4d"):
        return "pcap", _read_pcap(handle, magic, warnings)
    if magic == b"\x0a\x0d\x0d\x0a":
        return "pcapng", _read_pcapng(handle, warnings)
    raise ParseFailure("This is not a pcap or pcapng capture.")


def _mac(raw: bytes) -> str:
    return ":".join(f"{byte:02x}" for byte in raw)


def _ip(raw: bytes) -> str:
    import ipaddress

    return str(ipaddress.ip_address(raw))


def _network(link: int, data: bytes) -> tuple[Any, str, str | None, str | None]:
    """Return (network-layer object, name when it is not IP, link source, link destination)."""
    if link == 1:
        frame = dpkt.ethernet.Ethernet(data)
        return frame.data, f"EtherType 0x{frame.type:04x}", _mac(frame.src), _mac(frame.dst)
    if link in (113, 276):
        offset, at = (16, 14) if link == 113 else (20, 0)
        kind = struct.unpack_from(">H", data, at)[0]
        payload = data[offset:]
        if kind == 0x0806:
            return dpkt.arp.ARP(payload), "ARP", None, None
        if kind not in (0x0800, 0x86DD):
            return None, f"EtherType 0x{kind:04x}", None, None
        data = payload
    elif link in (0, 108):
        data = data[4:]
    elif link not in (12, 14, 101, 228, 229):
        return None, f"Link type {link}", None, None
    version = data[0] >> 4
    if version == 4:
        return dpkt.ip.IP(data), "", None, None
    if version == 6:
        return dpkt.ip6.IP6(data), "", None, None
    return None, "Unknown", None, None


def _question(data: bytes) -> tuple[str, str] | None:
    """Read the first question of a DNS query. Responses are ignored so that nothing counts twice."""
    if len(data) < 17 or data[2] & 0x80 or struct.unpack_from(">H", data, 4)[0] == 0:
        return None
    labels: list[str] = []
    position = 12
    while position < len(data) and position < 12 + 255:
        size = data[position]
        position += 1
        if size == 0:
            break
        if size > 63 or position + size > len(data):
            return None
        labels.append("".join(chr(b) if 0x21 <= b <= 0x7E else f"\\{b:03d}" for b in data[position : position + size]))
        position += size
    else:
        return None
    if position + 4 > len(data):
        return None
    kind = struct.unpack_from(">H", data, position)[0]
    return (".".join(labels).lower() or "."), _DNS_TYPES.get(kind, f"TYPE{kind}")


_FLAGS = ((0x02, "SYN"), (0x10, "ACK"), (0x01, "FIN"), (0x04, "RST"), (0x08, "PSH"), (0x20, "URG"))


class _Decoded:
    __slots__ = ("dport", "dst", "info", "proto", "query", "sport", "src")

    def __init__(self) -> None:
        self.src: str | None = None
        self.dst: str | None = None
        self.sport: int | None = None
        self.dport: int | None = None
        self.proto = "Unknown"
        self.info = ""
        self.query: tuple[str, str] | None = None


def _decode(link: int, data: bytes) -> _Decoded:
    out = _Decoded()
    network, other, out.src, out.dst = _network(link, data)
    if isinstance(network, dpkt.arp.ARP):
        out.proto = "ARP"
        if len(network.spa) == 4 and len(network.tpa) == 4:
            out.src, out.dst = _ip(network.spa), _ip(network.tpa)
            out.info = f"who has {out.dst}" if network.op == 1 else f"{out.src} is at {_mac(network.sha)}"
        return out
    if not isinstance(network, dpkt.ip.IP | dpkt.ip6.IP6):
        out.proto = other or "Unknown"
        return out
    out.src, out.dst = _ip(network.src), _ip(network.dst)
    body = network.data
    if isinstance(body, dpkt.tcp.TCP | dpkt.udp.UDP):
        tcp = isinstance(body, dpkt.tcp.TCP)
        out.proto = "TCP" if tcp else "UDP"
        out.sport, out.dport = body.sport, body.dport
        payload = bytes(body.data)
        if tcp:
            out.info = " ".join(name for bit, name in _FLAGS if body.flags & bit) + f" payload {len(payload)} bytes"
        else:
            out.info = f"payload {len(payload)} bytes"
        if out.dport in (53, 5353):
            out.query = _question(payload[2:] if tcp else payload)
            if out.query:
                out.info = f"DNS query {out.query[1]} {out.query[0]}"
    elif isinstance(body, dpkt.icmp.ICMP | dpkt.icmp6.ICMP6):
        out.proto = "ICMP" if isinstance(body, dpkt.icmp.ICMP) else "ICMPv6"
        out.info = f"type {body.type} code {body.code}"
    else:
        number = network.p
        out.proto = {1: "ICMP", 2: "IGMP", 6: "TCP", 17: "UDP", 47: "GRE", 50: "ESP", 51: "AH", 58: "ICMPv6", 89: "OSPF",
                     132: "SCTP"}.get(number, f"IP protocol {number}")  # fmt: skip
        out.info = "fragment or truncated" if number in (1, 6, 17, 58) else ""
    return out


def _when(value: float | None) -> datetime | None:
    return datetime.fromtimestamp(value, UTC) if value is not None else None


def summarise_pcap(
    handle: BinaryIO, *, max_packets: int = MAX_PACKETS, max_index: int = MAX_INDEX, max_bytes: int = MAX_BYTES
) -> PcapSummary:
    """Summarise a capture in this process. Use ``summarise_pcap_isolated`` for uploads."""
    size = handle.seek(0, os.SEEK_END)
    handle.seek(0)
    if size > max_bytes:
        raise ParseFailure(f"The capture is larger than the {max_bytes // (1024 * 1024) or 1} MB limit.")
    max_index = min(max_index, MAX_INDEX)
    warnings = _Warnings()
    name, packets = _packets(handle, warnings)

    times, lengths = array("d"), array("Q")
    protocols: dict[str, list[int]] = {}
    sources: dict[str, list[int]] = {}
    destinations: dict[str, list[int]] = {}
    flows: dict[tuple, list] = {}
    queries: dict[tuple[str, str], list] = {}
    ports: Counter[tuple[int, str]] = Counter()
    links: dict[str, None] = {}
    index: list[PacketRow] = []
    count = total = malformed = undated = 0

    def tally(table: dict[str, list[int]], key: str | None, wire: int) -> None:
        if key is None:
            return
        entry = table.get(key)
        if entry is None:
            if len(table) >= MAX_TRACKED:
                warnings.add("There were too many distinct addresses to count them all.")
                return
            entry = table[key] = [0, 0]
        entry[0] += 1
        entry[1] += wire

    for when, wire, link, data in packets:
        if count >= max_packets:
            warnings.add(f"Only the first {max_packets:,} packets were read.")
            break
        count += 1
        total += wire
        links[_LINKS.get(link, f"Link type {link}")] = None
        if when is None:
            undated += 1
        else:
            times.append(when)
            lengths.append(wire)
        try:
            packet = _decode(link, data)
        except Exception:  # dpkt raises many error types on malformed input; none may stop the summary
            malformed += 1
            packet = _Decoded()
            packet.proto, packet.info = "Malformed", "could not be decoded"
        tally(protocols, packet.proto, wire)
        tally(sources, packet.src, wire)
        tally(destinations, packet.dst, wire)
        if packet.sport is not None and packet.dport is not None:
            ports[min(packet.sport, packet.dport), packet.proto] += 1
        if packet.src and packet.dst and packet.proto != "ARP":
            left, right = (packet.src, packet.sport or 0), (packet.dst, packet.dport or 0)
            forward = left <= right
            key = (left, right, packet.proto) if forward else (right, left, packet.proto)
            flow = flows.get(key)
            if flow is None:
                if len(flows) >= MAX_TRACKED:
                    warnings.add("There were too many conversations to track them all.")
                else:
                    # packets, bytes, first, last, opened by the lower endpoint, packets and bytes of the opener
                    flow = flows[key] = [0, 0, when, when, forward, 0, 0, packet.sport is not None]
            if flow is not None:
                flow[0] += 1
                flow[1] += wire
                if when is not None:
                    flow[2] = when if flow[2] is None else min(flow[2], when)
                    flow[3] = when if flow[3] is None else max(flow[3], when)
                if forward == flow[4]:
                    flow[5] += 1
                    flow[6] += wire
        if packet.query:
            entry = queries.get(packet.query)
            if entry is None and len(queries) < MAX_TRACKED:
                entry = queries[packet.query] = [0, {}]
            if entry is not None:
                entry[0] += 1
                if packet.src and len(entry[1]) < 20:
                    entry[1][packet.src] = None
        if len(index) < max_index:
            index.append(PacketRow(
                n=count, ts=_when(when), src=packet.src, dst=packet.dst, sport=packet.sport, dport=packet.dport,
                proto=packet.proto, len=wire, info=clean(packet.info, 200) or "",
            ))  # fmt: skip

    if count == 0:
        raise ParseFailure("The capture contains no readable packets.")
    if malformed:
        warnings.add(f"{malformed:,} packets could not be decoded.")
    if undated:
        warnings.add(f"{undated:,} packets have no usable timestamp and are not on the timeline.")
    if count > len(index):
        warnings.add(f"The packet list shows the first {len(index):,} of {count:,} packets.")
    if len(flows) > MAX_CONVERSATIONS:
        warnings.add(f"Showing the {MAX_CONVERSATIONS} largest of {len(flows):,} conversations.")

    first, last = (min(times), max(times)) if times else (None, None)
    span = last - first if first is not None and last is not None else 0.0
    timeline, width = _timeline(times, lengths, first, span)

    def ranked(table: dict[str, list[int]], limit: int) -> list[Counted]:
        rows = sorted(table.items(), key=lambda row: (-row[1][1], row[0]))[:limit]
        return [Counted(name=key, packets=value[0], bytes=value[1]) for key, value in rows]

    conversations = []
    for (low, high, proto), flow in sorted(flows.items(), key=lambda row: (-row[1][1], row[0]))[:MAX_CONVERSATIONS]:
        a, b = (low, high) if flow[4] else (high, low)
        conversations.append(Conversation(
            a=a[0], a_port=a[1] if flow[7] else None, b=b[0], b_port=b[1] if flow[7] else None, protocol=proto,
            packets=flow[0], bytes=flow[1], packets_a_to_b=flow[5], bytes_a_to_b=flow[6],
            first=_when(flow[2]), last=_when(flow[3]),
        ))  # fmt: skip
    return PcapSummary(
        format=name, link_types=list(links), packets=count, bytes=total, first=_when(first), last=_when(last),
        duration_seconds=round(span, 6), protocols=ranked(protocols, 50), timeline=timeline, bucket_seconds=width,
        top_sources=ranked(sources, TOP), top_destinations=ranked(destinations, TOP),
        conversations=conversations, conversation_total=len(flows),
        dns_queries=[
            DnsQuery(name=key[0], type=key[1], count=value[0], clients=list(value[1]))
            for key, value in sorted(queries.items(), key=lambda row: (-row[1][0], row[0]))[:MAX_DNS]
        ],
        ports=[
            PortCount(port=port, protocol=proto, packets=number, service=_SERVICES.get(port))
            for (port, proto), number in sorted(ports.items(), key=lambda row: (-row[1], row[0]))[:50]
        ],
        index=index, malformed=malformed, warnings=list(warnings),
    )  # fmt: skip


def _timeline(times: array, lengths: array, first: float | None, span: float) -> tuple[list[Bucket], float]:
    if first is None:
        return [], 0.0
    width = max(span / MAX_BUCKETS, 1.0) if span > 0 else 1.0
    slots = min(MAX_BUCKETS, int(span / width) + 1)
    packets, sizes = [0] * slots, [0] * slots
    for when, wire in zip(times, lengths, strict=True):
        slot = min(slots - 1, int((when - first) / width))
        packets[slot] += 1
        sizes[slot] += wire
    buckets = [
        Bucket(start=datetime.fromtimestamp(first + slot * width, UTC), packets=packets[slot], bytes=sizes[slot])
        for slot in range(slots)
    ]
    return buckets, round(width, 6)


def sandbox_entry(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    allowed = {"max_packets", "max_index", "max_bytes"}
    limits = {key: int(value) for key, value in args.items() if key in allowed}
    return summarise_pcap(handle, **limits).model_dump(mode="json")


def summarise_pcap_isolated(
    path: str | os.PathLike[str], *, max_packets: int = MAX_PACKETS, **limits: Any
) -> tuple[PcapSummary, dict[str, bool]]:
    """Summarise an untrusted capture in the sandbox. Returns (summary, isolation report)."""
    limits.setdefault("cpu_seconds", 60)
    limits.setdefault("wall_seconds", 90)
    reply = sandbox.run_isolated("pcap.summarise", path, {"max_packets": max_packets}, **limits)
    return PcapSummary.model_validate(reply["result"]), reply["isolation"]
