"""Explainable detection rules over normalised events.

A detection is a reason to look, not a verdict. Summaries say what the log records and what that is
consistent with; they never state that an account or host is compromised. Confidence describes how
directly the evidence shows the *described behaviour*, and ``confidence_reason`` says why.

ATT&CK identifiers follow Enterprise ATT&CK v20.1, in which T1562.* was replaced by T1685/T1686.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Sequence
from datetime import datetime, timedelta
from statistics import median
from typing import Any, Literal

from pydantic import BaseModel, Field

from .logs import Event

Severity = Literal["informational", "low", "medium", "high"]
Confidence = Literal["low", "medium", "high"]
MAX_EVIDENCE = 25
EXCERPT = 240


class Rule(BaseModel):
    id: str
    title: str
    description: str
    rationale: str
    severity: Severity
    mitre: list[str]
    parameters: dict[str, Any] = Field(default_factory=dict)
    false_positives: list[str]
    recommended_steps: list[str]


class Evidence(BaseModel):
    index: int
    """Position in the list of events passed to run_detections."""
    line: int
    ts: datetime | None
    excerpt: str


class Detection(BaseModel):
    id: str
    """Stable for the same rule and evidence, so repeated runs can be de-duplicated."""
    rule_id: str
    title: str
    severity: Severity
    confidence: Confidence
    confidence_reason: str
    summary: str
    evidence: list[Evidence]
    evidence_total: int
    entities: dict[str, list[str]]
    first_seen: datetime | None
    last_seen: datetime | None
    mitre: list[str]


Item = tuple[int, Event]
_Implementation = Callable[[Rule, dict[str, Any], list[Item]], Iterable[Detection]]
RULES: dict[str, Rule] = {}
_CHECKS: dict[str, _Implementation] = {}


def _rule(**fields: Any) -> Callable[[_Implementation], _Implementation]:
    rule = Rule(**fields)

    def register(function: _Implementation) -> _Implementation:
        RULES[rule.id] = rule
        _CHECKS[rule.id] = function
        return function

    return register


# ---------------------------------------------------------------- helpers

_SERVICE = {"system", "local service", "network service", "anonymous logon", "", "not available"}


def _name(event: Event) -> str:
    return (event.user or "").strip().lower()


def _person(event: Event) -> bool:
    """Skip machine and built-in accounts, whose constant logons would drown everything else."""
    name = _name(event)
    return name not in _SERVICE and not name.endswith("$") and not re.match(r"(dwm|umfd)-\d", name)


def _auth(items: list[Item], outcome: str) -> list[Item]:
    return [
        item for item in items
        if item[1].category == "authentication" and item[1].outcome == outcome and item[1].ts and _person(item[1])
    ]  # fmt: skip


def _group(items: Iterable[Item], key: Callable[[Event], str | None]) -> dict[str, list[Item]]:
    groups: dict[str, list[Item]] = defaultdict(list)
    for item in items:
        value = key(item[1])
        if value:
            groups[value].append(item)
    return dict(sorted(groups.items()))


def _bursts(items: list[Item], window: timedelta, threshold: int) -> list[list[Item]]:
    """Merge every sliding window holding at least ``threshold`` dated events into runs."""
    runs: list[tuple[int, int]] = []
    start = 0
    for end in range(len(items)):
        while items[end][1].ts - items[start][1].ts > window:  # type: ignore[operator]
            start += 1
        if end - start + 1 >= threshold:
            if runs and start <= runs[-1][1]:
                runs[-1] = (runs[-1][0], end)
            else:
                runs.append((start, end))
    return [items[a : b + 1] for a, b in runs]


def _span(items: Sequence[Item]) -> str:
    times = [event.ts for _, event in items if event.ts]
    seconds = int((max(times) - min(times)).total_seconds()) if times else 0
    if seconds < 120:
        return f"{seconds} seconds"
    if seconds < 7200:
        return f"{seconds // 60} minutes"
    return f"{seconds // 3600} hours"


def _count(number: int, noun: str) -> str:
    return f"{number:,} {noun}{'' if number == 1 else 's'}"


def _some(values: Iterable[str], limit: int = 3) -> str:
    unique = list(dict.fromkeys(values))
    shown = ", ".join(unique[:limit])
    return shown + (f" and {len(unique) - limit} more" if len(unique) > limit else "")


def _detect(
    rule: Rule, items: Sequence[Item], summary: str, confidence: Confidence, reason: str,
    *, severity: Severity | None = None, title: str | None = None,
) -> Detection:  # fmt: skip
    if summary.startswith("an unrecorded"):
        summary = "A" + summary[1:]
    # When there is more than fits, keep both ends: how it started and how it finished.
    items = sorted(items, key=lambda item: item[0])
    shown = list(items)
    if len(shown) > MAX_EVIDENCE:
        half = MAX_EVIDENCE // 2
        shown = [*shown[: MAX_EVIDENCE - half], *shown[-half:]]
    entities: dict[str, list[str]] = {}
    for label, values in (
        ("users", (e.user for _, e in items)), ("source_ips", (e.src_ip for _, e in items)),
        ("hosts", (e.host for _, e in items)), ("countries", (e.country for _, e in items)),
        ("targets", (e.attributes.get("target") for _, e in items)),
    ):  # fmt: skip
        found = list(dict.fromkeys(value for value in values if value))[:50]
        if found:
            entities[label] = found
    times = [event.ts for _, event in items if event.ts]
    digest = hashlib.sha256(rule.id.encode())
    for _, event in items:
        digest.update(f"|{event.line}|{event.ts}|{event.message}".encode())
    return Detection(
        id=digest.hexdigest()[:20], rule_id=rule.id, title=title or rule.title, severity=severity or rule.severity,
        confidence=confidence, confidence_reason=reason, summary=summary,
        evidence=[
            Evidence(index=i, line=e.line, ts=e.ts, excerpt=(e.message or e.action)[:EXCERPT]) for i, e in shown
        ],
        evidence_total=len(items), entities=entities,
        first_seen=min(times, default=None), last_seen=max(times, default=None), mitre=rule.mitre,
    )  # fmt: skip


def _minutes(params: dict[str, Any], name: str = "window_minutes") -> timedelta:
    return timedelta(minutes=float(params[name]))


# ---------------------------------------------------------------- failed sign-ins


@_rule(
    id="auth.repeated_failures_user",
    title="Repeated failed sign-ins for one account",
    description="Many failed sign-ins for the same account within a short sliding window.",
    rationale="People mistype a password a few times. A longer run is consistent with password guessing or with "
    "software that keeps retrying an old password.",
    severity="medium",
    mitre=["T1110.001"],
    parameters={"threshold": 6, "window_minutes": 10},
    false_positives=["A saved password that has since changed", "A service or phone retrying old credentials"],
    recommended_steps=[
        "Check whether a sign-in succeeded soon after the failures.",
        "Ask the account owner whether they were trying to sign in.",
        "Confirm that multi-factor authentication and lockout apply to the account.",
    ],
)
def _failures_user(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    for user, group in _group(_auth(items, "failure"), _name).items():
        for run in _bursts(group, _minutes(params), int(params["threshold"])):
            sources = {event.src_ip for _, event in run if event.src_ip}
            strong = len(run) >= 3 * int(params["threshold"])
            yield _detect(
                rule, run,
                f"{_count(len(run), 'failed sign-in')} for {user} in {_span(run)}, from "
                f"{_some(sorted(sources)) or 'an unrecorded source'}. This is consistent with password guessing or a "
                "client retrying an old password, and needs review.",
                "high" if strong else "medium",
                f"{len(run)} failures were logged against a threshold of {params['threshold']}"
                + ("; a run this long is unlikely to be typing mistakes." if strong
                   else "; a shorter run can still be a person or a saved password."),
            )  # fmt: skip


@_rule(
    id="auth.repeated_failures_source",
    title="Repeated failed sign-ins from one source",
    description="Many failed sign-ins from the same address within a short sliding window, across any accounts.",
    rationale="Grouping by source shows guessing that moves between accounts and so stays under per-account limits.",
    severity="medium",
    mitre=["T1110"],
    parameters={"threshold": 10, "window_minutes": 10},
    false_positives=["A shared office or VPN address", "A misconfigured application server"],
    recommended_steps=[
        "Identify the source address and whether it belongs to your organisation.",
        "List any successful sign-ins from the same address.",
        "Consider blocking or rate-limiting the source if it is not expected.",
    ],
)
def _failures_source(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    for source, group in _group(_auth(items, "failure"), lambda e: e.src_ip).items():
        for run in _bursts(group, _minutes(params), int(params["threshold"])):
            users = {_name(event) for _, event in run}
            strong = len(run) >= 3 * int(params["threshold"])
            yield _detect(
                rule, run,
                f"{source} produced {_count(len(run), 'failed sign-in')} against {_count(len(users), 'account')} in "
                f"{_span(run)}. This is consistent with automated guessing or a misconfigured system, and needs review.",
                "high" if strong else "medium",
                f"{len(run)} failures from one address against a threshold of {params['threshold']}"
                + ("." if strong else "; a shared address could produce the same pattern."),
            )  # fmt: skip


@_rule(
    id="auth.password_spray",
    title="Pattern consistent with password spraying",
    description="One source fails against many different accounts with only a few attempts each.",
    rationale="Trying a few common passwords against many accounts avoids lockout. Ordinary mistakes rarely touch many "
    "accounts from one place.",
    severity="high",
    mitre=["T1110.003"],
    parameters={"min_users": 6, "max_typical_attempts": 3, "window_minutes": 30},
    false_positives=["A shared gateway during a password or identity-provider problem", "An authorised security test"],
    recommended_steps=[
        "Check every targeted account for a later successful sign-in.",
        "Confirm that legacy authentication is blocked and multi-factor authentication is enforced.",
        "Block the source if it is not one of yours.",
    ],
)
def _spray(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    window, wanted = _minutes(params), int(params["min_users"])
    for source, group in _group(_auth(items, "failure"), lambda e: e.src_ip).items():
        # Slide a window that tracks distinct accounts, then merge the windows that qualify.
        users: Counter[str] = Counter()
        runs: list[tuple[int, int]] = []
        start = 0
        for end, (_, event) in enumerate(group):
            users[_name(event)] += 1
            while event.ts - group[start][1].ts > window:  # type: ignore[operator]
                name = _name(group[start][1])
                users[name] -= 1
                if not users[name]:
                    del users[name]
                start += 1
            if len(users) >= wanted and (end - start + 1) / len(users) <= float(params["max_typical_attempts"]):
                if runs and start <= runs[-1][1]:
                    runs[-1] = (runs[-1][0], end)
                else:
                    runs.append((start, end))
        for first, last in runs:
            run = group[first : last + 1]
            names = {_name(event) for _, event in run}
            # The opening moments of heavy guessing also show few attempts each, so judge the run
            # together with what the source did next. The median ignores one heavily tried account.
            begin, finish = run[0][1].ts, run[-1][1].ts
            nearby = Counter(
                _name(event) for _, event in group if begin <= event.ts <= finish + window  # type: ignore[operator]
            )
            windows = max(1.0, (finish - begin) / window)  # type: ignore[operator]
            if median(nearby.values()) > float(params["max_typical_attempts"]) * windows:
                continue
            yield _detect(
                rule, run,
                f"{source} failed to sign in to {_count(len(names), 'account')} with {_count(len(run), 'attempt')} in "
                f"{_span(run)}. Few attempts across many accounts is consistent with password spraying and needs review.",
                "high" if len(names) >= 2 * wanted else "medium",
                f"{len(names)} accounts were tried from one address, averaging {len(run) / len(names):.1f} attempts each"
                + ("." if len(names) >= 2 * wanted else "; a shared gateway could look similar at this scale."),
            )  # fmt: skip


@_rule(
    id="auth.success_after_failures",
    title="Successful sign-in after repeated failures",
    description="An account signs in successfully shortly after a run of failures.",
    rationale="This is the point where guessing would have worked. It is also what a person who finally remembers "
    "their password looks like, so the source matters.",
    severity="high",
    mitre=["T1110", "T1078"],
    parameters={"min_failures": 5, "window_minutes": 30},
    false_positives=["The owner remembered or reset the password", "A password manager was updated"],
    recommended_steps=[
        "Contact the account owner through a known channel and confirm the sign-in.",
        "Review what the session did after signing in.",
        "If it cannot be explained, revoke sessions and reset the credential.",
    ],
)
def _success_after(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    window = _minutes(params)
    both = sorted([*_auth(items, "failure"), *_auth(items, "success")], key=lambda item: (item[1].ts, item[0]))
    for user, group in _group(both, _name).items():
        failures: list[Item] = []
        for item in group:
            event = item[1]
            if event.outcome == "failure":
                failures.append(item)
                continue
            recent = [f for f in failures if event.ts - f[1].ts <= window]  # type: ignore[operator]
            failures = []
            if len(recent) < int(params["min_failures"]):
                continue
            same = bool(event.src_ip) and any(f[1].src_ip == event.src_ip for f in recent)
            yield _detect(
                rule, [*recent, item],
                f"{user} signed in from {event.src_ip or 'an unrecorded source'} after "
                f"{_count(len(recent), 'failure')} in the preceding {params['window_minutes']} minutes. This is "
                "consistent with a guessed password or with the owner getting it right, and needs review.",
                "high" if same and len(recent) >= 2 * int(params["min_failures"]) else "medium" if same else "low",
                f"{len(recent)} failures came first; the successful sign-in "
                + ("used an address that had also failed." if same
                   else "came from a different or unrecorded address, so the two may be unrelated."),
            )  # fmt: skip


# ---------------------------------------------------------------- unusual authentication


@_rule(
    id="auth.country_change",
    title="Sign-ins from different countries close together",
    description="One account signs in successfully from two or more countries within a short time.",
    rationale="Travel between countries takes time. The countries are the ones recorded in the log: no location lookup "
    "or distance calculation is made here.",
    severity="medium",
    mitre=["T1078"],
    parameters={"window_minutes": 180, "ignore_countries": []},
    false_positives=["A VPN, proxy or mobile network that exits elsewhere", "Wrong location data for the address"],
    recommended_steps=[
        "Ask the account owner about travel and VPN use.",
        "Compare the device, browser and application of each sign-in.",
        "If either sign-in is unexplained, revoke sessions and reset the credential.",
    ],
)
def _country(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    window = _minutes(params)
    ignored = {str(value).upper() for value in params["ignore_countries"]}
    placed = [i for i in _auth(items, "success") if i[1].country and i[1].country.upper() not in ignored]
    for user, group in _group(placed, _name).items():
        run: list[Item] = []
        runs: list[list[Item]] = []
        for before, after in zip(group, group[1:], strict=False):
            changed = before[1].country.upper() != after[1].country.upper()  # type: ignore[union-attr]
            if changed and after[1].ts - before[1].ts <= window:  # type: ignore[operator]
                if run and run[-1] is before:
                    run.append(after)
                else:
                    run = [before, after]
                    runs.append(run)
        for pairs in runs:
            countries = list(dict.fromkeys(event.country or "" for _, event in pairs))
            devices = {event.attributes.get("os") or event.attributes.get("browser") for _, event in pairs} - {None}
            addresses = {event.src_ip for _, event in pairs}
            clear = len(addresses) > 1 and (len(devices) > 1 or len(countries) > 2)
            yield _detect(
                rule, pairs,
                f"{user} signed in from {_some(countries)} within {_span(pairs)}, according to the log's own location "
                "field. This is consistent with a VPN or with someone else using the account, and needs review.",
                "medium" if clear else "low",
                "The locations come from the log and can be wrong. "
                + ("The addresses and the devices or number of countries differ too, which makes a VPN less likely."
                   if clear else "Nothing else about the sign-ins separates travel or VPN use from misuse."),
            )  # fmt: skip


@_rule(
    id="auth.out_of_hours",
    title="Sign-in outside the account's usual hours",
    description="Successful sign-ins outside working hours for an account that normally signs in during them.",
    rationale="A change in timing is weak evidence alone but useful next to other findings. Accounts without enough "
    "in-hours history are left out, because nothing can be called unusual for them.",
    severity="low",
    mitre=["T1078"],
    parameters={
        "start_hour": 7, "end_hour": 20, "utc_offset_minutes": 0, "weekend_is_out_of_hours": True,
        "min_usual_signins": 5, "max_unusual_share": 0.25,
    },
    false_positives=["Overtime, on-call work or travel", "The wrong UTC offset in the rule settings"],
    recommended_steps=[
        "Check that the rule's hours and UTC offset match where the person works.",
        "Look at the source address, device and application of the sign-in.",
    ],
)  # fmt: skip
def _hours(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    offset = timedelta(minutes=float(params["utc_offset_minutes"]))

    def unusual(event: Event) -> bool:
        local = event.ts + offset  # type: ignore[operator]
        weekend = bool(params["weekend_is_out_of_hours"]) and local.weekday() >= 5
        return weekend or not int(params["start_hour"]) <= local.hour < int(params["end_hour"])

    for user, group in _group(_auth(items, "success"), _name).items():
        odd = [item for item in group if unusual(item[1])]
        usual = [item for item in group if not unusual(item[1])]
        if not odd or len(usual) < int(params["min_usual_signins"]):
            continue
        if len(odd) / len(group) > float(params["max_unusual_share"]):
            continue
        known = {event.src_ip for _, event in usual}
        fresh = any(event.src_ip and event.src_ip not in known for _, event in odd)
        yield _detect(
            rule, odd,
            f"{user} signed in {_count(len(odd), 'time')} outside {params['start_hour']:02}:00 to "
            f"{params['end_hour']:02}:00, compared with {len(usual)} in-hours sign-ins in this log. Timing alone proves "
            "little; review it together with other activity.",
            "medium" if fresh else "low",
            "The pattern differs from this account's own history"
            + (" and at least one address was not seen in its usual sign-ins." if fresh
               else ", but the addresses are ones it normally uses."),
        )  # fmt: skip


LEGACY_CLIENTS = {
    "exchange activesync", "imap4", "imap", "pop3", "pop", "authenticated smtp", "smtp", "mapi over http",
    "exchange web services", "exchange online powershell", "other clients", "other clients; imap",
    "other clients; pop", "other clients; smtp", "autodiscover", "offline address book",
    "outlook anywhere (rpc over http)", "reporting web services",
}  # fmt: skip


@_rule(
    id="auth.legacy_protocol",
    title="Legacy authentication used",
    description="A sign-in used a protocol that cannot complete multi-factor authentication.",
    rationale="Legacy protocols such as IMAP, POP and SMTP AUTH accept a password alone, which makes them a common "
    "target for guessing.",
    severity="medium",
    mitre=["T1078.004"],
    parameters={"clients": sorted(LEGACY_CLIENTS)},
    false_positives=["A printer, scanner or older mail app that is known and accepted"],
    recommended_steps=[
        "Identify the device or application and plan its move to modern authentication.",
        "Block legacy authentication with Conditional Access once dependencies are known.",
    ],
)
def _legacy(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    clients = {str(value).lower() for value in params["clients"]}
    used = [
        item for item in items
        if item[1].category == "authentication" and (item[1].attributes.get("client_app") or "").lower() in clients
    ]  # fmt: skip
    for user, group in _group(used, _name).items():
        worked = [item for item in group if item[1].outcome == "success"]
        names = sorted({event.attributes["client_app"] for _, event in group})
        yield _detect(
            rule, group,
            f"{user} had {_count(len(group), 'sign-in attempt')} through {_some(names)}, of which {len(worked)} "
            + ("succeeded. This protocol cannot prompt for a second factor, so the client needs review." if worked
               else "succeeded. The protocol is being tried but was not accepted in this log."),
            "high" if worked else "medium",
            "The log names the client protocol directly."
            + ("" if worked else " No attempt succeeded, so whether the protocol is still allowed is not shown."),
            severity="medium" if worked else "low",
        )  # fmt: skip


# ---------------------------------------------------------------- changes


def _allowed(event: Event, names: Iterable[Any]) -> bool:
    return _name(event) in {str(name).lower() for name in names}


_ADMIN_ACTIONS = {
    "service installed", "scheduled task created", "audit policy changed", "defender configuration changed",
    "firewall setting changed", "mail flow rule changed", "application consent granted",
    "application credential added", "application permission granted", "domain authentication changed",
    "conditional access policy changed", "conditional access policy added", "audit configuration changed",
}  # fmt: skip
_SENSITIVE_ACTIONS = {
    "application credential added", "domain authentication changed", "mail flow rule changed",
    "application permission granted", "application consent granted",
}  # fmt: skip


@_rule(
    id="admin.configuration_change",
    title="Administrative configuration change",
    description="A service, scheduled task, policy, mail-flow rule or application credential was added or changed.",
    rationale="These changes are routine when planned and important when not. The log cannot show whether a change was "
    "approved, so each one should match a known piece of work.",
    severity="medium",
    mitre=["T1098", "T1484"],
    parameters={"expected_admins": [], "ignore_actions": ["defender configuration changed", "firewall setting changed"]},
    false_positives=["Planned maintenance", "Software installation or updates", "Device-management tools"],
    recommended_steps=[
        "Match the change to a ticket or ask the administrator named in the log.",
        "Compare the new configuration with the approved one.",
        "Revert the change if nobody can explain it.",
    ],
)
def _admin(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    ignored = {str(value).lower() for value in params["ignore_actions"]}
    changes = [
        item for item in items
        if item[1].action in _ADMIN_ACTIONS and item[1].action not in ignored and item[1].outcome != "failure"
        and not _allowed(item[1], params["expected_admins"])
    ]  # fmt: skip
    for key, group in _group(changes, lambda e: f"{_name(e) or 'an unrecorded account'}\t{e.action}").items():
        user, action = key.split("\t", 1)
        targets = [e.attributes.get("service") or e.attributes.get("task") or e.attributes.get("target") or ""
                   for _, e in group]  # fmt: skip
        listed = _some(filter(None, targets))
        yield _detect(
            rule, group,
            f"{user} made {_count(len(group), 'change')} recorded as '{action}'"
            + (f" affecting {listed}" if listed else "") + ". Confirm that this was planned.",
            "low",
            "The log shows that the change was made but not whether it was approved. Add known administrators to this "
            "rule's settings to narrow it.",
            severity="medium" if action in _SENSITIVE_ACTIONS else "low",
            title=f"Administrative change: {action}",
        )  # fmt: skip


_DISABLED_ACTIONS = {
    "audit log cleared": ("T1685.005", "high"), "event log cleared": ("T1685.005", "medium"),
    "real-time protection disabled": ("T1685", "high"), "antispyware scanning disabled": ("T1685", "high"),
    "antivirus scanning disabled": ("T1685", "high"), "endpoint protection disabled": ("T1685", "high"),
    "firewall disabled": ("T1686", "high"), "unified audit logging disabled": ("T1685.002", "high"),
    "conditional access policy disabled": ("T1556.009", "high"),
    "conditional access policy deleted": ("T1556.009", "high"),
}  # fmt: skip
_DISABLING_COMMANDS: tuple[tuple[re.Pattern[str], str, str], ...] = (
    (re.compile(r"\bufw\s+(--force\s+)?disable\b"), "the host firewall", "T1686"),
    (re.compile(r"\b(systemctl|service)\b.{0,60}\b(stop|disable|mask)\b.{0,60}\b(ufw|firewalld|nftables|iptables)\b"),
     "the host firewall", "T1686"),
    (re.compile(r"\b(systemctl|service)\b.{0,60}\b(stop|disable|mask)\b.{0,60}\b(auditd|rsyslog|syslog-ng)\b"),
     "system logging", "T1685.004"),
    (re.compile(r"\b(iptables|nft)\s+(-F|--flush|flush\s+ruleset)", re.I), "firewall rules", "T1686"),
    (re.compile(r"\bsetenforce\s+0\b"), "SELinux enforcement", "T1685"),
    (re.compile(r"netsh\s+advfirewall\s+set\s+\w+\s+state\s+off", re.I), "Windows Firewall", "T1686"),
    (re.compile(r"Set-MpPreference\b.{0,200}-Disable\w+\s+(\$true|1)\b", re.I), "a Microsoft Defender feature", "T1685"),
    (re.compile(r"\bwevtutil(\.exe)?\s+(cl|clear-log)\b", re.I), "a Windows event log", "T1685.005"),
)  # fmt: skip


@_rule(
    id="control.disabled",
    title="Security control disabled or log cleared",
    description="Malware protection, a firewall, auditing or a Conditional Access policy was turned off, or an event log "
    "was cleared.",
    rationale="Turning off a control removes protection and evidence, so it needs a clear owner and a reason.",
    severity="high",
    mitre=["T1685", "T1686"],
    parameters={"expected_admins": []},
    false_positives=["Planned maintenance or troubleshooting", "Another security product taking over"],
    recommended_steps=[
        "Confirm who made the change and why, and turn the control back on.",
        "Look at what happened on the host or tenant shortly before and after.",
        "Check central log copies for the period, because local logs may be incomplete.",
    ],
)
def _disabled(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    direct = [
        item for item in items
        if item[1].action in _DISABLED_ACTIONS and item[1].category == "security_control"
        and item[1].outcome != "failure" and not _allowed(item[1], params["expected_admins"])
    ]  # fmt: skip
    for key, group in _group(direct, lambda e: f"{e.action}\t{e.host or ''}\t{_name(e)}").items():
        action, host, user = key.split("\t")
        technique, severity = _DISABLED_ACTIONS[action]
        targets = _some(filter(None, (e.attributes.get("target") for _, e in group)))
        found = _detect(
            rule, group,
            f"The log records '{action}'" + (f" on {host}" if host else "") + (f" by {user}" if user else "")
            + (f" ({targets})" if targets else "") + ". This reduces protection or evidence and needs review.",
            "high", "The product itself logged the change of state. Whether it was authorised is not recorded.",
            severity=severity, title=f"Security control: {action}",  # type: ignore[arg-type]
        )  # fmt: skip
        yield found.model_copy(update={"mitre": [technique]})
    for item in items:
        event = item[1]
        command = event.attributes.get("command")
        if not command or event.outcome == "failure" or _allowed(event, params["expected_admins"]):
            continue
        for pattern, control, technique in _DISABLING_COMMANDS:
            if pattern.search(command[:512]):
                found = _detect(
                    rule, [item],
                    f"{event.user or 'An unrecorded account'} ran a command that turns off or clears {control}"
                    + (f" on {event.host}" if event.host else "") + ". Confirm that this was planned.",
                    "medium", "The command was logged, but the log does not show whether it took effect.",
                    title=f"Command that disables {control}",
                )  # fmt: skip
                yield found.model_copy(update={"mitre": [technique]})
                break


@_rule(
    id="account.created",
    title="New account created",
    description="A local, domain or cloud account was created.",
    rationale="A new account can give lasting access. Creation is normal for joiners and services, so it should match a "
    "request.",
    severity="medium",
    mitre=["T1136"],
    parameters={"expected_creators": [], "linked_window_minutes": 60},
    false_positives=["New staff or service accounts", "Provisioning tools", "Software that adds its own account"],
    recommended_steps=[
        "Match the account to a joiner or service request.",
        "Check which groups or roles it was given.",
        "Disable it while you check if nobody recognises it.",
    ],
)
def _created(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    window = _minutes(params, "linked_window_minutes")
    grants = [i for i in items if i[1].action in ("member added to group", "role assigned") and i[1].outcome != "failure"]
    for item in items:
        event = item[1]
        if event.action != "user created" or event.outcome == "failure" or _allowed(event, params["expected_creators"]):
            continue
        target = (event.attributes.get("target") or "").lower()
        linked = [
            grant for grant in grants
            if target and target == (grant[1].attributes.get("target") or "").lower()
            and event.ts and grant[1].ts and timedelta(0) <= grant[1].ts - event.ts <= window
        ]  # fmt: skip
        yield _detect(
            rule, [item, *linked],
            f"Account {target or 'with an unrecorded name'} was created by {event.user or 'an unrecorded account'}"
            + (" and was given group or role membership soon afterwards" if linked else "")
            + ". Confirm that it matches a request.",
            "medium" if linked else "low",
            "The creation is logged directly, but not whether it was expected."
            + (" Membership granted within the hour makes it more important to check." if linked else ""),
            severity="high" if linked else None,
        )  # fmt: skip


PRIVILEGED = re.compile(
    r"(^|[\\, =])(domain admins|enterprise admins|schema admins|administrators|account operators|backup operators|"
    r"server operators|remote desktop users|dnsadmins|group policy creator owners|sudo|wheel|root|adm|docker|"
    r"global administrator|company administrator|privileged (role|authentication) administrator|"
    r"(security|exchange|exchange service|sharepoint|user|application|cloud application|intune|hybrid identity|"
    r"conditional access|authentication) administrator|organization management)\b",
    re.I,
)
_SUDOERS = re.compile(r"(^|[\s/])visudo\b|/etc/sudoers|\busermod\b.{0,80}\s-\w*G|\bgpasswd\s+-a\b|\bchmod\s+(u\+s|[4-7][0-7]{3})\b")


@_rule(
    id="privilege.granted",
    title="Privileges or group membership changed",
    description="An account was added to a group or role, or a command edited sudo rules or set elevated file permissions.",
    rationale="Added privileges widen what an account can do and are a common way to keep access.",
    severity="medium",
    mitre=["T1098"],
    parameters={"expected_admins": [], "privileged_only": False},
    false_positives=["A role change that was approved", "Privileged Identity Management activation"],
    recommended_steps=[
        "Confirm the grant with its approver.",
        "Remove the membership if it is not needed.",
        "Review what both the granting and the receiving account did around that time.",
    ],
)
def _privilege(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    for item in items:
        event = item[1]
        if event.outcome == "failure" or _allowed(event, params["expected_admins"]):
            continue
        actor = event.user or "An unrecorded account"
        if event.action in ("member added to group", "role assigned"):
            where = event.attributes.get("role") or event.attributes.get("group") or "an unrecorded group or role"
            strong = bool(PRIVILEGED.search(where))
            if params["privileged_only"] and not strong:
                continue
            yield _detect(
                rule, [item],
                f"{actor} added {event.attributes.get('target') or 'an unrecorded member'} to {where}. "
                "Confirm that this was approved.",
                "high" if strong else "medium",
                "The grant is logged directly"
                + (" and the group or role is a well-known privileged one." if strong
                   else ", but how much access the group or role gives is not known from the log."),
                severity="high" if strong else None,
            )  # fmt: skip
        elif (command := event.attributes.get("command")) and event.category == "process":
            if _SUDOERS.search(command[:512]):
                yield _detect(
                    rule, [item],
                    f"{actor} ran a command that can change privileges"
                    + (f" on {event.host}" if event.host else "") + ". Confirm that this was planned.",
                    "medium", "The command was logged, but the log does not show what it changed.",
                    title="Command that can change privileges",
                )  # fmt: skip


@_rule(
    id="mail.access_or_forwarding",
    title="Mailbox access or forwarding changed",
    description="Mailbox permission was granted, or a rule or setting now forwards mail.",
    rationale="Forwarding rules and delegate access can expose mail without any further sign-in.",
    severity="medium",
    mitre=["T1114.003", "T1098.002"],
    parameters={"internal_domains": [], "expected_admins": []},
    false_positives=["Delegation for an assistant or shared mailbox", "Forwarding for a leaver or a ticket system"],
    recommended_steps=[
        "Ask the mailbox owner whether they made or requested the change.",
        "Remove forwarding that has no owner, and check which messages were already sent.",
        "Consider blocking automatic forwarding to external domains.",
    ],
)
def _mail(rule: Rule, params: dict[str, Any], items: list[Item]) -> Iterable[Detection]:
    internal = {str(domain).lower().lstrip("@") for domain in params["internal_domains"]}
    for item in items:
        event = item[1]
        if event.outcome == "failure" or _allowed(event, params["expected_admins"]):
            continue
        forward = event.attributes.get("forward_to")
        if event.category == "mail" and forward:
            domains = {match.lower() for match in re.findall(r"@([\w.-]{1,253})", forward)}
            known = internal or ({_name(event).rsplit("@", 1)[-1]} if "@" in _name(event) else set())
            external = sorted(domain for domain in domains if domain not in known) if known else []
            yield _detect(
                rule, [item],
                f"{event.user or 'An unrecorded account'} set mail to be sent on to {forward}. This is consistent with "
                "delegation or with quietly copying mail elsewhere, and needs review.",
                "high" if external else "medium",
                (f"The log names the destination, which is outside the user's own domain ({_some(external)})."
                 if external else "The log names a destination, but it is internal or its domain could not be compared."),
                severity="high" if external else None, title="Mail forwarding configured",
            ).model_copy(update={"mitre": ["T1114.003"]})  # fmt: skip
        elif event.action == "mailbox permission granted":
            yield _detect(
                rule, [item],
                f"{event.user or 'An unrecorded account'} granted "
                f"{event.attributes.get('grantee') or 'an unrecorded account'} access to mailbox "
                f"{event.attributes.get('target') or 'with an unrecorded name'}. Confirm that this was approved.",
                "medium", "The grant is logged directly, but not whether it was approved.",
                title="Mailbox permission granted",
            ).model_copy(update={"mitre": ["T1098.002"]})  # fmt: skip


# ---------------------------------------------------------------- running

_ORDER = {"high": 0, "medium": 1, "low": 2, "informational": 3}


def run_detections(
    events: Sequence[Event],
    *,
    enabled: Iterable[str] | None = None,
    parameters: dict[str, dict[str, Any]] | None = None,
    max_per_rule: int = 200,
) -> list[Detection]:
    """Run the rules and return detections, most severe first.

    ``parameters`` maps a rule id to overrides of that rule's defaults. Unknown rule ids and
    parameter names raise ValueError so that a typo cannot silently disable a check.
    """
    chosen = list(RULES) if enabled is None else list(dict.fromkeys(enabled))
    overrides = parameters or {}
    for rule_id in [*chosen, *overrides]:
        if rule_id not in RULES:
            raise ValueError(f"Unknown rule: {rule_id}")
    for rule_id, values in overrides.items():
        for name, value in values.items():
            if name not in RULES[rule_id].parameters:
                raise ValueError(f"Unknown parameter for {rule_id}: {name}")
            default = RULES[rule_id].parameters[name]
            number = isinstance(default, int | float) and not isinstance(default, bool)
            wrong = (
                (number and (isinstance(value, bool) or not isinstance(value, int | float)))
                or (number and name != "utc_offset_minutes" and value < 0)
                or (isinstance(default, bool) and not isinstance(value, bool))
                or (isinstance(default, list) and not isinstance(value, list | tuple | set))
            )
            if wrong:
                raise ValueError(f"Invalid value for {rule_id}: {name}")
    items: list[Item] = sorted(
        enumerate(events), key=lambda item: (item[1].ts is None, item[1].ts.timestamp() if item[1].ts else 0, item[0])
    )
    found: list[Detection] = []
    for rule_id in chosen:
        rule = RULES[rule_id]
        for number, detection in enumerate(_CHECKS[rule_id](rule, {**rule.parameters, **overrides.get(rule_id, {})}, items)):
            if number >= max_per_rule:
                break
            found.append(detection)
    return sorted(found, key=lambda d: (_ORDER[d.severity], _ORDER[d.confidence], -d.evidence_total, d.rule_id, d.id))
