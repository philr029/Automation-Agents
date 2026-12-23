"""Deterministic synthetic sample files for demo mode and tests.

Every person, host and event is invented. Addresses come from RFC 5737 and RFC 3849 and names from
reserved example domains. Each log sample mixes ordinary activity with a scenario that the rules
should notice; ``benign=True`` leaves the scenario out.
"""

from __future__ import annotations

import csv
import io
import json
import struct
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape, quoteattr

DAY = datetime(2026, 1, 13, 9, 0, tzinfo=UTC)  # a Tuesday
STAFF = ["alex", "blake", "casey", "drew", "emery", "finley", "gray", "harper"]
OFFICE = "192.0.2.10"
OUTSIDE = "203.0.113.66"
ELSEWHERE = "198.51.100.23"


@dataclass(frozen=True)
class Sample:
    name: str
    filename: str
    format: str
    description: str
    build: Callable[[bool], bytes]


def _at(minutes: float) -> datetime:
    return DAY + timedelta(minutes=minutes)


def _iso(when: datetime) -> str:
    return when.strftime("%Y-%m-%dT%H:%M:%SZ")


def _csv(rows: list[dict[str, Any]]) -> bytes:
    out = io.StringIO(newline="")
    writer = csv.DictWriter(out, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue().encode()


# ---------------------------------------------------------------- Windows

WinEvent = tuple[datetime, int, str, str, str, dict[str, str]]
"""(time, event id, provider, channel, computer, data)"""
_AUDIT = ("Microsoft-Windows-Security-Auditing", "Security")
_DEFENDER = ("Microsoft-Windows-Windows Defender", "Microsoft-Windows-Windows Defender/Operational")


def _windows(benign: bool) -> list[WinEvent]:
    host, dc = "WS-042.corp.example.com", "DC-01.corp.example.com"
    events: list[WinEvent] = []

    def logon(minute: float, user: str, good: bool, address: str) -> None:
        data = {"TargetUserName": user, "TargetDomainName": "CORP", "LogonType": "3", "IpAddress": address}
        if not good:
            data |= {"Status": "0xc000006d", "SubStatus": "0xc000006a"}
        events.append((_at(minute), 4624 if good else 4625, *_AUDIT, dc, data))

    for number, user in enumerate(STAFF):
        logon(number * 7, user, True, f"192.0.2.{20 + number}")
    logon(8, "blake", False, "192.0.2.21")
    logon(12, "WS-042$", True, "192.0.2.42")
    events.append((_at(15), 4634, *_AUDIT, dc, {"TargetUserName": "alex"}))
    if not benign:
        for attempt in range(12):
            logon(120 + attempt * 0.4, "svc-backup", False, OUTSIDE)
        logon(126, "svc-backup", True, OUTSIDE)
        actor = {"SubjectUserName": "svc-backup", "SubjectDomainName": "CORP"}
        events += [
            (_at(131), 4720, *_AUDIT, dc, {**actor, "TargetUserName": "helpdesk2"}),
            (_at(133), 4728, *_AUDIT, dc, {
                **actor, "TargetUserName": "Domain Admins", "MemberName": "helpdesk2", "MemberSid": "S-1-5-21-1-2-3-1999",
            }),
            (_at(140), 5001, *_DEFENDER, host, {"Product Name": "Microsoft Defender Antivirus"}),
            (_at(141), 7045, "Service Control Manager", "System", host, {
                "ServiceName": "DemoUpdater", "ImagePath": "C:\\ProgramData\\demo\\updater.exe", "StartType": "auto start",
            }),
            (_at(150), 1102, "Microsoft-Windows-Eventlog", "Security", host, {"SubjectUserName": "svc-backup"}),
        ]  # fmt: skip
    return sorted(events, key=lambda event: event[0])


def _windows_xml(benign: bool) -> bytes:
    out = ["<Events>"]
    for number, (when, code, provider, channel, computer, data) in enumerate(_windows(benign), 1):
        fields = "".join(f"<Data Name={quoteattr(key)}>{escape(value)}</Data>" for key, value in data.items())
        out.append(
            "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System>"
            f"<Provider Name={quoteattr(provider)}/><EventID>{code}</EventID>"
            f"<TimeCreated SystemTime='{when.strftime('%Y-%m-%dT%H:%M:%S.0000000Z')}'/>"
            f"<EventRecordID>{number}</EventRecordID><Channel>{escape(channel)}</Channel>"
            f"<Computer>{escape(computer)}</Computer></System><EventData>{fields}</EventData></Event>"
        )
    return "\n".join([*out, "</Events>\n"]).encode()


class _EvtxChunk:
    """Write one chunk of plain (template-free) binary XML, enough for a small synthetic log."""

    SIZE = 65_536

    def __init__(self) -> None:
        self.data = bytearray(512)
        self.names: dict[str, int] = {}
        self.ids: list[int] = []
        self.last = 512

    def _name(self, text: str) -> None:
        known = self.names.get(text)
        if known is not None:
            self.data += struct.pack("<I", known)
            return
        position = len(self.data) + 4
        self.names[text] = position
        hashed = 0
        for char in text:
            hashed = (hashed * 65599 + ord(char)) & 0xFFFFFFFF
        self.data += struct.pack("<IIHH", position, 0, hashed & 0xFFFF, len(text))
        self.data += text.encode("utf-16-le") + b"\x00\x00"

    def _text(self, text: str) -> None:
        self.data += struct.pack("<BBH", 0x05, 0x01, len(text)) + text.encode("utf-16-le")

    def element(self, name: str, attributes: dict[str, str], content: Any) -> None:
        """``content`` is a string, or a list of (name, attributes, content) children."""
        self.data += struct.pack("<B", 0x41 if attributes else 0x01)
        size_at = len(self.data)
        self.data += b"\x00" * 4
        self._name(name)
        if attributes:
            list_at = len(self.data)
            self.data += b"\x00" * 4
            for number, (key, value) in enumerate(attributes.items(), 1):
                self.data.append(0x46 if number < len(attributes) else 0x06)
                self._name(key)
                self._text(value)
            struct.pack_into("<I", self.data, list_at, len(self.data) - list_at - 4)
        self.data.append(0x02)
        if isinstance(content, str):
            if content:
                self._text(content)
        else:
            for child in content:
                self.element(*child)
        self.data.append(0x04)
        struct.pack_into("<I", self.data, size_at, len(self.data) - size_at - 4)

    def record(self, number: int, event: WinEvent) -> None:
        when, code, provider, channel, computer, data = event
        start = len(self.data)
        filetime = int((when - datetime(1601, 1, 1, tzinfo=UTC)).total_seconds()) * 10_000_000
        self.data += struct.pack("<4sIQQ", b"\x2a\x2a\x00\x00", 0, number, filetime)
        self.data += b"\x0f\x01\x01\x00"
        system = [
            ("Provider", {"Name": provider}, ""), ("EventID", {}, str(code)),
            ("TimeCreated", {"SystemTime": when.strftime("%Y-%m-%dT%H:%M:%S.0000000Z")}, ""),
            ("EventRecordID", {}, str(number)), ("Channel", {}, channel), ("Computer", {}, computer),
        ]  # fmt: skip
        fields = [("Data", {"Name": key}, value) for key, value in data.items()]
        self.element("Event", {}, [("System", {}, system), ("EventData", {}, fields)])
        self.data.append(0x00)
        size = len(self.data) + 4 - start
        self.data += struct.pack("<I", size)
        struct.pack_into("<I", self.data, start + 4, size)
        self.last = start
        self.ids.append(number)

    def finish(self) -> bytes:
        first, last, end = self.ids[0], self.ids[-1], len(self.data)
        if end > self.SIZE:
            raise ValueError("Too many events for one chunk.")
        checksum = zlib.crc32(self.data[512:end])
        struct.pack_into("<8sQQQQIIII", self.data, 0, b"ElfChnk\x00", first, last, first, last, 128, self.last, end, checksum)
        header = zlib.crc32(self.data[:120] + self.data[128:512])
        struct.pack_into("<I", self.data, 124, header)
        return bytes(self.data).ljust(self.SIZE, b"\x00")


def _windows_evtx(benign: bool) -> bytes:
    events = _windows(benign)
    chunk = _EvtxChunk()
    for number, event in enumerate(events, 1):
        chunk.record(number, event)
    header = bytearray(4096)
    struct.pack_into("<8sQQQIHHHH", header, 0, b"ElfFile\x00", 0, 0, len(events) + 1, 128, 1, 3, 4096, 1)
    struct.pack_into("<I", header, 124, zlib.crc32(header[:120]))
    return bytes(header) + chunk.finish()


# ---------------------------------------------------------------- Microsoft cloud


def _entra_rows(benign: bool) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []

    def sign_in(minute: float, user: str, code: int, address: str, country: str, client: str = "Browser",
                system: str = "Windows 11") -> None:  # fmt: skip
        reason = {50126: "Invalid username or password", 50074: "Strong authentication is required."}.get(code)
        rows.append({
            "id": f"00000000-0000-4000-8000-{len(rows):012}", "createdDateTime": _iso(_at(minute)),
            "userDisplayName": user.title(), "userPrincipalName": f"{user}@example.com", "appDisplayName": "Office 365",
            "ipAddress": address, "clientAppUsed": client, "conditionalAccessStatus": "success" if not code else "notApplied",
            "status": {"errorCode": code, "failureReason": reason},
            "deviceDetail": {"operatingSystem": system, "browser": "Edge 143.0"},
            "location": {"city": "Leeds" if country == "GB" else "Sample City", "countryOrRegion": country},
        })  # fmt: skip

    for day in range(6):  # Tuesday back to the previous Tuesday, skipping the weekend
        back = day + 2 if day > 1 else day
        for number, user in enumerate(STAFF):
            sign_in(-1440 * back + number * 11, user, 0, OFFICE, "GB")
    sign_in(3, "casey", 50126, OFFICE, "GB")
    sign_in(4, "casey", 50074, OFFICE, "GB")
    if not benign:
        for attempt in range(18):
            user = STAFF[attempt] if attempt < len(STAFF) else f"former.staff{attempt}"
            sign_in(200 + attempt * 0.5, user, 50126, OUTSIDE, "NL")
        sign_in(240, "drew", 0, OFFICE, "GB")
        sign_in(262, "drew", 0, ELSEWHERE, "BR", system="Linux")
        sign_in(300, "scanner", 0, "192.0.2.77", "GB", client="Authenticated SMTP")
        sign_in(1080, "emery", 0, ELSEWHERE, "GB")  # 03:00
    return sorted(rows, key=lambda row: row["createdDateTime"], reverse=True)


def _entra_json(benign: bool) -> bytes:
    return json.dumps({"value": _entra_rows(benign)}, indent=1).encode()


def _entra_csv(benign: bool) -> bytes:
    return b"\xef\xbb\xbf" + _csv([
        {
            "Date (UTC)": row["createdDateTime"], "Request ID": row["id"], "User": row["userDisplayName"],
            "Username": row["userPrincipalName"], "Application": row["appDisplayName"], "IP address": row["ipAddress"],
            "Location": f"{row['location']['city']}, Sample Region, {row['location']['countryOrRegion']}",
            "Status": {0: "Success", 50074: "Interrupted"}.get(row["status"]["errorCode"], "Failure"),
            "Sign-in error code": row["status"]["errorCode"] or "", "Failure reason": row["status"]["failureReason"] or "Other.",
            "Client app": row["clientAppUsed"], "Browser": row["deviceDetail"]["browser"],
            "Operating System": row["deviceDetail"]["operatingSystem"], "Conditional Access": row["conditionalAccessStatus"],
        }
        for row in _entra_rows(benign)
    ])  # fmt: skip


def _m365_records(benign: bool) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []

    def add(minute: float, user: str, operation: str, workload: str, **extra: Any) -> None:
        records.append({
            "Id": f"00000000-0000-4000-9000-{len(records):012}", "CreationTime": _iso(_at(minute)).rstrip("Z"),
            "Operation": operation, "Workload": workload, "UserId": f"{user}@example.com", "ClientIP": OFFICE,
            "ResultStatus": "Succeeded", "RecordType": 1, **extra,
        })  # fmt: skip

    for number, user in enumerate(STAFF):
        add(number * 5, user, "UserLoggedIn", "AzureActiveDirectory")
        add(number * 5 + 1, user, "FileAccessed", "SharePoint", ObjectId="https://example.com/sites/team/plan.docx")
    add(50, "alex", "New-InboxRule", "Exchange", ObjectId="alex", Parameters=[
        {"Name": "Name", "Value": "Newsletters"}, {"Name": "MoveToFolder", "Value": "Reading"}])  # fmt: skip
    if not benign:
        outside = {"ClientIP": f"{ELSEWHERE}:50122"}
        add(180, "drew", "New-InboxRule", "Exchange", ObjectId="drew", **outside, Parameters=[
            {"Name": "Name", "Value": "."}, {"Name": "ForwardTo", "Value": "collector@mail.example.net"},
            {"Name": "DeleteMessage", "Value": "True"}])  # fmt: skip
        add(190, "gray", "Add-MailboxPermission", "Exchange", ObjectId="finance", Parameters=[
            {"Name": "Identity", "Value": "finance@example.com"}, {"Name": "User", "Value": "drew@example.com"},
            {"Name": "AccessRights", "Value": "FullAccess"}])  # fmt: skip
        add(200, "gray", "Add user.", "AzureActiveDirectory", ObjectId="temp.admin@example.com", ResultStatus="Success")
        add(204, "gray", "Add member to role.", "AzureActiveDirectory", ObjectId="temp.admin@example.com",
            ResultStatus="Success", ModifiedProperties=[
                {"Name": "Role.DisplayName", "NewValue": '"Global Administrator"', "OldValue": ""}])  # fmt: skip
        add(210, "gray", "Update conditional access policy.", "AzureActiveDirectory", ObjectId="Require MFA",
            ResultStatus="Success", ModifiedProperties=[{
                "Name": "ConditionalAccessPolicy", "OldValue": '{"displayName":"Require MFA","state":"enabled"}',
                "NewValue": '{"displayName":"Require MFA","state":"disabled"}'}])  # fmt: skip
        add(215, "gray", "Consent to application.", "AzureActiveDirectory", ObjectId="Demo Mail Reader", ResultStatus="Success")
    return records


def _m365_json(benign: bool) -> bytes:
    return json.dumps(_m365_records(benign), indent=1).encode()


def _m365_csv(benign: bool) -> bytes:
    return _csv([
        {"RecordId": r["Id"], "CreationDate": r["CreationTime"], "RecordType": r["RecordType"], "Operation": r["Operation"],
         "UserId": r["UserId"], "AuditData": json.dumps(r)}
        for r in _m365_records(benign)
    ])  # fmt: skip


# ---------------------------------------------------------------- lines


def _bsd(when: datetime) -> str:
    return f"{when.strftime('%b')} {when.day:2} {when.strftime('%H:%M:%S')}"


def _firewall_events(benign: bool) -> list[tuple[datetime, str, str, str, str, int]]:
    events = [(_at(n * 3), "ALLOW", f"192.0.2.{20 + n % 8}", "198.51.100.80", "TCP", 443) for n in range(20)]
    events += [(_at(n * 9 + 1), "BLOCK", "198.51.100.200", "192.0.2.5", "UDP", 137) for n in range(4)]
    if not benign:
        ports = [21, 22, 23, 25, 80, 110, 139, 143, 443, 445, 1433, 3306, 3389, 5900, 8080]
        events += [(_at(90 + n * 0.05), "BLOCK", OUTSIDE, "192.0.2.5", "TCP", port) for n, port in enumerate(ports)]
    return sorted(events)


def _firewall_syslog(benign: bool) -> bytes:
    return "".join(
        f"{_bsd(when)} gw-01 kernel: [{1000 + n}.123456] [UFW {action}] IN=eth0 OUT= SRC={src} DST={dst} LEN=60 TOS=0x00 "
        f"TTL=54 ID={n} PROTO={proto} SPT={40000 + n} DPT={port} WINDOW=64240 SYN URGP=0\n"
        for n, (when, action, src, dst, proto, port) in enumerate(_firewall_events(benign))
    ).encode()


def _firewall_csv(benign: bool) -> bytes:
    return _csv([
        {"Timestamp": _iso(when), "Action": action.lower(), "Protocol": proto, "Source IP": src, "Source Port": 40000 + n,
         "Destination IP": dst, "Destination Port": port, "Rule": "default"}
        for n, (when, action, src, dst, proto, port) in enumerate(_firewall_events(benign))
    ])  # fmt: skip


def _auth_lines(benign: bool) -> list[tuple[datetime, str]]:
    lines = [
        (_at(n * 6), f"sshd[{2100 + n}]: Accepted publickey for {user} from 192.0.2.{20 + n} port {50000 + n} ssh2")
        for n, user in enumerate(STAFF)
    ]
    lines += [
        (_at(7), "sshd[2150]: Failed password for blake from 192.0.2.21 port 50031 ssh2"),
        (_at(20), "sudo:     alex : TTY=pts/0 ; PWD=/home/alex ; USER=root ; COMMAND=/usr/bin/apt update"),
        (_at(30), "CRON[2300]: pam_unix(cron:session): session opened for user root(uid=0) by (uid=0)"),
    ]
    if not benign:
        lines += [
            (_at(200 + n * 0.1), f"sshd[{2400 + n}]: Failed password for {'invalid user ' if n % 3 else ''}"
             f"{('deploy', 'admin', 'test')[n % 3]} from {OUTSIDE} port {41000 + n} ssh2")
            for n in range(36)
        ]
        lines += [
            (_at(205), f"sshd[2450]: Accepted password for deploy from {OUTSIDE} port 41999 ssh2"),
            (_at(208), "useradd[2460]: new user: name=support2, UID=1009, GID=1009, home=/home/support2, shell=/bin/bash"),
            (_at(209), "usermod[2461]: add 'support2' to group 'sudo'"),
            (_at(209), "usermod[2461]: add 'support2' to shadow group 'sudo'"),
            (_at(212), "sudo:   deploy : TTY=pts/1 ; PWD=/home/deploy ; USER=root ; COMMAND=/usr/sbin/ufw disable"),
            (_at(214), "sudo:   deploy : TTY=pts/1 ; PWD=/home/deploy ; USER=root ; COMMAND=/usr/sbin/visudo"),
        ]  # fmt: skip
    return sorted(lines, key=lambda line: line[0])


def _auth_log(benign: bool) -> bytes:
    return "".join(f"{_bsd(when)} web-01 {text}\n" for when, text in _auth_lines(benign)).encode()


def _syslog(benign: bool) -> bytes:
    """RFC 5424-style timestamps, with mostly system messages."""
    lines = [(_at(n * 2), f"systemd[1]: Started daily-task-{n}.service.") for n in range(60)]
    lines += _auth_lines(benign)[-6:] if not benign else [
        (_at(31), "sshd[2101]: Accepted publickey for alex from 192.0.2.20 port 50000 ssh2")
    ]  # fmt: skip
    return "".join(f"{_iso(when)} app-02 {text}\n" for when, text in sorted(lines)).encode()


def _web(benign: bool) -> bytes:
    pages = ["/", "/about", "/assets/app.css", "/products?id=4", "/contact"]
    rows = [(_at(n * 1.5), f"198.51.100.{30 + n % 9}", "GET", pages[n % 5], 200) for n in range(40)]
    rows.append((_at(22), "198.51.100.31", "GET", "/favicon.ico", 404))
    if not benign:
        probes = ["/.env", "/wp-login.php", "/admin", "/.git/config", "/server-status", "/backup.zip"]
        rows += [(_at(70 + n * 0.02), OUTSIDE, "GET", probes[n % 6], 404) for n in range(30)]
    return "".join(
        f'{ip} - - [{when.strftime("%d/%b/%Y:%H:%M:%S +0000")}] "{method} {path} HTTP/1.1" {status} {500 + n} "-" '
        f'"Mozilla/5.0 (synthetic sample)"\n'
        for n, (when, ip, method, path, status) in enumerate(sorted(rows))
    ).encode()


# ---------------------------------------------------------------- endpoint and generic


def _endpoint_rows(benign: bool) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []

    def add(minute: float, action: str, user: str, title: str, command: str = "", severity: str = "Informational") -> None:
        rows.append({"Timestamp": _iso(_at(minute)), "DeviceName": f"lt-{user}.example.com", "ActionType": action,
                     "AccountName": user, "Severity": severity, "Title": title, "FileName": command.split(" ")[0],
                     "ProcessCommandLine": command, "RemoteIP": ""})  # fmt: skip

    for number, user in enumerate(STAFF):
        add(number * 4, "ProcessCreated", user, "Process created", "winword.exe /n report.docx")
        add(number * 4 + 1, "ConnectionSuccess", user, "Connection to 198.51.100.80")
    if not benign:
        add(95, "ProcessCreated", "drew", "Process created",
            "powershell.exe Set-MpPreference -DisableRealtimeMonitoring $true", "Medium")  # fmt: skip
        add(96, "AntivirusDisabled", "drew", "Microsoft Defender antivirus disabled", "", "High")
        add(99, "UserAccountCreated", "drew", "Local user account created", "", "Medium")
    return rows


def _generic_rows(benign: bool) -> list[dict[str, Any]]:
    rows = [
        {"timestamp": _iso(_at(n * 5)), "event_type": "login", "result": "success", "user": user, "source_ip": OFFICE,
         "host": "portal.example.com"} for n, user in enumerate(STAFF)
    ]  # fmt: skip
    if not benign:
        rows += [
            {"timestamp": _iso(_at(100 + n * 0.3)), "event_type": "login", "result": "failed", "user": "harper",
             "source_ip": OUTSIDE, "host": "portal.example.com"} for n in range(11)
        ]  # fmt: skip
        rows.append({"timestamp": _iso(_at(104)), "event_type": "login", "result": "success", "user": "harper",
                     "source_ip": OUTSIDE, "host": "portal.example.com"})  # fmt: skip
    return rows


def _ndjson(benign: bool) -> bytes:
    return "".join(json.dumps(row) + "\n" for row in _generic_rows(benign)).encode()


# ---------------------------------------------------------------- capture


def _pcap(benign: bool) -> bytes:
    import dpkt

    out = io.BytesIO()
    writer = dpkt.pcap.Writer(out)
    client, resolver, server = b"\xc0\x00\x02\x14", b"\xc0\x00\x02\x35", b"\xc6\x33\x64\x50"
    clock = DAY.timestamp()

    def send(offset: float, src: bytes, dst: bytes, layer: Any) -> None:
        number = dpkt.ip.IP_PROTO_TCP if isinstance(layer, dpkt.tcp.TCP) else dpkt.ip.IP_PROTO_UDP
        packet = dpkt.ip.IP(src=src, dst=dst, p=number, ttl=64, data=layer)
        packet.len = len(packet)
        frame = dpkt.ethernet.Ethernet(src=b"\x02\x00\x00\x00\x00\x01", dst=b"\x02\x00\x00\x00\x00\x02",
                                       type=dpkt.ethernet.ETH_TYPE_IP, data=packet)  # fmt: skip
        writer.writepkt(bytes(frame), ts=clock + offset)

    def lookup(offset: float, name: str, number: int) -> None:
        query = dpkt.dns.DNS(id=number, qd=[dpkt.dns.DNS.Q(name=name, type=dpkt.dns.DNS_A)])
        send(offset, client, resolver, dpkt.udp.UDP(sport=53000 + number, dport=53, data=bytes(query),
                                                    ulen=8 + len(bytes(query))))  # fmt: skip
        query.op |= dpkt.dns.DNS_QR
        send(offset + 0.02, resolver, client, dpkt.udp.UDP(sport=53, dport=53000 + number, data=bytes(query),
                                                           ulen=8 + len(bytes(query))))  # fmt: skip

    syn, ack, psh, fin = dpkt.tcp.TH_SYN, dpkt.tcp.TH_ACK, dpkt.tcp.TH_PUSH, dpkt.tcp.TH_FIN
    for session in range(6):
        start, port = session * 10.0, 50_000 + session
        lookup(start, ["www.example.com", "mail.example.com", "cdn.example.net"][session % 3], session)
        send(start + 0.05, client, server, dpkt.tcp.TCP(sport=port, dport=443, seq=1, flags=syn))
        send(start + 0.08, server, client, dpkt.tcp.TCP(sport=443, dport=port, seq=1, ack=2, flags=syn | ack))
        for part in range(5):
            send(start + 0.1 + part, client, server,
                 dpkt.tcp.TCP(sport=port, dport=443, seq=2 + part * 100, ack=2, flags=psh | ack, data=b"\x17" * 100))
            send(start + 0.2 + part, server, client,
                 dpkt.tcp.TCP(sport=443, dport=port, seq=2 + part * 900, ack=2, flags=psh | ack, data=b"\x17" * 900))
        send(start + 6, client, server, dpkt.tcp.TCP(sport=port, dport=443, seq=900, ack=2, flags=fin | ack))
    if not benign:
        for number in range(30):  # one machine looking up many generated names, then a port sweep
            lookup(70 + number * 0.2, f"{number * 7919:08x}.lookup.example.org", 100 + number)
        for number, port in enumerate((21, 22, 23, 25, 80, 139, 445, 1433, 3306, 3389)):
            send(80 + number * 0.01, client, b"\xc0\x00\x02\x05", dpkt.tcp.TCP(sport=60_000, dport=port, seq=1, flags=syn))
    return out.getvalue()


SAMPLES: dict[str, Sample] = {
    sample.name: sample
    for sample in (
        Sample("windows_evtx", "windows-security.evtx", "windows_evtx",
               "Windows events: guessed service account, new administrator, protection turned off, log cleared.", _windows_evtx),
        Sample("windows_xml", "windows-security.xml", "windows_xml", "The same Windows events as XML.", _windows_xml),
        Sample("entra_signin_json", "entra-signins.json", "entra_signin",
               "Entra sign-ins: password spraying pattern, two countries, legacy protocol, unusual hour.", _entra_json),
        Sample("entra_signin_csv", "entra-signins.csv", "entra_signin", "The same sign-ins as a portal CSV.", _entra_csv),
        Sample("m365_audit_json", "m365-audit.json", "m365_audit",
               "Microsoft 365 audit: external forwarding, mailbox access, new Global Administrator, policy disabled.", _m365_json),
        Sample("m365_audit_csv", "m365-audit.csv", "m365_audit", "The same audit records as a portal CSV.", _m365_csv),
        Sample("firewall_syslog", "firewall.log", "firewall", "UFW entries with a blocked port sweep.", _firewall_syslog),
        Sample("firewall_csv", "firewall.csv", "firewall", "The same firewall entries as CSV.", _firewall_csv),
        Sample("auth_log", "auth.log", "auth_log",
               "Linux authentication: SSH guessing, a new sudo user, firewall disabled.", _auth_log),
        Sample("web_access", "access.log", "web_access", "Web requests, including probes for missing files.", _web),
        Sample("endpoint_json", "endpoint.json", "endpoint", "Endpoint events with antivirus disabled.",
               lambda benign: json.dumps(_endpoint_rows(benign), indent=1).encode()),
        Sample("endpoint_csv", "endpoint.csv", "endpoint", "The same endpoint events as CSV.",
               lambda benign: _csv(_endpoint_rows(benign))),
        Sample("ndjson", "portal.ndjson", "json", "Application sign-ins, one JSON object per line.", _ndjson),
        Sample("csv", "portal.csv", "csv", "The same application sign-ins as CSV.", lambda benign: _csv(_generic_rows(benign))),
        Sample("syslog", "system.log", "syslog", "System messages with a few account changes.", _syslog),
        Sample("pcap", "capture.pcap", "pcap", "Web traffic, many generated DNS names and a port sweep.", _pcap),
    )
}  # fmt: skip


def build_sample(name: str, *, benign: bool = False) -> bytes:
    """Return one sample file's bytes. The same arguments always give the same bytes."""
    if name not in SAMPLES:
        raise ValueError(f"Unknown sample: {name}")
    return SAMPLES[name].build(benign)


def write_samples(directory: str | Path, *, benign: bool = False) -> list[Path]:
    """Write every sample to ``directory`` and return the paths."""
    folder = Path(directory)
    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    for sample in SAMPLES.values():
        path = folder / sample.filename
        path.write_bytes(sample.build(benign))
        paths.append(path)
    return paths
