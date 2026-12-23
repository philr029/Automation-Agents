import io
import random
import struct

import dpkt
import pytest

from blackforge.engines import ParseFailure, ParserError, build_sample, summarise_pcap, summarise_pcap_isolated

HEADER = struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)


def record(data, stored=None, wire=None, ts=1_768_294_800):
    return struct.pack("<IIII", ts, 0, len(data) if stored is None else stored, wire or len(data)) + data


def frames():
    return [(ts, data) for ts, data in dpkt.pcap.Reader(io.BytesIO(build_sample("pcap")))]


def test_sample_summary(tmp_path):
    path = tmp_path / "a.pcap"
    path.write_bytes(build_sample("pcap"))
    summary, isolation = summarise_pcap_isolated(path)
    assert isolation["rlimits"]
    assert (summary.format, summary.link_types, summary.malformed) == ("pcap", ["Ethernet"], 0)
    assert summary.packets == len(frames()) == len(summary.index)
    assert summary.bytes == sum(len(data) for _, data in frames())
    assert sum(b.packets for b in summary.timeline) == summary.packets
    assert len(summary.timeline) <= 120
    assert {c.name: c.packets for c in summary.protocols} == {"TCP": 88, "UDP": 72}
    names = {query.name: query for query in summary.dns_queries}
    assert (names["www.example.com"].count, names["www.example.com"].type) == (2, "A")  # responses are not counted
    assert names["www.example.com"].clients == ["192.0.2.20"]


def test_conversations_are_bidirectional():
    summary = summarise_pcap(io.BytesIO(build_sample("pcap")))
    top = next(c for c in summary.conversations if c.a_port == 50_000)
    assert (top.a, top.b, top.b_port) == ("192.0.2.20", "198.51.100.80", 443)  # the opener comes first
    assert (top.packets, top.packets_a_to_b) == (13, 7)
    assert 0 < top.bytes_a_to_b < top.bytes


def test_payloads_never_appear():
    frame = bytearray(frames()[4][1]) + b"SECRETPAYLOAD"
    text = summarise_pcap(io.BytesIO(HEADER + record(bytes(frame)))).model_dump_json()
    assert "SECRET" not in text


def test_pcapng_gives_the_same_answer():
    out = io.BytesIO()
    writer = dpkt.pcapng.Writer(out)
    for ts, data in frames():
        writer.writepkt(data, ts=ts)
    left = summarise_pcap(io.BytesIO(out.getvalue()))
    right = summarise_pcap(io.BytesIO(build_sample("pcap")))
    assert left.format == "pcapng"
    assert (left.packets, left.bytes, left.dns_queries) == (right.packets, right.bytes, right.dns_queries)
    assert abs((left.first - right.first).total_seconds()) < 0.001


def test_packet_caps():
    summary = summarise_pcap(io.BytesIO(build_sample("pcap")), max_packets=50, max_index=10)
    assert (summary.packets, len(summary.index)) == (50, 10)
    assert any("first 50 packets" in warning for warning in summary.warnings)


def test_conversation_cap():
    data = [
        bytes(dpkt.ethernet.Ethernet(type=0x0800, data=dpkt.ip.IP(
            src=b"\xc0\x00\x02\x01", dst=b"\xc0\x00\x02\x02", p=17, len=28,
            data=dpkt.udp.UDP(sport=1000 + n, dport=9, ulen=8)))) for n in range(700)
    ]  # fmt: skip
    summary = summarise_pcap(io.BytesIO(HEADER + b"".join(map(record, data))))
    assert (len(summary.conversations), summary.conversation_total) == (500, 700)


@pytest.mark.parametrize("data", [
    b"", b"nope", b"\xd4\xc3\xb2\xa1", HEADER, HEADER + b"\x00" * 5, HEADER + record(b"x", stored=0xFFFFFFFF),
    b"\x0a\x0d\x0d\x0a" + b"\xff" * 40, b"\x0a\x0d\x0d\x0a" + struct.pack("<II", 0xFFFFFFFC, 0x1A2B3C4D),
    b"\x0a\x0d\x0d\x0a" + struct.pack("<II", 0, 0x1A2B3C4D),
], ids=range(9))  # fmt: skip
def test_unreadable_captures_fail_cleanly(data, tmp_path):
    with pytest.raises(ParseFailure):
        summarise_pcap(io.BytesIO(data))
    path = tmp_path / "bad.pcap"
    path.write_bytes(data)
    with pytest.raises(ParserError):
        summarise_pcap_isolated(path)


def test_corrupt_length_and_truncation_keep_earlier_packets():
    good = record(frames()[0][1])
    huge = summarise_pcap(io.BytesIO(HEADER + good + record(b"x", stored=0x7FFFFFFF)))
    assert huge.packets == 1
    assert any("impossible length" in warning for warning in huge.warnings)
    cut = summarise_pcap(io.BytesIO(build_sample("pcap")[:-20]))
    assert cut.packets == len(frames()) - 1
    assert any("cut off" in warning for warning in cut.warnings)


def test_garbage_packets_are_counted_not_fatal():
    rng = random.Random(3)
    data = b"".join(record(rng.randbytes(rng.randrange(0, 90))) for _ in range(300))
    ip = b"".join(record(b"\x02" * 12 + b"\x08\x00\x45" + rng.randbytes(40)) for _ in range(300))
    summary = summarise_pcap(io.BytesIO(HEADER + data + ip))
    assert summary.packets == 600
    assert summary.malformed > 0


def test_dns_label_games():
    def query(name):
        udp = struct.pack(">HHHH", 5000, 53, 0, 0) + b"\x00\x01\x01\x00\x00\x01" + b"\x00" * 6 + name
        udp = udp[:4] + struct.pack(">H", len(udp)) + udp[6:]
        ip = dpkt.ip.IP(src=b"\xc0\x00\x02\x01", dst=b"\xc0\x00\x02\x02", p=17, data=udp)
        ip.len = 20 + len(udp)
        return record(b"\x02" * 12 + b"\x08\x00" + bytes(ip))

    tail = b"\x00\x01\x00\x01"
    cases = [b"\xc0\x0c" + tail, b"\x3fab", b"\x01a" * 400, b"\x05a\x1b.\xe2z\x00" + tail]
    summary = summarise_pcap(io.BytesIO(HEADER + b"".join(map(query, cases))))
    assert [q.name for q in summary.dns_queries] == ["a\\027.\\226z"]


def test_mutated_captures_never_raise_anything_else():
    rng = random.Random(11)
    base = build_sample("pcap")
    for _ in range(60):
        data = bytearray(base)
        for _ in range(30):
            data[rng.randrange(len(data))] = rng.randrange(256)
        try:
            summarise_pcap(io.BytesIO(bytes(data)))
        except ParseFailure:
            pass
