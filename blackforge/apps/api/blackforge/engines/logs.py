"""Parse imported security logs into one normalised ``Event`` shape.

Call ``parse_log_isolated`` for anything a user uploaded. ``parse_log`` does the same work in the
current process and is meant for the sandboxed child, tests and trusted input.
"""

from __future__ import annotations

import os
import re
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any, BinaryIO, Literal

from defusedxml import ElementTree
from pydantic import BaseModel, Field

from . import sandbox
from ._common import (
    Lookup,
    ParseFailure,
    clean,
    csv_dicts,
    decode,
    flatten,
    json_records,
    load_json,
    norm_key,
    parse_ip,
    parse_time,
    read_bounded,
    truthy,
    utcnow,
)

Outcome = Literal["success", "failure", "unknown"]
LogFormat = Literal[
    "windows_evtx", "windows_xml", "entra_signin", "m365_audit", "firewall", "auth_log",
    "web_access", "endpoint", "json", "csv", "syslog",
]  # fmt: skip
FORMATS: tuple[str, ...] = LogFormat.__args__

MAX_BYTES = 64 * 1024 * 1024
MAX_EVENTS = 50_000
MAX_LINES = 500_000
MAX_LINE = 8 * 1024
MAX_XML_EVENT = 256 * 1024
MAX_RAW = 1000
MAX_ATTRIBUTES = 24
MAX_REPEAT = 100


class Event(BaseModel):
    ts: datetime | None = None
    source: str
    category: str = "other"
    """authentication, account, privilege, policy, security_control, process, network, web, mail, system, other"""
    action: str = "event"
    outcome: Outcome = "unknown"
    user: str | None = None
    src_ip: str | None = None
    dst_ip: str | None = None
    host: str | None = None
    country: str | None = None
    app: str | None = None
    event_code: str | None = None
    message: str = ""
    raw: str = ""
    line: int = 0
    attributes: dict[str, str] = Field(default_factory=dict)
    """Format-specific details that rules rely on, such as target, group, role or client_app."""


class ParseResult(BaseModel):
    events: list[Event]
    format: LogFormat
    total_lines: int
    """Lines, rows or records seen, depending on the format."""
    parsed: int
    skipped: int
    warnings: list[str]


class _State:
    def __init__(self, assume_year: int | None):
        self.assume_year = assume_year
        self.total = 0
        self.parsed = 0
        self.skipped = 0
        self.problems: list[str] = []
        self.notes: set[str] = set()
        self.year: int | None = None
        self.last_month = 0

    def warn(self, message: str) -> None:
        if message not in self.problems:
            self.problems.append(message)

    def time(self, value: Any) -> datetime | None:
        return parse_time(value, self.notes)


def _event(raw: Any, line: int, attributes: dict[str, Any] | None = None, **fields: Any) -> Event:
    kept: dict[str, str] = {}
    for key, value in (attributes or {}).items():
        text = clean(value, 512)
        if text is not None and len(kept) < MAX_ATTRIBUTES:
            kept[key[:64]] = text
    for name in ("user", "host", "country", "app", "event_code", "action"):
        if name in fields:
            fields[name] = clean(fields[name], 256)
    fields["action"] = fields.get("action") or "event"
    fields["message"] = clean(fields.get("message")) or ""
    return Event(raw=clean(raw, MAX_RAW) or "", line=line, attributes=kept, **fields)


# ---------------------------------------------------------------- Windows

# code: (category, action, outcome)
_WINDOWS: dict[int, tuple[str, str, Outcome]] = {
    4624: ("authentication", "logon", "success"),
    4625: ("authentication", "logon", "failure"),
    4634: ("system", "logoff", "success"),
    4647: ("system", "logoff", "success"),
    4648: ("system", "explicit credential logon", "unknown"),
    4672: ("system", "special privileges assigned", "success"),
    4688: ("process", "process created", "success"),
    4697: ("policy", "service installed", "success"),
    4698: ("policy", "scheduled task created", "success"),
    4702: ("policy", "scheduled task updated", "success"),
    4719: ("policy", "audit policy changed", "success"),
    4720: ("account", "user created", "success"),
    4722: ("account", "user enabled", "success"),
    4723: ("account", "password change", "unknown"),
    4724: ("account", "password reset", "unknown"),
    4725: ("account", "user disabled", "success"),
    4726: ("account", "user deleted", "success"),
    4728: ("privilege", "member added to group", "success"),
    4732: ("privilege", "member added to group", "success"),
    4756: ("privilege", "member added to group", "success"),
    4729: ("privilege", "member removed from group", "success"),
    4733: ("privilege", "member removed from group", "success"),
    4757: ("privilege", "member removed from group", "success"),
    4738: ("account", "user changed", "success"),
    4740: ("account", "user locked out", "success"),
    4771: ("authentication", "kerberos pre-authentication", "failure"),
    1102: ("security_control", "audit log cleared", "success"),
}
_DEFENDER: dict[int, tuple[str, str, Outcome]] = {
    1116: ("security_control", "malware detected", "unknown"),
    1117: ("security_control", "malware action taken", "success"),
    5001: ("security_control", "real-time protection disabled", "success"),
    5007: ("policy", "defender configuration changed", "success"),
    5010: ("security_control", "antispyware scanning disabled", "success"),
    5012: ("security_control", "antivirus scanning disabled", "success"),
}
_GROUP_CODES = {4728, 4729, 4732, 4733, 4756, 4757}


def _windows(system: dict[str, Any], data: dict[str, Any], raw: Any, line: int, state: _State) -> Event:
    fields = Lookup(data)
    try:
        code = int(str(system.get("EventID") or "0")[:10])
    except ValueError:
        code = 0
    provider = clean(system.get("Provider"), 256) or ""
    channel = clean(system.get("Channel"), 256) or ""
    where = f"{provider} {channel}".lower()

    if "defender" in where and "firewall" not in where:
        category, action, outcome = _DEFENDER.get(code, ("system", f"defender event {code}", "unknown"))
    elif "firewall" in where:
        category, action, outcome = ("system", f"firewall event {code}", "unknown")
        # A profile setting change; EnableFirewall is setting type 1 and value 00000000 means off.
        setting = (fields.get("SettingValueText", "SettingValueString", "SettingValue") or "").lower()
        if code in (2003, 2082) and fields.get("SettingType") == "1":
            off = setting in {"no", "off", "0", "00000000", "false"}
            category = "security_control" if off else "policy"
            action = "firewall disabled" if off else "firewall setting changed"
            outcome = "success"
    elif code == 104 and "eventlog" in where:
        category, action, outcome = ("security_control", "event log cleared", "success")
    elif code == 7045 and "service control manager" in where:
        category, action, outcome = ("policy", "service installed", "success")
    elif code in _WINDOWS and (code != 1102 or "eventlog" in where or "security" in where):
        category, action, outcome = _WINDOWS[code]
    elif code in (4768, 4769, 4776):
        status = (fields.get("Status") or "").lower()
        good = status in {"0x0", "0", "0x00000000"}
        outcome = ("success" if good else "failure") if status else "unknown"
        action = {4768: "kerberos ticket request", 4769: "kerberos service ticket", 4776: "ntlm validation"}[code]
        # Domain controllers log these beside 4624/4625, so only failures count as sign-in evidence.
        category = "authentication" if outcome == "failure" and code != 4769 else "system"
    else:
        category, action, outcome = ("system", f"windows event {code}", "unknown")

    subject = fields.get("SubjectUserName")
    target = fields.get("TargetUserName")
    attributes: dict[str, Any] = {
        "channel": channel,
        "provider": provider,
        "logon_type": fields.get("LogonType"),
        "status": fields.get("SubStatus", "Status"),
        "process": fields.get("NewProcessName", "ProcessName"),
        "command": fields.get("CommandLine"),
        "service": fields.get("ServiceName"),
        "task": fields.get("TaskName"),
        "image": fields.get("ImagePath", "ServiceFileName"),
        "setting": fields.get("New Value", "SettingValueText"),
        "threat": fields.get("Threat Name"),
    }
    if category == "authentication":
        user = target or subject
    else:
        user = subject or fields.get("User")
        attributes["target"] = target
    if code in _GROUP_CODES:
        attributes["group"] = target
        attributes["target"] = fields.get("MemberName") or fields.get("MemberSid")
    if code == 4719:
        attributes["change"] = fields.get("AuditPolicyChanges", "AuditPolicyChangesDescription")
        attributes["subcategory"] = fields.get("SubcategoryGuid")
    details = ", ".join(
        f"{key}={value}" for key, value in attributes.items() if value and key not in ("channel", "provider")
    )
    return _event(
        raw, line, attributes,
        ts=state.time(system.get("Time")), source="windows", category=category, action=action, outcome=outcome,
        user=user, src_ip=parse_ip(fields.raw("IpAddress", "SourceAddress", "ClientAddress")),
        dst_ip=parse_ip(fields.raw("DestAddress")), host=system.get("Computer"),
        app=provider or None, event_code=str(code), message=f"{action}; {details}" if details else action,
    )  # fmt: skip


def _evtx_value(node: Any) -> Any:
    if isinstance(node, dict):
        return node.get("#text")
    return node


def _parse_evtx(data: bytes, state: _State) -> Iterator[Event]:
    import io

    import evtx  # native module: import only when it is needed

    try:
        records = evtx.PyEvtxParser(io.BytesIO(data), number_of_threads=1).records_json()
    except (RuntimeError, OSError, ValueError):
        raise ParseFailure("The file is not a readable Windows event log.") from None
    errors = 0
    while True:
        try:
            record = next(records)
        except StopIteration:
            return
        except (RuntimeError, OSError, ValueError):
            errors += 1
            state.total += 1
            state.skipped += 1
            state.warn("Some event records were corrupt and were skipped.")
            if errors > 1000:
                state.warn("Reading stopped after too many corrupt records.")
                return
            continue
        state.total += 1
        try:
            doc = load_json(record["data"])["Event"]
            system = doc["System"]
            created = (system.get("TimeCreated") or {}).get("#attributes") or {}
            flat = {
                "EventID": _evtx_value(system.get("EventID")),
                "Provider": ((system.get("Provider") or {}).get("#attributes") or {}).get("Name"),
                "Channel": _evtx_value(system.get("Channel")),
                "Computer": _evtx_value(system.get("Computer")),
                "Time": created.get("SystemTime"),
            }
            values = _evtx_data(doc)
        except (ParseFailure, KeyError, TypeError, AttributeError):
            state.skipped += 1
            continue
        yield _windows(flat, values, record["data"], int(record.get("event_record_id") or state.total), state)


def _evtx_data(doc: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for section in ("EventData", "UserData"):
        node = doc.get(section)
        # UserData wraps its fields in one provider-specific element.
        if section == "UserData" and isinstance(node, dict):
            inner = [value for key, value in node.items() if key != "#attributes" and isinstance(value, dict)]
            node = inner[0] if inner else node
        if isinstance(node, dict):
            for key, value in list(node.items())[:200]:
                if key == "Data" and isinstance(value, dict):
                    out.setdefault("Data", value.get("#text"))
                elif key != "#attributes":
                    out[key] = _evtx_value(value)
    return out


def _local(tag: Any) -> str:
    return str(tag).rsplit("}", 1)[-1]


def _parse_windows_xml(text: str, state: _State) -> Iterator[Event]:
    if re.search(r"<!\s*(DOCTYPE|ENTITY)", text, re.I):
        raise ParseFailure("The XML declares a document type or entities, which event logs never do. It was not read.")
    # Exports are often a run of <Event> elements with no root, so each one is parsed on its own.
    opening = re.compile(r"<Event[\s>]")
    position = 0
    while match := opening.search(text, position):
        end = text.find("</Event>", match.start())
        state.total += 1
        if end < 0:
            state.skipped += 1
            state.warn("The last event was cut off and was skipped.")
            return
        position = end + len("</Event>")
        chunk = text[match.start() : position]
        if len(chunk) > MAX_XML_EVENT:
            state.skipped += 1
            state.warn("Some events were too large and were skipped.")
            continue
        try:
            root = ElementTree.fromstring(chunk, forbid_dtd=True)
        except Exception:  # expat, encoding and defusedxml errors all mean the same here
            state.skipped += 1
            state.warn("Some events were not valid XML and were skipped.")
            continue
        system: dict[str, Any] = {}
        values: dict[str, Any] = {}
        for section in root:
            name = _local(section.tag)
            if name == "System":
                for item in section:
                    key = _local(item.tag)
                    if key == "Provider":
                        system[key] = item.get("Name")
                    elif key == "TimeCreated":
                        system["Time"] = item.get("SystemTime")
                    elif key in ("EventID", "Channel", "Computer"):
                        system[key] = item.text
            elif name in ("EventData", "UserData"):
                nodes = section if name == "EventData" else [leaf for wrap in section for leaf in wrap]
                for item in list(nodes)[:200]:
                    values[item.get("Name") or _local(item.tag)] = item.text
        yield _windows(system, values, chunk, state.total, state)


# ---------------------------------------------------------------- Microsoft cloud

# Prompts and interruptions in a normal sign-in: neither a success nor a rejected credential.
_ENTRA_INTERRUPT = {"16000", "50055", "50058", "50072", "50074", "50076", "50079", "50125", "50127", "50129",
                    "50140", "50143", "50144", "50203", "51006", "65001", "81010", "81012"}  # fmt: skip


def _entra(record: dict[str, Any], raw: Any, line: int, state: _State) -> Event | None:
    fields = Lookup(flatten(record))
    code = fields.get("status.errorCode", "Sign-in error code", "errorCode", "ResultType")
    label = (fields.get("Status") or "").lower()
    if (code in _ENTRA_INTERRUPT) or label == "interrupted":
        outcome: Outcome = "unknown"
    elif code == "0" or (code is None and label == "success"):
        outcome = "success"
    elif code or label == "failure":
        outcome = "failure"
    else:
        outcome = "unknown"
    user = fields.get("userPrincipalName", "Username", "UserPrincipalName", "User")
    when = state.time(fields.raw("createdDateTime", "Date (UTC)", "Date", "TimeGenerated"))
    if user is None and when is None:
        return None
    country = fields.get("location.countryOrRegion", "countryOrRegion")
    if country is None and (location := fields.get("Location")):
        country = location.rsplit(",", 1)[-1].strip()
    client = fields.get("clientAppUsed", "Client app")
    reason = fields.get("status.failureReason", "Failure reason")
    if reason and reason.lower().rstrip(".") == "other":
        reason = None
    access = fields.get("conditionalAccessStatus", "Conditional Access")
    app = fields.get("appDisplayName", "Application")
    return _event(
        raw, line,
        {
            "client_app": client, "conditional_access": access, "failure_reason": reason,
            "device": fields.get("deviceDetail.displayName", "Device ID"),
            "os": fields.get("deviceDetail.operatingSystem", "Operating System"),
            "browser": fields.get("deviceDetail.browser", "Browser"),
            "risk": fields.get("riskLevelDuringSignIn"),
            "resource": fields.get("resourceDisplayName", "Resource"),
            "user_type": fields.get("userType", "User type"),
        },
        ts=when, source="entra", category="authentication", action="sign-in", outcome=outcome, user=user,
        src_ip=parse_ip(fields.raw("ipAddress", "IP address")), country=country, app=app, event_code=code,
        message=f"Sign-in to {app or 'an application'} using {client or 'an unrecorded client'}"
        + (f": {reason}" if reason and outcome != "success" else ""),
    )  # fmt: skip


def _pairs(value: Any) -> Iterator[tuple[str, Any]]:
    """Read [{Name, Value}] / [{displayName, newValue}] lists as used by audit records."""
    if isinstance(value, list):
        for item in value[:100]:
            if isinstance(item, dict):
                look = Lookup(item)
                name = look.get("Name", "displayName", limit=128)
                if name:
                    yield name, look.raw("NewValue", "Value")


def _unquote(value: Any) -> str | None:
    """Directory audit values arrive as JSON-encoded strings or single-item arrays."""
    text = clean(value, 512)
    return clean(text.strip('[]" '), 512) if text else None


_M365_ACTIONS: tuple[tuple[str, str, str], ...] = (
    # (operation prefix after normalising, category, action)
    ("userloggedin", "authentication", "sign-in"),
    ("userloginfailed", "authentication", "sign-in"),
    ("mailboxlogin", "system", "mailbox login"),
    ("adduser", "account", "user created"),
    ("deleteuser", "account", "user deleted"),
    ("disableaccount", "account", "user disabled"),
    ("enableaccount", "account", "user enabled"),
    ("resetuserpassword", "account", "password reset"),
    ("addmembertorole", "privilege", "role assigned"),
    ("addeligiblemembertorole", "privilege", "role assigned"),
    ("removememberfromrole", "privilege", "role removed"),
    ("addmembertogroup", "account", "member added to directory group"),
    ("addrolegroupmember", "privilege", "role assigned"),
    ("newmanagementroleassignment", "privilege", "role assigned"),
    ("addmailboxpermission", "mail", "mailbox permission granted"),
    ("addrecipientpermission", "mail", "mailbox permission granted"),
    ("addmailboxfolderpermission", "mail", "mailbox folder permission granted"),
    ("newinboxrule", "mail", "inbox rule changed"),
    ("setinboxrule", "mail", "inbox rule changed"),
    ("updateinboxrules", "mail", "inbox rule changed"),
    ("setmailbox", "mail", "mailbox settings changed"),
    ("newtransportrule", "policy", "mail flow rule changed"),
    ("settransportrule", "policy", "mail flow rule changed"),
    ("setadminauditlogconfig", "policy", "audit configuration changed"),
    ("updateconditionalaccesspolicy", "policy", "conditional access policy changed"),
    ("deleteconditionalaccesspolicy", "security_control", "conditional access policy deleted"),
    ("addconditionalaccesspolicy", "policy", "conditional access policy added"),
    ("consenttoapplication", "policy", "application consent granted"),
    ("addserviceprincipalcredentials", "policy", "application credential added"),
    ("updateapplicationcertificatesandsecrets", "policy", "application credential added"),
    ("setdomainauthentication", "policy", "domain authentication changed"),
    ("setfederationsettingsondomain", "policy", "domain authentication changed"),
    ("addapproleassignment", "policy", "application permission granted"),
)


def _m365(record: dict[str, Any], raw: Any, line: int, state: _State) -> Event | None:
    outer = Lookup(record)
    inner = outer.raw("AuditData")
    if isinstance(inner, str):
        try:
            inner = load_json(inner)
        except ParseFailure:
            state.warn("Some AuditData values were not valid JSON; only the outer columns were used.")
            inner = None
    data = {**record, **inner} if isinstance(inner, dict) else record
    fields = Lookup(data)
    operation = fields.get("Operation", "Operations", "activityDisplayName")
    if not operation:
        return None

    initiator = fields.raw("initiatedBy")
    initiator = Lookup(flatten(initiator)) if isinstance(initiator, dict) else Lookup({})
    user = fields.get("UserId", "UserIds") or initiator.get("user.userPrincipalName", "app.displayName")
    address = parse_ip(fields.raw("ClientIP", "ClientIPAddress", "ActorIpAddress")) or parse_ip(
        initiator.raw("user.ipAddress")
    )

    details: dict[str, str] = {}
    target = fields.get("ObjectId")
    pairs = [*_pairs(fields.raw("Parameters")), *_pairs(fields.raw("ModifiedProperties"))]
    resources = fields.raw("targetResources")
    if isinstance(resources, list):
        for item in resources[:10]:
            if isinstance(item, dict):
                look = Lookup(item)
                target = target or look.get("userPrincipalName", "displayName", "id")
                pairs.extend(_pairs(look.raw("modifiedProperties")))
    for name, value in pairs:
        text = _unquote(value)
        if text is not None:
            details.setdefault(norm_key(name), text)

    key = norm_key(operation)
    category, action = next(
        ((c, a) for prefix, c, a in _M365_ACTIONS if key == prefix or key == prefix + "s"),
        ("system", operation),
    )
    status = norm_key(fields.get("ResultStatus", "result") or "")
    if key == "userloginfailed" or status in {"failed", "failure", "false"}:
        outcome: Outcome = "failure"
    elif key == "userloggedin" or status in {"success", "succeeded", "true"}:
        outcome = "success"
    else:
        outcome = "unknown"

    attributes: dict[str, Any] = {"operation": operation, "target": target, "workload": fields.get("Workload")}
    if category == "privilege":
        attributes["role"] = details.get("roledisplayname") or details.get("role") or (
            target if key == "addrolegroupmember" else None
        )
        attributes["target"] = details.get("member") or target
    if action == "conditional access policy changed" and _ca_disabled(details, fields):
        category, action = "security_control", "conditional access policy disabled"
    if action == "audit configuration changed" and truthy(details.get("unifiedauditlogingestionenabled")) is False:
        category, action = "security_control", "unified audit logging disabled"
    if category == "mail":
        forward = [details[name] for name in (
            "forwardingsmtpaddress", "forwardingaddress", "forwardto", "redirectto", "forwardasattachmentto",
        ) if details.get(name)]  # fmt: skip
        if key == "updateinboxrules":
            forward += _rule_recipients(fields.raw("OperationProperties"))
        attributes["forward_to"] = ", ".join(forward) or None
        attributes["access_rights"] = details.get("accessrights")
        attributes["grantee"] = details.get("user") or details.get("trustee")
        attributes["delete_message"] = details.get("deletemessage")
        attributes["target"] = details.get("identity") or target
    if key in {"newtransportrule", "settransportrule"}:
        attributes["forward_to"] = details.get("redirectmessageto") or details.get("blindcopyto")
    if category in {"policy", "system"}:
        for name, text in list(details.items())[:6]:
            attributes.setdefault(name, text)
    summary = ", ".join(f"{k}={v}" for k, v in attributes.items() if v and k != "operation")
    return _event(
        raw, line, attributes,
        ts=state.time(fields.raw("CreationTime", "activityDateTime", "CreationDate", "CreationDateTime")),
        source="m365", category=category, action=action, outcome=outcome, user=user, src_ip=address,
        app=fields.get("Workload", "loggedByService"), event_code=operation,
        message=f"{operation} {summary}",
    )  # fmt: skip


def _ca_disabled(details: dict[str, str], fields: Lookup) -> bool:
    for source in (details.get("conditionalaccesspolicy"), details.get("state"), fields.get("NewState")):
        if source and re.search(r'(^|\\?"state\\?"\s*:\s*\\?")disabled', source, re.I):
            return True
    return False


def _rule_recipients(value: Any) -> list[str]:
    found = []
    for name, text in _pairs(value):
        if norm_key(name) == "ruleactions" and isinstance(text, str):
            found += re.findall(r"[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}", text[:4096])
    return found[:10]


# ---------------------------------------------------------------- Endpoint and generic records

_ALIASES: dict[str, tuple[str, ...]] = {
    "ts": ("timestamp", "@timestamp", "time", "datetime", "date", "eventtime", "createddatetime", "created",
           "timegenerated", "firstactivitydatetime", "alertcreationtime", "ts", "firstactivity"),
    "user": ("user", "username", "userprincipalname", "accountname", "accountupn", "user.name", "account",
             "initiatingprocessaccountname", "loggedonuser", "userid"),
    "src_ip": ("srcip", "sourceip", "source.ip", "src", "clientip", "ipaddress", "localip", "remoteaddr", "ip"),
    "dst_ip": ("dstip", "destinationip", "destip", "destination.ip", "dst", "remoteip"),
    "host": ("host", "hostname", "host.name", "devicename", "computer", "computername", "computerdnsname", "machine",
             "impactedassets"),
    "country": ("country", "countryorregion", "geo.country", "source.geo.countryisocode", "countrycode"),
    "app": ("app", "application", "service", "program", "appdisplayname", "servicesource", "productname", "filename"),
    "event_code": ("eventid", "eventcode", "event.code", "alertid", "code"),
    "action": ("action", "event.action", "actiontype", "operation", "eventtype", "title", "alertname", "activity"),
    "category": ("category", "event.category"),
    "outcome": ("outcome", "event.outcome", "result", "status", "success"),
    "message": ("message", "msg", "description", "title", "alertname", "processcommandline"),
}  # fmt: skip
_CATEGORIES = {"authentication", "account", "privilege", "policy", "security_control", "process", "network", "web",
               "mail", "system"}  # fmt: skip
_GOOD = {"success", "succeeded", "successful", "ok", "true", "allow", "allowed", "accepted", "pass"}
_BAD = {"failure", "failed", "fail", "error", "denied", "deny", "false", "blocked", "block", "rejected", "drop"}


def _outcome(value: str | None) -> Outcome:
    word = norm_key(value or "")
    return "success" if word in _GOOD else "failure" if word in _BAD else "unknown"


def _generic(record: dict[str, Any], raw: Any, line: int, state: _State, source: str = "generic") -> Event | None:
    flat = flatten(record)
    fields = Lookup(flat)
    when = state.time(fields.raw(*_ALIASES["ts"]))
    values = {name: fields.get(*_ALIASES[name]) for name in _ALIASES if name not in ("ts", "src_ip", "dst_ip")}
    if when is None and not any(values.values()):
        return None
    category = norm_key(values["category"] or "").replace("securitycontrol", "security_control")
    action = values["action"] or "event"
    if category not in _CATEGORIES:
        category = "authentication" if re.fullmatch(
            r"(user)?(log|sign)(on|in)(failed|failure|success|attempted|event)?", norm_key(action)
        ) else "other"
    outcome = _outcome(values["outcome"])
    if category == "authentication" and outcome == "unknown":
        word = norm_key(action)
        outcome = "failure" if "fail" in word else "success" if "success" in word else "unknown"
    known = {alias for names in _ALIASES.values() for alias in map(norm_key, names)}
    extra = {key: value for key, value in flat.items() if norm_key(key) not in known and not isinstance(value, list)}
    command = fields.get("ProcessCommandLine", "commandline", "command")
    attributes = {"command": command, "target": fields.get("target", "targetuser"), "group": fields.get("group"),
                  "role": fields.get("role"), "severity": fields.get("severity")}  # fmt: skip
    return _event(
        raw, line, {**{k: v for k, v in attributes.items() if v}, **extra},
        ts=when, source=source, category=category, action=action, outcome=outcome, user=values["user"],
        src_ip=parse_ip(fields.raw(*_ALIASES["src_ip"])), dst_ip=parse_ip(fields.raw(*_ALIASES["dst_ip"])),
        host=values["host"], country=values["country"], app=values["app"], event_code=values["event_code"],
        message=values["message"] or action,
    )  # fmt: skip


def _endpoint(record: dict[str, Any], raw: Any, line: int, state: _State) -> Event | None:
    event = _generic(record, raw, line, state, source="endpoint")
    if event is None:
        return None
    word = norm_key(event.action + event.message)
    if event.category == "other":
        command = event.attributes.get("command")
        if norm_key(event.action).startswith("logon"):
            event.category = "authentication"
        elif re.search(r"(realtimeprotection|antivirus|tamperprotection|firewall|edr)\w{0,20}(disabled|turnedoff)", word):
            event.category, event.action, event.outcome = "security_control", "endpoint protection disabled", "success"
        elif "useraccountcreated" in word:
            event.category, event.action, event.outcome = "account", "user created", "success"
        elif command or "process" in norm_key(event.action):
            event.category = "process"
        elif "connection" in word:
            event.category = "network"
    return event


# ---------------------------------------------------------------- Line formats

_MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}
_BSD = re.compile(
    r"(?:<\d{1,3}>)?(?P<mon>[A-Z][a-z]{2}) {1,2}(?P<day>\d{1,2}) (?P<time>\d\d:\d\d:\d\d) (?P<host>\S{1,255}) "
    r"(?P<prog>[^\s:\[]{1,64})(?:\[(?P<pid>\d{1,10})\])?: ?(?P<msg>.*)"
)
_ISO = re.compile(
    r"(?:<\d{1,3}>(?:1 )?)?(?P<ts>\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d\S{0,16}) (?P<host>\S{1,255}) "
    r"(?P<prog>[^\s:\[]{1,64})(?:\[(?P<pid>\d{1,10})\]:?|:| (?P<pid2>\S{1,32}) \S{1,32} (?:-|\[.{0,512}?\])) ?(?P<msg>.*)"
)
NO_YEAR = "This log has no year in its timestamps; {year} was assumed for the first entry."


def _syslog_fields(line: str, state: _State) -> dict[str, Any] | None:
    if match := _BSD.match(line):
        month = _MONTHS.get(match["mon"].lower())
        if month is None:
            return None
        if state.year is None:
            state.year = state.assume_year or utcnow().year
            state.warn(NO_YEAR.format(year=state.year))
        elif month == 1 and state.last_month == 12:
            state.year += 1
            state.warn("The log runs past December, so later entries were placed in the following year.")
        state.last_month = month
        hour, minute, second = map(int, match["time"].split(":"))
        try:
            when = datetime(state.year, month, int(match["day"]), hour, minute, min(second, 59), tzinfo=UTC)
        except ValueError:
            when = None
        state.notes.add("Timestamps without a time zone were read as UTC.")
        return {"ts": when, **match.groupdict()}
    if match := _ISO.match(line):
        return {**match.groupdict(), "ts": state.time(match["ts"])}
    return None


_SSH_FAILED = re.compile(r"Failed (\S{1,32}) for (invalid user )?(.{0,256}?) from (\S{1,64}) port \d{1,5}")
_SSH_OK = re.compile(r"Accepted (\S{1,32}) for (\S{1,256}) from (\S{1,64}) port \d{1,5}")
_REPEATED = re.compile(r"message repeated (\d{1,6}) times: \[ ?(.*)\]$")
_SUDO = re.compile(r"\s*(\S{1,256}) : (?:(.{0,200}?) ; )?TTY=.{0,64}? ; PWD=.{0,512}? ; USER=(\S{1,256}) ;(?:.{0,256}? ;)? COMMAND=(.*)")
_NEW_USER = re.compile(r"new user: name=([^,\s]{1,256})")
_ADD_GROUP = re.compile(r"(?:add|added) '?([^'\s]{1,256})'? to (?:shadow )?group '?([^'\s]{1,256})'?")
_SUDO_GROUP = re.compile(r"user (\S{1,256}) added by (\S{1,256}) to group (\S{1,256})")


def _auth_message(program: str, message: str) -> dict[str, Any]:
    base = program.rsplit("/", 1)[-1].lower()
    if base.startswith("sshd"):
        if match := _SSH_FAILED.search(message):
            return {"category": "authentication", "action": "ssh sign-in", "outcome": "failure",
                    "user": match[3] or None, "src_ip": parse_ip(match[4]),
                    "attributes": {"method": match[1], "invalid_user": bool(match[2]) or None}}  # fmt: skip
        if match := _SSH_OK.search(message):
            return {"category": "authentication", "action": "ssh sign-in", "outcome": "success",
                    "user": match[2], "src_ip": parse_ip(match[3]), "attributes": {"method": match[1]}}  # fmt: skip
    elif base == "sudo":
        if match := _SUDO.match(message):
            note = match[2] or ""
            refused = "not in sudoers" in note.lower() or "not allowed" in note.lower() or "incorrect password" in note
            return {"category": "process", "action": "sudo command", "outcome": "failure" if refused else "success",
                    "user": match[1], "attributes": {"command": match[4], "run_as": match[3], "note": note}}  # fmt: skip
    elif base in {"useradd", "adduser"}:
        if match := _NEW_USER.search(message):
            return {"category": "account", "action": "user created", "outcome": "success",
                    "attributes": {"target": match[1]}}  # fmt: skip
    elif base in {"userdel", "deluser"} and "delete user" in message:
        return {"category": "account", "action": "user deleted", "outcome": "success"}
    elif base in {"passwd", "chpasswd"} and "password changed for" in message:
        return {"category": "account", "action": "password change", "outcome": "success",
                "attributes": {"target": message.rsplit(" ", 1)[-1]}}  # fmt: skip
    if base in {"usermod", "gpasswd", "adduser", "useradd"}:
        # usermod logs the same change again for the shadow group file.
        if "shadow group" in message:
            return {"category": "system", "action": "shadow group updated"}
        if match := _ADD_GROUP.search(message):
            return {"category": "privilege", "action": "member added to group", "outcome": "success",
                    "attributes": {"target": match[1], "group": match[2]}}  # fmt: skip
        if match := _SUDO_GROUP.search(message):
            return {"category": "privilege", "action": "member added to group", "outcome": "success",
                    "user": match[2], "attributes": {"target": match[1], "group": match[3]}}  # fmt: skip
    return {"category": "system", "action": f"{base} message"}


def _auth_line(line: str, number: int, state: _State, source: str = "auth_log") -> list[Event] | None:
    fields = _syslog_fields(line, state)
    if fields is None:
        return None
    message, repeat = fields["msg"], 1
    if match := _REPEATED.match(message):
        repeat, message = min(int(match[1]), MAX_REPEAT), match[2]
    details = _auth_message(fields["prog"], message)
    event = _event(line, number, details.pop("attributes", None), ts=fields["ts"], source=source,
                   host=fields["host"], app=fields["prog"], message=message, **details)  # fmt: skip
    return [event] * max(1, repeat)


def _syslog_line(line: str, number: int, state: _State) -> list[Event] | None:
    if _KV_FIREWALL.search(line):
        return _firewall_line(line, number, state)
    return _auth_line(line, number, state, source="syslog")


_KV_FIREWALL = re.compile(r"\bSRC=\S{1,64} DST=\S{1,64}")
_KV = re.compile(r"\b([A-Z]{2,8})=(\S{0,128})")
_VERDICT = re.compile(r"\b(BLOCK|DROP|DENY|DENIED|REJECT|ALLOW|ACCEPT|AUDIT|LIMIT)(?:ED|PED)?\b", re.I)


def _firewall_line(line: str, number: int, state: _State) -> list[Event] | None:
    if not _KV_FIREWALL.search(line):
        return None
    header = _syslog_fields(line, state) or {}
    pairs = dict(_KV.findall(line))
    verdict = _VERDICT.search(line.split(" IN=", 1)[0])
    word = verdict[1].upper() if verdict else ""
    blocked = word in {"BLOCK", "DROP", "DENY", "DENIED", "REJECT", "LIMIT"}
    allowed = word in {"ALLOW", "ACCEPT"}
    action = "connection blocked" if blocked else "connection allowed" if allowed else "connection logged"
    return [_event(
        line, number,
        {"protocol": pairs.get("PROTO"), "src_port": pairs.get("SPT"), "dst_port": pairs.get("DPT"),
         "interface": pairs.get("IN") or pairs.get("OUT")},
        ts=header.get("ts"), source="firewall", category="network", action=action,
        outcome="failure" if blocked else "success" if allowed else "unknown",
        src_ip=parse_ip(pairs.get("SRC")), dst_ip=parse_ip(pairs.get("DST")), host=header.get("host"),
        message=f"{action}: {pairs.get('PROTO', '?')} {pairs.get('SRC')} to {pairs.get('DST')}:{pairs.get('DPT', '-')}",
    )]  # fmt: skip


def _firewall_row(record: dict[str, Any], raw: Any, line: int, state: _State) -> Event | None:
    fields = Lookup(record)
    src = parse_ip(fields.raw("src", "srcip", "source", "sourceip", "source address", "src_ip"))
    dst = parse_ip(fields.raw("dst", "dstip", "destination", "destinationip", "destination address", "dst_ip"))
    if src is None and dst is None:
        return None
    outcome = _outcome(fields.get("action", "verdict", "disposition"))
    action = {"success": "connection allowed", "failure": "connection blocked"}.get(outcome, "connection logged")
    port = fields.get("dstport", "destinationport", "dport", "destination port", "port")
    protocol = fields.get("protocol", "proto")
    return _event(
        raw, line, {"protocol": protocol, "dst_port": port, "rule": fields.get("rule", "rulename", "policy"),
                    "src_port": fields.get("srcport", "sourceport", "sport")},
        ts=state.time(fields.raw(*_ALIASES["ts"])), source="firewall", category="network", action=action,
        outcome=outcome, src_ip=src, dst_ip=dst, host=fields.get("device", "firewall", "host"),
        user=fields.get("user", "username"), message=f"{action}: {protocol or '?'} {src} to {dst}:{port or '-'}",
    )  # fmt: skip


_WEB = re.compile(
    r'(?P<ip>\S{1,64}) \S{1,128} (?P<user>\S{1,256}) \[(?P<ts>[^\]]{10,40})\] "(?P<req>(?:[^"\\]|\\.)*)" '
    r'(?P<status>\d{3}) (?P<size>\d{1,18}|-)(?: "(?P<ref>(?:[^"\\]|\\.)*)" "(?P<ua>(?:[^"\\]|\\.)*)")?'
)


def _web_line(line: str, number: int, state: _State) -> list[Event] | None:
    match = _WEB.match(line)
    if match is None:
        return None
    try:
        when = datetime.strptime(match["ts"], "%d/%b/%Y:%H:%M:%S %z").astimezone(UTC)
    except (ValueError, OverflowError):
        when = None
    parts = match["req"].split(" ")
    status = int(match["status"])
    return [_event(
        line, number,
        {"method": parts[0] if len(parts) > 1 else None, "path": parts[1] if len(parts) > 1 else match["req"],
         "size": match["size"], "referrer": match["ref"], "user_agent": match["ua"]},
        ts=when, source="web", category="web", action="http request",
        outcome="success" if status < 400 else "failure", user=match["user"], src_ip=parse_ip(match["ip"]),
        event_code=str(status), message=f"{match['req'][:512]} returned {status}",
    )]  # fmt: skip


# ---------------------------------------------------------------- Detection and driving

_RecordParser = Callable[[dict[str, Any], Any, int, _State], Event | None]
_LineParser = Callable[[str, int, _State], list[Event] | None]
_RECORDS: dict[str, _RecordParser] = {
    "entra_signin": _entra, "m365_audit": _m365, "endpoint": _endpoint, "firewall": _firewall_row,
    "json": _generic, "csv": _generic,
}  # fmt: skip
_LINES: dict[str, _LineParser] = {
    "firewall": _firewall_line, "auth_log": _auth_line, "web_access": _web_line, "syslog": _syslog_line,
}  # fmt: skip
_AUTH_PROGRAMS = re.compile(r" (?:\S*/)?(?:sshd(?:-session)?|sudo|su|useradd|usermod|userdel|passwd|groupadd|gpasswd|systemd-logind|CRON|adduser|chpasswd)(?:\[\d+\])?: ")


def _classify_keys(keys: Iterable[str], default: str) -> str:
    names = {norm_key(key) for key in keys}
    if "auditdata" in names or (names & {"operation", "operations"} and names & {"workload", "recordtype", "resultstatus"}):
        return "m365_audit"
    if "activitydisplayname" in names and names & {"initiatedby", "targetresources"}:
        return "m365_audit"
    if names & {"userprincipalname", "username", "user"} and names & {
        "clientappused", "clientapp", "signinerrorcode", "conditionalaccessstatus", "conditionalaccess"
    }:
        return "entra_signin"
    if names & {"devicename", "computerdnsname", "machineid", "deviceid"} and names & {
        "actiontype", "alertid", "threatname", "processcommandline", "detectionsource", "severity"
    }:
        return "endpoint"
    if names & {"src", "srcip", "sourceip", "source", "sourceaddress"} and names & {
        "dst", "dstip", "destinationip", "destination", "destinationaddress"
    } and names & {"action", "verdict", "disposition"}:
        return "firewall"
    return default


def detect_format(data: bytes) -> LogFormat:
    """Best guess at the format. Raises ParseFailure when nothing fits."""
    if data.startswith(b"ElfFile\x00"):
        return "windows_evtx"
    head = decode(data[:262_144])[0].lstrip("\ufeff \t\r\n")
    if head.startswith("<") and re.search(r"<Events?[\s>]", head[:4096]):
        return "windows_xml"
    if head[:1] in "{[":
        import json

        body = head
        if head[0] == "[":
            body = head[1:].lstrip()
        elif match := re.search(r'"(?:value|records|events|results|data)"\s*:\s*\[\s*(?=\{)', head[:4096], re.I):
            body = head[match.end() :]
        try:
            first, _ = json.JSONDecoder().raw_decode(body)
        except (ValueError, RecursionError):
            return "json"
        return _classify_keys(first, "json") if isinstance(first, dict) else "json"  # type: ignore[return-value]

    lines = [line for line in head.splitlines()[:200] if line.strip()]
    if not lines:
        raise ParseFailure("The file is empty.")
    votes: Counter[str] = Counter()
    for line in lines:
        line = line[:MAX_LINE]
        if _KV_FIREWALL.search(line):
            votes["firewall"] += 1
        elif _WEB.match(line):
            votes["web_access"] += 1
        elif _BSD.match(line) or _ISO.match(line):
            votes["auth_log" if _AUTH_PROGRAMS.search(line[:400]) else "syslog"] += 1
    if votes and sum(votes.values()) * 2 >= len(lines):
        if len(votes) > 1 and set(votes) <= {"auth_log", "syslog"}:
            return "auth_log" if votes["auth_log"] * 2 >= len(lines) else "syslog"
        # A mixed syslog file: the syslog parser also understands firewall and auth lines.
        name, count = votes.most_common(1)[0]
        return name if count * 10 >= sum(votes.values()) * 9 or name == "web_access" else "syslog"  # type: ignore
    header = lines[0]
    delimiter = max(",;\t", key=header.count)
    if header.count(delimiter) >= 1 and "\x00" not in header:
        return _classify_keys((cell.strip(' "') for cell in header.split(delimiter)), "csv")  # type: ignore
    raise ParseFailure("The log format was not recognised. Choose the format and try again.")


def _iter_json(text: str, state: _State) -> Iterator[tuple[int, Any]]:
    """Whole-document JSON, or one JSON document per line."""
    stripped = text.lstrip()
    try:
        yield from enumerate(json_records(load_json(stripped)), 1)
        return
    except ParseFailure as failure:
        first = stripped.split("\n", 1)[0].strip()
        if not (first.startswith("{") and first.endswith("}")):
            raise failure
    for number, line in enumerate(text.split("\n"), 1):
        if not line.strip():
            continue
        if len(line) > MAX_XML_EVENT:
            state.warn("Some records were too large and were skipped.")
            yield number, None
            continue
        try:
            yield number, load_json(line)
        except ParseFailure:
            state.warn("Some lines were not valid JSON and were skipped.")
            yield number, None


def _parse_records(text: str, parser: _RecordParser, state: _State) -> Iterator[Event]:
    if text.lstrip()[:1] in ("{", "["):
        rows: Iterator[tuple[int, Any]] = _iter_json(text, state)
    else:
        rows = csv_dicts(text, state.problems)
    for number, record in rows:
        state.total += 1
        if state.total > MAX_LINES:
            state.warn(f"Only the first {MAX_LINES:,} records were read.")
            return
        event = parser(record, record, number, state) if isinstance(record, dict) else None
        if event is None:
            state.skipped += 1
        else:
            yield event


def _parse_lines(text: str, parser: _LineParser, state: _State) -> Iterator[Event]:
    position, number = 0, 0
    while position < len(text):
        end = text.find("\n", position)
        end = len(text) if end < 0 else end
        line = text[position : min(end, position + MAX_LINE)].rstrip("\r")
        if end - position > MAX_LINE:
            state.warn(f"Lines longer than {MAX_LINE:,} characters were cut.")
        position = end + 1
        number += 1
        if not line.strip():
            continue
        state.total += 1
        if state.total > MAX_LINES:
            state.warn(f"Only the first {MAX_LINES:,} lines were read.")
            return
        events = parser(line, number, state)
        if events is None:
            state.skipped += 1
        else:
            state.parsed += 1 - len(events)  # a repeated line is still one parsed line
            yield from events


def parse_log(
    source: bytes | BinaryIO,
    *,
    format: LogFormat | None = None,  # noqa: A002 - matches the result field
    assume_year: int | None = None,
    max_bytes: int = MAX_BYTES,
    max_events: int = MAX_EVENTS,
) -> ParseResult:
    """Parse a log in this process. Raises ParseFailure with a message that is safe to show."""
    if format is not None and format not in FORMATS:
        raise ParseFailure("That log format is not supported.")
    if assume_year is not None and not 1990 <= assume_year <= 2100:
        raise ParseFailure("The assumed year must be between 1990 and 2100.")
    data = read_bounded(source, max_bytes)
    chosen: LogFormat = format or detect_format(data)
    state = _State(assume_year)
    if chosen == "windows_evtx":
        stream = _parse_evtx(data, state)
    else:
        text, warning = decode(data)
        del data
        if warning:
            state.warn(warning)
        text = text.replace("\x00", "")
        if chosen == "windows_xml":
            stream = _parse_windows_xml(text, state)
        elif chosen in _LINES and not (
            chosen == "firewall" and not _KV_FIREWALL.search(text[:262_144])
        ):
            stream = _parse_lines(text, _LINES[chosen], state)
        else:
            stream = _parse_records(text, _RECORDS[chosen], state)

    events: list[Event] = []
    for event in stream:
        state.parsed += 1
        events.append(event)
        if len(events) >= max_events:
            state.warn(f"Only the first {max_events:,} events were kept.")
            break
    if not events:
        raise ParseFailure(f"No {chosen} events could be read from this file.")
    # Without a stated year, entries that would lie in the future belong to last year.
    if state.year is not None and assume_year is None:
        newest = max((event.ts for event in events if event.ts), default=None)
        if newest and newest > utcnow() + timedelta(days=1):
            events = [event.model_copy(update={"ts": _last_year(event.ts)}) for event in events]
            state.problems = [
                p if not p.startswith("This log has no year")
                else NO_YEAR.format(year=(state.assume_year or utcnow().year) - 1)
                for p in state.problems
            ]  # fmt: skip
    undated = sum(event.ts is None for event in events)
    if undated:
        state.warn(f"{undated:,} events have no usable timestamp, so time-based rules ignore them.")
    if state.skipped:
        state.warn(f"{state.skipped:,} of {state.total:,} entries could not be read as {chosen} and were skipped.")
    return ParseResult(
        events=events, format=chosen, total_lines=state.total, parsed=state.parsed, skipped=state.skipped,
        warnings=[*state.problems, *sorted(state.notes)],
    )  # fmt: skip


def _last_year(value: datetime | None) -> datetime | None:
    try:
        return value.replace(year=value.year - 1) if value else None
    except ValueError:  # 29 February
        return None


def sandbox_entry(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    allowed = {"format", "assume_year", "max_bytes", "max_events"}
    result = parse_log(handle, **{key: value for key, value in args.items() if key in allowed})
    # Defaults are left out to keep the pipe small; Event restores them.
    return result.model_dump(mode="json", exclude_defaults=True)


def parse_log_isolated(
    path: str | os.PathLike[str],
    *,
    format: LogFormat | None = None,  # noqa: A002
    assume_year: int | None = None,
    max_events: int = MAX_EVENTS,
    **limits: Any,
) -> tuple[ParseResult, dict[str, bool]]:
    """Parse an untrusted file in the sandbox. Returns (result, isolation report).

    ``limits`` are passed to ``sandbox.run_isolated``, whose exceptions propagate.
    """
    reply = sandbox.run_isolated(
        "logs.parse", path, {"format": format, "assume_year": assume_year, "max_events": max_events}, **limits
    )
    return ParseResult.model_validate(reply["result"]), reply["isolation"]
