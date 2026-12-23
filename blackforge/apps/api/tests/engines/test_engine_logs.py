import json
import random
import time

import pytest

from blackforge.engines import SAMPLES, ParseFailure, ParserError, build_sample, parse_log, parse_log_isolated
from blackforge.engines.logs import MAX_LINE

LOGS = [sample for sample in SAMPLES.values() if sample.format != "pcap"]
SSH = "Jan 13 10:00:00 web sshd[1]: Failed password for {user} from 203.0.113.9 port 4000 ssh2\n"


@pytest.mark.parametrize("sample", LOGS, ids=lambda s: s.name)
def test_every_sample_is_detected_and_fully_parsed(sample):
    result = parse_log(build_sample(sample.name))
    assert result.format == sample.format
    assert result.skipped == 0
    assert result.parsed == len(result.events) > 10
    assert all(event.ts for event in result.events)


def test_samples_are_deterministic():
    for name in SAMPLES:
        assert build_sample(name) == build_sample(name)


def test_equivalent_formats_agree():
    for left, right in (("windows_evtx", "windows_xml"), ("entra_signin_json", "entra_signin_csv"),
                        ("m365_audit_json", "m365_audit_csv"), ("firewall_syslog", "firewall_csv")):  # fmt: skip
        pick = lambda name: [  # noqa: E731
            (e.ts, e.category, e.action, e.outcome, e.user, e.src_ip) for e in parse_log(build_sample(name), assume_year=2026).events
        ]
        assert pick(left) == pick(right)


def test_isolated_result_matches_in_process(tmp_path):
    path = tmp_path / "a.evtx"
    path.write_bytes(build_sample("windows_evtx"))
    result, isolation = parse_log_isolated(path)
    assert result == parse_log(path.read_bytes())
    assert isolation["rlimits"]


def test_field_mapping():
    failed = parse_log(SSH.format(user="invalid user bob").encode(), assume_year=2025).events[0]
    assert (failed.user, failed.src_ip, failed.outcome, failed.category) == ("bob", "203.0.113.9", "failure", "authentication")
    assert failed.ts.isoformat() == "2025-01-13T10:00:00+00:00"
    web = parse_log(b'198.51.100.1 - ann [13/Jan/2026:10:00:00 +0200] "GET /a\\"b HTTP/1.1" 403 10 "-" "x"\n').events[0]
    assert (web.ts.hour, web.event_code, web.user, web.outcome) == (8, "403", "ann", "failure")


def test_entra_interruptions_are_not_failures():
    outcomes = {e.event_code: e.outcome for e in parse_log(build_sample("entra_signin_json")).events}
    assert outcomes == {"0": "success", "50126": "failure", "50074": "unknown"}


def test_directory_audit_shape():
    record = {
        "activityDisplayName": "Add member to role", "activityDateTime": "2026-01-13T10:00:00.1234567Z", "result": "success",
        "initiatedBy": {"user": {"userPrincipalName": "gray@example.com", "ipAddress": "192.0.2.1"}},
        "targetResources": [{"userPrincipalName": "new@example.com", "modifiedProperties": [
            {"displayName": "Role.DisplayName", "newValue": '"Security Administrator"'}]}],
    }  # fmt: skip
    event = parse_log(json.dumps({"value": [record]}).encode()).events[0]
    assert (event.user, event.src_ip, event.action) == ("gray@example.com", "192.0.2.1", "role assigned")
    assert event.attributes["role"] == "Security Administrator"
    assert event.attributes["target"] == "new@example.com"


def test_year_handling():
    text = "Dec 31 23:59:59 a app: x\nJan  1 00:00:01 a app: y\nFeb 30 00:00:01 a app: z\n"
    result = parse_log(text.encode(), format="syslog", assume_year=2024)
    assert [event.ts.year if event.ts else None for event in result.events] == [2024, 2025, None]
    assert any("no year" in warning and "2024" in warning for warning in result.warnings)
    assert any("no usable timestamp" in warning for warning in result.warnings)


def test_repeated_message_is_expanded_with_a_cap():
    line = "Jan 13 10:00:00 w sshd[1]: message repeated 999999 times: [ Failed password for a from 192.0.2.1 port 1 ssh2]\n"
    result = parse_log(line.encode(), assume_year=2026)
    assert (len(result.events), result.parsed, result.total_lines) == (100, 1, 1)


def test_text_is_cleaned_and_bounded():
    name = "a\u202e\x1b[31m\x00" + "b" * 5000
    event = parse_log(json.dumps([{"user": name, "message": name, "time": "2026-01-13T10:00:00Z"}]).encode()).events[0]
    for text in (event.user, event.message, event.raw):
        assert not set(text) & {"\u202e", "\x1b", "\x00"}
    assert len(event.user) <= 256
    assert len(event.message) <= 1024
    assert len(event.raw) <= 1000


def test_utf16_exports():
    assert parse_log(build_sample("windows_xml").decode().encode("utf-16")).format == "windows_xml"


# ------------------------------------------------------------ hostile input


BOMB = (
    '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "lol"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">'
    '<!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><Events><Event><System><EventID>&c;</EventID></System></Event></Events>'
)


def test_entity_bomb_and_external_entity_are_refused(tmp_path):
    with pytest.raises(ParseFailure, match="entities"):
        parse_log(BOMB.encode())
    path = tmp_path / "x.xml"
    path.write_text('<!DOCTYPE x [<!ENTITY y SYSTEM "file:///etc/passwd">]><Event><System><EventID>&y;</EventID></System></Event>')
    with pytest.raises(ParserError, match="entities"):
        parse_log_isolated(path, format="windows_xml")


def test_giant_line():
    start = time.monotonic()
    result = parse_log(SSH.format(user="a" * 20_000_000).encode() + SSH.format(user="bob").encode(), format="auth_log", assume_year=2026)
    assert time.monotonic() - start < 5
    assert result.events[-1].user == "bob"
    assert any(f"{MAX_LINE:,}" in warning for warning in result.warnings)


@pytest.mark.parametrize("line", [
    "Jan 13 10:00:00 w sudo: " + "a : " * 2000, "Jan 13 10:00:00 w sudo: a : " + "TTY=x ; PWD=/ ; " * 500,
    "Jan 13 10:00:00 w sshd[1]: " + "Failed password for " * 400, 'a a a [' + "x" * 39 + '] "' + '\\"' * 4000,
    "2026-01-13T10:00:00Z h p 1 2 [" + "[" * 7000, "SRC=1 DST=2 " + "A" * 8000,
], ids=range(6))  # fmt: skip
def test_no_regex_blowup(line):
    start = time.monotonic()
    for fmt in ("auth_log", "syslog", "web_access", "firewall"):
        try:
            parse_log("\n".join([line] * 20).encode(), format=fmt, assume_year=2026)
        except ParseFailure:
            pass
    assert time.monotonic() - start < 3


@pytest.mark.parametrize("data", [
    b"", b"\x00" * 100, b"\x7fELF" + bytes(range(256)) * 10, b"[" * 200_000, b'{"a":' * 100_000, b'[{"a": 1',
    b"ElfFile\x00" + b"\xff" * 200, b"ElfFile\x00", b"[" + b"9" * 10_000 + b"]", b"plain words with no structure",
], ids=range(10))  # fmt: skip
def test_unusable_input_fails_cleanly(data):
    with pytest.raises(ParseFailure):
        parse_log(data)


def test_truncated_evtx_keeps_what_is_readable():
    data = bytearray(build_sample("windows_evtx"))
    data[4096 + 3000 : 4096 + 3400] = b"\xff" * 400
    result = parse_log(bytes(data))
    assert 0 < len(result.events) < 29
    assert result.warnings


def test_truncated_xml_and_broken_csv_quote():
    result = parse_log(build_sample("windows_xml")[:-100])
    assert result.skipped == 1
    broken = build_sample("csv") + b'"never closed, ' + b"x" * 2_000_000
    assert len(parse_log(broken).events) >= 20


def test_limits(tmp_path):
    result = parse_log(SSH.format(user="a").encode() * 50, max_events=10, assume_year=2026)
    assert len(result.events) == 10
    assert any("first 10 events" in warning for warning in result.warnings)
    with pytest.raises(ParseFailure, match="larger"):
        parse_log(b"x" * 2000, max_bytes=1000)
    with pytest.raises(ParseFailure):
        parse_log(b"x", format="exe")
    with pytest.raises(ParseFailure, match="year"):
        parse_log(b"x", assume_year=5)


def test_mutated_samples_never_raise_anything_else():
    rng = random.Random(7)
    for sample in LOGS:
        base = build_sample(sample.name)
        for _ in range(12):
            data = bytearray(base)
            for _ in range(20):
                at = rng.randrange(len(data))
                if rng.random() < 0.7:
                    data[at] = rng.randrange(256)
                else:
                    del data[at : at + rng.randrange(100)]
            try:
                parse_log(bytes(data), format=rng.choice([None, sample.format]))
            except ParseFailure:
                pass
