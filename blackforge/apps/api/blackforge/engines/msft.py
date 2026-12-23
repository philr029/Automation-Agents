"""Dashboards from Microsoft 365 and Entra reports that the user exported and imported.

Nothing here contacts Microsoft. ``GRAPH_PERMISSIONS`` documents what a future read-only
connection would need; it was checked against Microsoft Learn in December 2026.

A figure whose report is missing is None, never zero, so a gap cannot be read as a good result.
"""

from __future__ import annotations

import os
import random
import re
from collections import Counter
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta
from typing import Any, BinaryIO, Literal

from pydantic import BaseModel, Field

from . import sandbox
from ._common import (
    Lookup,
    ParseFailure,
    clean,
    csv_dicts,
    days_between,
    decode,
    flatten,
    json_records,
    load_json,
    norm_key,
    parse_time,
    read_bounded,
    truthy,
    utcnow,
)

ReportKind = Literal[
    "users", "guests", "mfa_registration", "role_assignments", "licences", "devices", "secure_score",
    "conditional_access",
]  # fmt: skip
KINDS: tuple[str, ...] = ReportKind.__args__
MAX_BYTES = 32 * 1024 * 1024
MAX_ROWS = 100_000
MAX_AFFECTED = 100

Severity = Literal["informational", "low", "medium", "high"]


class ReportData(BaseModel):
    kind: ReportKind
    rows: list[dict[str, Any]]
    """Normalised rows. A field that the export did not contain is None."""
    total: int
    skipped: int = 0
    warnings: list[str] = Field(default_factory=list)


class TenantFinding(BaseModel):
    id: str
    title: str
    severity: Severity
    description: str
    affected: list[str]
    affected_total: int
    recommendation: str
    source_reports: list[ReportKind]


class TenantDashboard(BaseModel):
    synthetic: bool
    label: str
    generated_at: datetime
    summary: dict[str, dict[str, Any]]
    findings: list[TenantFinding]
    missing_reports: list[ReportKind]
    warnings: list[str]


class SyntheticTenant(BaseModel):
    synthetic: Literal[True] = True
    label: str
    generated_at: datetime
    reports: dict[ReportKind, ReportData]

    def dashboard(self) -> TenantDashboard:
        return build_dashboard(self.reports, now=self.generated_at, synthetic=True, label=self.label)


# ---------------------------------------------------------------- normalising


def _names(value: Any) -> list[str]:
    """Read a list, or the separators portals use for one."""
    if isinstance(value, list):
        parts: Iterable[Any] = [
            (item.get("skuPartNumber") or item.get("displayName") or item.get("skuId")) if isinstance(item, dict) else item
            for item in value[:200]
        ]
    elif isinstance(value, str):
        parts = re.split(r"[;,+|]", value[:8000])
    else:
        return []
    return [text for text in (clean(str(part).strip('[]" ')) for part in parts if part is not None) if text]


def _number(value: Any) -> float | None:
    try:
        number = float(str(value).strip().rstrip("%").replace(",", ""))
    except (TypeError, ValueError):
        return None
    return number if number == number and abs(number) < 1e12 else None


def _whole(value: Any) -> int | None:
    number = _number(value)
    return int(number) if number is not None else None


def _iso(value: Any, notes: set[str]) -> str | None:
    when = parse_time(value, notes)
    return when.isoformat() if when else None


def _user(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    name = f.get("userPrincipalName", "User principal name", "UPN", "Username", "Email")
    if not name:
        return None
    enabled = truthy(f.raw("accountEnabled", "Account enabled", "Enabled"))
    if enabled is None and (blocked := truthy(f.raw("Block credential", "Block sign in", "BlockCredential"))) is not None:
        enabled = not blocked
    kind = (f.get("userType", "User type") or "").lower()
    return {
        "user": name.lower(), "display_name": f.get("displayName", "Display name", "Name"), "enabled": enabled,
        "guest": True if kind == "guest" or "#ext#" in name.lower() else False if kind else None,
        "created": _iso(f.raw("createdDateTime", "When created", "Created date time", "Created"), notes),
        "last_sign_in": _iso(f.raw(
            "signInActivity.lastSuccessfulSignInDateTime", "lastSuccessfulSignInDateTime",
            "signInActivity.lastSignInDateTime", "lastSignInDateTime", "Last sign-in", "Last interactive sign-in",
        ), notes),
        "licences": _names(f.raw("assignedLicenses", "Licenses", "Licences", "Assigned licenses")),
        "department": f.get("department"),
    }  # fmt: skip


def _guest(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    row = _user(f, notes)
    if row:
        row["guest"] = True
        row["invitation"] = f.get("externalUserState", "Invitation state", "User state")
    return row


def _mfa(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    name = f.get("userPrincipalName", "User principal name", "User", "Username")
    if not name:
        return None
    return {
        "user": name.lower(), "display_name": f.get("userDisplayName", "displayName", "Name"),
        "admin": truthy(f.raw("isAdmin", "Admin")),
        "registered": truthy(f.raw("isMfaRegistered", "MFA registered", "Multifactor authentication registered",
                                   "Registered")),
        "capable": truthy(f.raw("isMfaCapable", "MFA capable", "Multifactor authentication capable", "Capable")),
        "passwordless": truthy(f.raw("isPasswordlessCapable", "Passwordless capable")),
        "methods": _names(f.raw("methodsRegistered", "Methods registered")),
        "guest": (f.get("userType") or "").lower() == "guest" if f.has("userType") else None,
    }  # fmt: skip


def _role(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    role = f.get("roleDefinition.displayName", "Role name", "roleName", "Role", "roleDisplayName", "roleDefinitionId")
    who = f.get("principal.userPrincipalName", "userPrincipalName", "User principal name", "Principal name",
                "principal.displayName", "Member", "User", "principalId")  # fmt: skip
    if not role or not who:
        return None
    return {
        "user": who.lower(), "role": role, "scope": f.get("directoryScopeId", "Scope", "Resource scope") or "/",
        "assignment": (f.get("assignmentType", "Assignment state", "State", "memberType") or "").lower() or None,
        "principal_type": f.get("principal.@odata.type", "Principal type", "Type"),
    }  # fmt: skip


def _licence(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    name = f.get("skuPartNumber", "Product name", "Product Title", "License", "Licence", "Product")
    if not name:
        return None
    total = _whole(f.raw("prepaidUnits.enabled", "Total licenses", "Total Licences", "Total", "Purchased", "Active Units"))
    used = _whole(f.raw("consumedUnits", "Assigned licenses", "Assigned", "Consumed Units", "Used"))
    return {"name": name, "total": total, "assigned": used,
            "status": f.get("capabilityStatus", "Status")}  # fmt: skip


def _device(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    name = f.get("deviceName", "Device name", "displayName", "Name")
    if not name:
        return None
    state = norm_key(f.get("complianceState", "Compliance", "Compliance state", "isCompliant") or "")
    states = {"compliant": "compliant", "true": "compliant", "yes": "compliant", "noncompliant": "noncompliant",
              "notcompliant": "noncompliant", "false": "noncompliant", "no": "noncompliant", "ingraceperiod": "grace",
              "conflict": "error", "error": "error"}  # fmt: skip
    return {
        "device": name, "user": (f.get("userPrincipalName", "Primary user UPN", "User principal name") or "").lower() or None,
        "compliance": states.get(state, "unknown"), "os": f.get("operatingSystem", "OS", "Operating system"),
        "os_version": f.get("osVersion", "OS version"), "encrypted": truthy(f.raw("isEncrypted", "Encrypted")),
        "ownership": f.get("managedDeviceOwnerType", "Ownership"),
        "last_sync": _iso(f.raw("lastSyncDateTime", "Last check-in", "Last sync date time"), notes),
    }  # fmt: skip


def _score(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    current = _number(f.raw("currentScore", "Current score", "Score"))
    maximum = _number(f.raw("maxScore", "Max score", "Maximum score"))
    percent = _number(f.raw("Percentage", "Score percentage"))
    if current is None and percent is None:
        return None
    if percent is None and maximum:
        percent = 100 * (current or 0) / maximum
    return {"date": _iso(f.raw("createdDateTime", "Date"), notes), "current": current, "maximum": maximum,
            "percent": round(percent, 1) if percent is not None else None}  # fmt: skip


def _policy(f: Lookup, notes: set[str]) -> dict[str, Any] | None:
    name = f.get("displayName", "Policy name", "Name")
    state = norm_key(f.get("state", "Policy state", "Status") or "")
    if not name or not state:
        return None
    states = {"enabled": "enabled", "on": "enabled", "disabled": "disabled", "off": "disabled",
              "enabledforreportingbutnotenforced": "report_only", "reportonly": "report_only"}  # fmt: skip
    controls = [norm_key(value) for value in _names(f.raw("grantControls.builtInControls", "Grant controls"))]
    strength = f.get("grantControls.authenticationStrength.displayName", "grantControls.authenticationStrength.id")
    clients = [norm_key(value) for value in _names(f.raw("conditions.clientAppTypes", "Client apps"))]
    users = _names(f.raw("conditions.users.includeUsers", "Included users"))
    apps = _names(f.raw("conditions.applications.includeApplications", "Included applications"))
    excluded = sum(
        len(_names(f.raw(f"conditions.users.{key}"))) for key in ("excludeUsers", "excludeGroups", "excludeRoles")
    )
    # An OR between controls means that MFA is only one of the ways through.
    either = norm_key(f.get("grantControls.operator") or "") == "or" and len(controls) > 1
    return {
        "name": name, "state": states.get(state, "unknown"), "blocks": "block" in controls,
        "requires_mfa": bool(strength) or (any(c in {"mfa", "requiremultifactorauthentication"} for c in controls) and not either),
        "all_users": any(norm_key(value) in {"all", "allusers"} for value in users),
        "all_apps": any(norm_key(value) in {"all", "allcloudapps", "allresources"} for value in apps),
        "legacy_clients": "other" in clients or "otherclients" in clients, "exclusions": excluded,
        "modified": _iso(f.raw("modifiedDateTime", "Modified"), notes),
    }  # fmt: skip


_READERS = {
    "users": _user, "guests": _guest, "mfa_registration": _mfa, "role_assignments": _role, "licences": _licence,
    "devices": _device, "secure_score": _score, "conditional_access": _policy,
}  # fmt: skip


def detect_report_kind(record: Mapping[str, Any]) -> ReportKind | None:
    """Recognise a report from one record's field names."""
    keys = {norm_key(key) for key in record}
    if keys & {"ismfaregistered", "mfaregistered", "ismfacapable", "mfacapable", "methodsregistered",
               "multifactorauthenticationcapable"}:  # fmt: skip
        return "mfa_registration"
    if keys & {"currentscore", "scorepercentage"}:
        return "secure_score"
    if keys & {"roledefinition", "roledefinitionid", "rolename", "roledisplayname"}:
        return "role_assignments"
    if keys & {"skupartnumber", "consumedunits", "consumedlicenses", "totallicenses", "assignedlicences"}:
        return "licences"
    if keys & {"grantcontrols", "policystate"} or {"state", "conditions"} <= keys:
        return "conditional_access"
    if keys & {"compliancestate", "compliance", "devicename", "iscompliant"}:
        return "devices"
    if keys & {"externaluserstate", "invitationstate"} and "accountenabled" not in keys:
        return "guests"
    if keys & {"userprincipalname", "upn"}:
        return "users"
    return None


def normalise_report(source: bytes | BinaryIO, kind: ReportKind | None = None, *, max_rows: int = MAX_ROWS) -> ReportData:
    """Read a CSV or JSON export in this process. Use ``normalise_report_isolated`` for uploads."""
    if kind is not None and kind not in KINDS:
        raise ParseFailure("That report type is not supported.")
    data = read_bounded(source, MAX_BYTES)
    text, warning = decode(data)
    text = text.replace("\x00", "")
    problems = [warning] if warning else []
    notes: set[str] = set()
    if text.lstrip()[:1] in ("{", "["):
        records: Iterable[Any] = json_records(load_json(text))
    else:
        records = (row for _, row in csv_dicts(text, problems))
    rows: list[dict[str, Any]] = []
    total = skipped = 0
    for record in records:
        if total >= max_rows:
            problems.append(f"Only the first {max_rows:,} rows were read.")
            break
        total += 1
        if not isinstance(record, dict):
            skipped += 1
            continue
        if kind is None:
            kind = detect_report_kind(record)
            if kind is None:
                raise ParseFailure("The report type was not recognised. Check that it is one of the listed reports and that its column names are unchanged.")
        row = _READERS[kind](Lookup(flatten(record)), notes)
        if row is None:
            skipped += 1
        else:
            rows.append(row)
    if not rows or kind is None:
        raise ParseFailure("No usable rows were found in this report.")
    if skipped:
        problems.append(f"{skipped:,} of {total:,} rows had none of the expected fields and were skipped.")
    return ReportData(kind=kind, rows=rows, total=total, skipped=skipped, warnings=[*problems, *sorted(notes)])


def sandbox_entry(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    return normalise_report(handle, args.get("kind")).model_dump(mode="json")


def normalise_report_isolated(
    path: str | os.PathLike[str], kind: ReportKind | None = None, **limits: Any
) -> tuple[ReportData, dict[str, bool]]:
    """Read an untrusted export in the sandbox. Returns (report, isolation report)."""
    reply = sandbox.run_isolated("msft.normalise", path, {"kind": kind}, **limits)
    return ReportData.model_validate(reply["result"]), reply["isolation"]


# ---------------------------------------------------------------- dashboard

GLOBAL_ADMIN = {"global administrator", "company administrator", "62e90394-69f5-4237-9190-012177145e10"}
_PRIVILEGED = re.compile(
    r"^(global|company|privileged role|privileged authentication|security|exchange|sharepoint|user|application|"
    r"cloud application|conditional access|authentication|hybrid identity|intune|helpdesk|billing) administrator$",
    re.I,
)


def _age(row: dict[str, Any], key: str, now: datetime) -> int | None:
    when = parse_time(row.get(key))
    return days_between(now, when) if when else None


def _share(part: int, whole: int) -> float | None:
    return round(100 * part / whole, 1) if whole else None


def _known(rows: list[dict[str, Any]], key: str) -> list[dict[str, Any]]:
    return [row for row in rows if row.get(key) is not None]


def build_dashboard(
    reports: Mapping[str, ReportData], *, now: datetime | None = None, synthetic: bool = False,
    label: str = "Imported Microsoft reports", stale_days: int = 90, stale_device_days: int = 30,
) -> TenantDashboard:  # fmt: skip
    """Summarise whichever reports are present and list what deserves attention."""
    now = now or utcnow()
    rows = {kind: reports[kind].rows if kind in reports else None for kind in KINDS}
    summary: dict[str, dict[str, Any]] = {}
    findings: list[TenantFinding] = []

    def add(name: str, title: str, severity: Severity, description: str, affected: Iterable[str], advice: str,
            *sources: ReportKind) -> None:  # fmt: skip
        names = list(dict.fromkeys(affected))
        findings.append(TenantFinding(
            id=name, title=title, severity=severity, description=description, affected=names[:MAX_AFFECTED],
            affected_total=len(names), recommendation=advice, source_reports=list(sources),
        ))  # fmt: skip

    people = {row["user"]: row for row in rows["users"] or []}
    guests = rows["guests"]
    if guests is None and rows["users"] is not None and _known(rows["users"], "guest"):
        guests = [row for row in rows["users"] if row["guest"]]
    guest_names = {row["user"] for row in guests or []}
    guest_source: ReportKind = "guests" if rows["guests"] is not None else "users"

    if (users := rows["users"]) is not None:
        states, seen = _known(users, "enabled"), _known(users, "last_sign_in")
        enabled = [row for row in users if row["enabled"]]
        stale = [r["user"] for r in seen if r["enabled"] and not r["guest"] and (_age(r, "last_sign_in", now) or 0) > stale_days]
        summary["users"] = {
            "total": len(users), "enabled": len(enabled) if states else None,
            "disabled": sum(row["enabled"] is False for row in users) if states else None,
            "stale": len(stale) if seen else None, "stale_after_days": stale_days,
            "sign_in_data_for": len(seen),
        }  # fmt: skip
        if stale:
            add("users.stale", "Enabled accounts that have not signed in recently", "medium",
                f"{len(stale)} enabled member accounts last signed in more than {stale_days} days ago.", stale,
                "Confirm with managers, then disable accounts that are no longer needed.", "users")  # fmt: skip
        paid = [row["user"] for row in users if row["enabled"] is False and row["licences"]]
        if paid:
            add("licences.disabled_users", "Disabled accounts still hold licences", "low",
                f"{len(paid)} disabled accounts have licences assigned.", paid,
                "Reclaim the licences once any mailbox or file retention is settled.", "users")  # fmt: skip

    if guests is not None:
        dated = _known(guests, "last_sign_in")
        old = [r["user"] for r in dated if r["enabled"] is not False and (_age(r, "last_sign_in", now) or 0) > stale_days]
        pending = [row["user"] for row in guests if norm_key(row.get("invitation") or "") == "pendingacceptance"]
        summary["guests"] = {"total": len(guests), "stale": len(old) if dated else None,
                             "pending_invitations": len(pending) if rows["guests"] is not None else None}  # fmt: skip
        if old:
            add("guests.stale", "Guest accounts that have not signed in recently", "medium",
                f"{len(old)} guests last signed in more than {stale_days} days ago.", old,
                "Remove guests who no longer work with you, and consider access reviews.", guest_source)  # fmt: skip

    if (roles := rows["role_assignments"]) is not None:
        by_user: dict[str, set[str]] = {}
        for row in roles:
            by_user.setdefault(row["user"], set()).add(row["role"])
        leaders = sorted(user for user, held in by_user.items() if {r.lower() for r in held} & GLOBAL_ADMIN)
        privileged = sorted(user for user, held in by_user.items() if any(
            _PRIVILEGED.match(role) or role.lower() in GLOBAL_ADMIN for role in held
        ))  # fmt: skip
        counts = Counter(row["role"] for row in roles)
        summary["roles"] = {"assignments": len(roles), "global_administrators": len(leaders),
                            "privileged_users": len(privileged), "by_role": dict(counts.most_common(20))}  # fmt: skip
        if len(leaders) >= 5:
            add("roles.many_global_admins", "Five or more Global Administrators", "medium",
                f"{len(leaders)} accounts hold Global Administrator. Microsoft recommends fewer than five.", leaders,
                "Move day-to-day work to narrower roles, and use just-in-time activation where licensed.",
                "role_assignments")  # fmt: skip
        elif len(leaders) == 1:
            add("roles.single_global_admin", "Only one Global Administrator", "low",
                "If this account is lost, nobody can recover the tenant.", leaders,
                "Keep at least one monitored emergency access account.", "role_assignments")  # fmt: skip
        outside = [user for user in privileged if user in guest_names or "#ext#" in user]
        if outside:
            add("roles.guest_admins", "Guests hold privileged roles", "high",
                f"{len(outside)} guest accounts hold an administrator role.", outside,
                "Remove the role, or document why an external account needs it.", "role_assignments")  # fmt: skip
        asleep = [user for user in privileged if people.get(user, {}).get("enabled") is False]
        if asleep:
            add("roles.disabled_admins", "Disabled accounts still hold privileged roles", "medium",
                f"{len(asleep)} disabled accounts would regain an administrator role if re-enabled.", asleep,
                "Remove the role assignments.", "role_assignments", "users")  # fmt: skip
    else:
        privileged = []

    if (mfa := rows["mfa_registration"]) is not None:
        known = [r for r in _known(mfa, "registered") if people.get(r["user"], {}).get("enabled") is not False]
        without = [row["user"] for row in known if not row["registered"]]
        admins = [r["user"] for r in known if not r["registered"] and (r["admin"] or r["user"] in set(privileged))]
        methods = Counter(method for row in mfa for method in row["methods"])
        summary["mfa"] = {
            "users_measured": len(known), "registered": len(known) - len(without),
            "registered_percent": _share(len(known) - len(without), len(known)),
            "passwordless_capable": sum(bool(r["passwordless"]) for r in mfa) if _known(mfa, "passwordless") else None,
            "administrators_without_mfa": len(admins), "methods": dict(methods.most_common(12)),
        }  # fmt: skip
        if admins:
            add("mfa.admins_unregistered", "Administrators without multi-factor authentication registered", "high",
                f"{len(admins)} administrator accounts have not registered a second factor.", admins,
                "Register strong methods for these accounts first and require them by policy.",
                "mfa_registration", "role_assignments")  # fmt: skip
        others = [user for user in without if user not in set(admins)]
        if others:
            add("mfa.users_unregistered", "Users without multi-factor authentication registered", "medium",
                f"{len(others)} other accounts have not registered. Registration alone does not show that it is enforced.",
                others, "Run a registration campaign and check that Conditional Access enforces it.",
                "mfa_registration")  # fmt: skip

    if (licences := rows["licences"]) is not None:
        counted = [r for r in licences if r["total"] is not None and r["assigned"] is not None and r["total"] < 10_000]
        spare = [r for r in counted if r["total"] >= 5 and r["total"] - r["assigned"] > 0.1 * r["total"]]
        short = [r for r in counted if r["assigned"] > r["total"]]
        summary["licences"] = {
            "products": [{**row, "available": row["total"] - row["assigned"]} for row in counted][:100],
            "purchased": sum(row["total"] for row in counted) if counted else None,
            "assigned": sum(row["assigned"] for row in counted) if counted else None,
        }  # fmt: skip
        if spare:
            add("licences.unused", "Unused licences", "informational",
                f"{sum(r['total'] - r['assigned'] for r in spare)} licences are unassigned across {len(spare)} products.",
                (f"{r['name']}: {r['total'] - r['assigned']} of {r['total']} unused" for r in spare),
                "Reduce the quantity at renewal if they are not reserved.", "licences")  # fmt: skip
        if short:
            add("licences.over_assigned", "More licences assigned than purchased", "low",
                f"{len(short)} products are over-assigned, often after a subscription lapses.",
                (f"{r['name']}: {r['assigned']} assigned, {r['total']} purchased" for r in short),
                "Check the subscription state before users lose service.", "licences")  # fmt: skip

    if (devices := rows["devices"]) is not None:
        bad = [row["device"] for row in devices if row["compliance"] in ("noncompliant", "error")]
        dated = _known(devices, "last_sync")
        quiet = [row["device"] for row in dated if (_age(row, "last_sync", now) or 0) > stale_device_days]
        plain = [row["device"] for row in devices if row["encrypted"] is False]
        judged = sum(row["compliance"] != "unknown" for row in devices)
        good = sum(row["compliance"] == "compliant" for row in devices)
        summary["devices"] = {
            "total": len(devices), "by_compliance": dict(Counter(row["compliance"] for row in devices)),
            "compliant_percent": _share(good, judged), "stale": len(quiet) if dated else None,
            "stale_after_days": stale_device_days,
            "unencrypted": len(plain) if _known(devices, "encrypted") else None,
            "by_os": dict(Counter(row["os"] or "Unknown" for row in devices).most_common(10)),
        }  # fmt: skip
        if bad:
            add("devices.noncompliant", "Devices that do not meet compliance policy", "medium",
                f"{len(bad)} devices are reported as not compliant or in error.", bad,
                "Fix the failing settings, and require compliant devices for sensitive apps.", "devices")  # fmt: skip
        if plain:
            add("devices.unencrypted", "Devices reported as not encrypted", "medium",
                f"{len(plain)} devices are reported as not encrypted.", plain,
                "Turn on BitLocker or FileVault and store recovery keys.", "devices")  # fmt: skip
        if quiet:
            add("devices.stale", "Devices that have stopped checking in", "low",
                f"{len(quiet)} devices last synchronised more than {stale_device_days} days ago, so their state may be out "
                "of date.", quiet, "Recover or retire devices that are no longer used.", "devices")  # fmt: skip

    if (scores := rows["secure_score"]) is not None:
        ordered = sorted(scores, key=lambda row: row["date"] or "")
        latest = ordered[-1]
        history = [{"date": row["date"], "percent": row["percent"]} for row in ordered if row["date"]][-90:]
        summary["secure_score"] = {**latest, "history": history}
        if latest["percent"] is not None and latest["percent"] < 50:
            add("score.low", "Secure Score is below half of the available points", "low",
                f"The latest score is {latest['percent']}%. The score measures Microsoft's recommended settings, not actual "
                "risk.", [], "Review the highest-value improvement actions that suit your organisation.",
                "secure_score")  # fmt: skip

    if (policies := rows["conditional_access"]) is not None:
        on = [row for row in policies if row["state"] == "enabled"]
        trial = [row["name"] for row in policies if row["state"] == "report_only"]
        off = [row["name"] for row in policies if row["state"] == "disabled"]
        everyone = any(row["requires_mfa"] and row["all_users"] and row["all_apps"] for row in on)
        legacy = any(row["blocks"] and row["legacy_clients"] and row["all_users"] for row in on)
        summary["conditional_access"] = {"total": len(policies), "enabled": len(on), "report_only": len(trial),
                                         "disabled": len(off), "mfa_for_all_users": everyone,
                                         "legacy_authentication_blocked": legacy}  # fmt: skip
        if not everyone:
            add("ca.no_mfa_for_all", "No enabled policy requires MFA for all users and all apps", "high",
                "No single enabled policy covers everyone. Several narrower policies or security defaults could still do "
                "so, which this report does not show.", [],
                "Check the combined effect with the What If tool, then close the gap.", "conditional_access")  # fmt: skip
        if not legacy:
            add("ca.legacy_not_blocked", "No enabled policy blocks legacy authentication for all users", "medium",
                "Legacy protocols cannot complete multi-factor authentication.", [],
                "Review legacy sign-ins, then block other clients for all users.", "conditional_access")  # fmt: skip
        if trial:
            add("ca.report_only", "Policies in report-only mode", "low",
                f"{len(trial)} policies are evaluated but not enforced.", trial,
                "Review their results and turn them on, or remove them.", "conditional_access")  # fmt: skip
        if off:
            add("ca.disabled", "Disabled Conditional Access policies", "low", f"{len(off)} policies are turned off.", off,
                "Confirm that each one is meant to be off.", "conditional_access")  # fmt: skip
        gaps = [f"{row['name']}: {row['exclusions']} exclusions" for row in on if row["exclusions"] > 0]
        if gaps:
            add("ca.exclusions", "Enabled policies with exclusions", "informational",
                f"{len(gaps)} enabled policies exclude some users, groups or roles.", gaps,
                "Review exclusions regularly. Emergency access accounts are a normal reason for one.",
                "conditional_access")  # fmt: skip

    order = {"high": 0, "medium": 1, "low": 2, "informational": 3}
    findings.sort(key=lambda finding: (order[finding.severity], finding.id))
    missing = [kind for kind in KINDS if rows[kind] is None and not (kind == "guests" and guests is not None)]
    return TenantDashboard(
        synthetic=synthetic, label=label, generated_at=now, summary=summary, findings=findings,
        missing_reports=missing,  # type: ignore[arg-type]
        warnings=[f"{kind}: {note}" for kind in KINDS if kind in reports for note in reports[kind].warnings],
    )  # fmt: skip


# ---------------------------------------------------------------- demonstration data

SYNTHETIC_LABEL = "Synthetic demonstration tenant. No real organisation or person is represented."
_REFERENCE = datetime(2026, 1, 15, 9, 0, tzinfo=UTC)


def synthetic_tenant(seed: int = 1, *, users: int = 60, reference_time: datetime = _REFERENCE) -> SyntheticTenant:
    """A made-up tenant for demo mode. The same arguments always give the same data."""
    rng = random.Random(f"blackforge-tenant-{seed}")  # noqa: S311 - reproducible demo data
    domain = "contoso.example"

    def ago(low: int, high: int) -> str:
        return (reference_time - timedelta(days=rng.randint(low, high), minutes=rng.randint(0, 1439))).isoformat()

    names = [f"demo.user{number:03}@{domain}" for number in range(1, max(20, min(users, 5000)) + 1)]
    guests = [f"partner{number:02}_fabrikam.example#ext#@{domain}" for number in range(1, 9)]
    people: list[dict[str, Any]] = []
    for position, name in enumerate([*names, *guests]):
        guest = name in guests
        # The first accounts are administrators and stay enabled and active.
        enabled = position < 8 or rng.random() > 0.07
        stale = position >= 8 and rng.random() < (0.3 if guest else 0.08)
        people.append({
            "userPrincipalName": name, "displayName": f"Demo {'Partner' if guest else 'User'} {position + 1:03}",
            "accountEnabled": enabled, "userType": "Guest" if guest else "Member", "createdDateTime": ago(200, 1500),
            "signInActivity": {"lastSignInDateTime": ago(95, 400) if stale else ago(0, 20)},
            "assignedLicenses": [] if guest else [{"skuPartNumber": rng.choice(["SPE_E3", "SPE_E3", "SPE_E5"])}],
        })  # fmt: skip
    active = [row["userPrincipalName"] for row in people if row["accountEnabled"]]
    admins = names[:8]
    roles = [("Global Administrator", name) for name in admins[:5]]
    roles += [("Exchange Administrator", admins[5]), ("User Administrator", admins[6]),
              ("Security Administrator", admins[7]), ("Global Reader", admins[7]),
              ("SharePoint Administrator", guests[0])]  # fmt: skip
    mfa = []
    for name in active:
        done = name != admins[3] and (name in admins or rng.random() < 0.85)
        options = ["microsoftAuthenticatorPush", "softwareOneTimePasscode", "mobilePhone", "fido2SecurityKey"]
        mfa.append({
            "userPrincipalName": name, "isAdmin": name in admins, "isMfaRegistered": done, "isMfaCapable": done,
            "isPasswordlessCapable": done and rng.random() < 0.2,
            "methodsRegistered": sorted(rng.sample(options, rng.randint(1, 2))) if done else [],
            "userType": "guest" if name in guests else "member",
        })  # fmt: skip
    used = Counter(item["skuPartNumber"] for row in people for item in row["assignedLicenses"])
    licences = [
        {"skuPartNumber": sku, "consumedUnits": count, "prepaidUnits": {"enabled": count + rng.randint(3, 20)},
         "capabilityStatus": "Enabled"} for sku, count in sorted(used.items())
    ]  # fmt: skip
    devices = [
        {
            "deviceName": f"DEMO-LT-{number:03}", "userPrincipalName": name, "operatingSystem": system,
            "osVersion": version, "complianceState": rng.choices(["compliant", "noncompliant", "inGracePeriod"], [88, 8, 4])[0],
            "isEncrypted": rng.random() > 0.05, "managedDeviceOwnerType": "company",
            "lastSyncDateTime": ago(35, 120) if rng.random() < 0.08 else ago(0, 6),
        }
        for number, name in enumerate(names, 1)
        for system, version in [rng.choice([("Windows", "10.0.26100"), ("Windows", "10.0.26100"), ("macOS", "26.1"), ("iOS", "26.1")])]
    ]  # fmt: skip
    points = 118.0
    scores = []
    for day in range(89, -1, -1):
        points = min(200.0, max(90.0, points + rng.choice([0, 0, 0, 0, 1.5, 3, -1])))
        scores.append({"createdDateTime": (reference_time - timedelta(days=day)).isoformat(), "currentScore": points,
                       "maxScore": 278.0})  # fmt: skip

    def policy(name: str, state: str, controls: list[str], clients: list[str], *, include: str = "All",
               exclude: list[str] | None = None) -> dict[str, Any]:  # fmt: skip
        return {
            "displayName": name, "state": state, "modifiedDateTime": ago(10, 300),
            "conditions": {"clientAppTypes": clients, "applications": {"includeApplications": ["All"]},
                           "users": {"includeUsers": [include], "excludeUsers": exclude or []}},
            "grantControls": {"operator": "OR", "builtInControls": controls},
        }  # fmt: skip

    conditional = [
        policy("Demo: require MFA for administrators", "enabled", ["mfa"], ["all"], include="None", exclude=["emergency"]),
        policy("Demo: require MFA for all users", "enabledForReportingButNotEnforced", ["mfa"], ["all"]),
        policy("Demo: block legacy authentication", "enabled", ["block"], ["exchangeActiveSync", "other"]),
        policy("Demo: require a compliant device", "disabled", ["compliantDevice"], ["all"]),
    ]
    raw: dict[ReportKind, list[dict[str, Any]]] = {
        "users": people,
        "guests": [{**r, "externalUserState": "PendingAcceptance" if n == 7 else "Accepted"}
                   for n, r in enumerate(people[-len(guests):])],
        "mfa_registration": mfa,
        "role_assignments": [{"roleDefinition": {"displayName": role}, "principal": {"userPrincipalName": name},
                              "directoryScopeId": "/"} for role, name in roles],
        "licences": licences, "devices": devices, "secure_score": scores, "conditional_access": conditional,
    }  # fmt: skip
    # Going through the same readers as real exports keeps the demo honest.
    reports = {}
    for kind, records in raw.items():
        rows = [row for row in (_READERS[kind](Lookup(flatten(record)), set()) for record in records) if row]
        reports[kind] = ReportData(kind=kind, rows=rows, total=len(records), skipped=len(records) - len(rows))
    return SyntheticTenant(label=SYNTHETIC_LABEL, generated_at=reference_time, reports=reports)


# ---------------------------------------------------------------- future connection

_DOCS = "https://learn.microsoft.com/graph/api/"
_PREMIUM = "Microsoft Entra ID P1 or P2."

GRAPH_PERMISSIONS: list[dict[str, Any]] = [
    {
        "dashboard": "users", "endpoint": "GET /v1.0/users", "permissions": ["User.Read.All"],
        "optional_permissions": {"AuditLog.Read.All": "Adds signInActivity, which the stale-account figures need."},
        "licensing": f"Listing users needs no premium licence. signInActivity needs {_PREMIUM}",
        "limits": "Pages hold at most 500 users when signInActivity is selected. lastSignInDateTime counts failed attempts "
        "too, so prefer lastSuccessfulSignInDateTime, which was not filled in for dates before December 2023.",
        "docs": _DOCS + "user-list?view=graph-rest-1.0",
    },
    {
        "dashboard": "guests", "endpoint": "GET /v1.0/users?$filter=userType eq 'Guest'", "permissions": ["User.Read.All"],
        "optional_permissions": {"AuditLog.Read.All": "Adds signInActivity."},
        "licensing": f"signInActivity needs {_PREMIUM}", "limits": "As for users.",
        "docs": _DOCS + "user-list?view=graph-rest-1.0",
    },
    {
        "dashboard": "mfa_registration", "endpoint": "GET /v1.0/reports/authenticationMethods/userRegistrationDetails",
        "permissions": ["AuditLog.Read.All"],
        "optional_permissions": {
            "Directory.Read.All": "Broad. Microsoft suggests it only if a licensed tenant still gets a premium-licence error."
        },
        "licensing": _PREMIUM,
        "limits": "Disabled users are not covered. Registration does not show that MFA is enforced.",
        "docs": _DOCS + "authenticationmethodsroot-list-userregistrationdetails?view=graph-rest-1.0",
    },
    {
        "dashboard": "role_assignments",
        "endpoint": "GET /v1.0/roleManagement/directory/roleAssignments?$expand=principal",
        "permissions": ["RoleManagement.Read.Directory"], "optional_permissions": {},
        "licensing": "None for active assignments. Privileged Identity Management needs Microsoft Entra ID P2 or Governance.",
        "limits": "Returns active assignments; PIM-eligible ones come from a separate endpoint. Role names need a second call "
        "to roleDefinitions.",
        "docs": _DOCS + "rbacapplication-list-roleassignments?view=graph-rest-1.0",
    },
    {
        "dashboard": "licences", "endpoint": "GET /v1.0/subscribedSkus", "permissions": ["LicenseAssignment.Read.All"],
        "optional_permissions": {}, "licensing": "None.",
        "limits": "Returns product codes such as SPE_E3 rather than display names, and no prices.",
        "docs": _DOCS + "subscribedsku-list?view=graph-rest-1.0",
    },
    {
        "dashboard": "devices", "endpoint": "GET /v1.0/deviceManagement/managedDevices",
        "permissions": ["DeviceManagementManagedDevices.Read.All"], "optional_permissions": {},
        "licensing": "An active Microsoft Intune licence for the tenant.",
        "limits": "Covers devices enrolled in Intune only, as of each device's last check-in.",
        "docs": _DOCS + "intune-devices-manageddevice-list?view=graph-rest-1.0",
    },
    {
        "dashboard": "secure_score", "endpoint": "GET /v1.0/security/secureScores?$top=90",
        "permissions": ["SecurityEvents.Read.All"], "optional_permissions": {},
        "licensing": "No specific licence is stated; the available controls depend on the products owned.",
        "limits": "One score per day, held for 90 days by default. Not available in the China cloud.",
        "docs": _DOCS + "security-list-securescores?view=graph-rest-1.0",
    },
    {
        "dashboard": "conditional_access", "endpoint": "GET /v1.0/identity/conditionalAccess/policies",
        "permissions": ["Policy.Read.All"], "optional_permissions": {},
        "licensing": f"Using Conditional Access needs {_PREMIUM}",
        "limits": "Policy.Read.All also reads other tenant policies. The list does not include security defaults.",
        "docs": _DOCS + "conditionalaccessroot-list-policies?view=graph-rest-1.0",
    },
    {
        "dashboard": "sign_in_logs", "endpoint": "GET /v1.0/auditLogs/signIns", "permissions": ["AuditLog.Read.All"],
        "optional_permissions": {"Policy.Read.All": "Adds the Conditional Access policies applied to each sign-in."},
        "licensing": _PREMIUM,
        "limits": "Kept for 30 days with P1 or P2 (7 days with Free). Up to 1,000 per page; filter by time range to avoid "
        "timeouts.",
        "docs": _DOCS + "signin-list?view=graph-rest-1.0",
    },
    {
        "dashboard": "directory_audits", "endpoint": "GET /v1.0/auditLogs/directoryAudits",
        "permissions": ["AuditLog.Read.All"], "optional_permissions": {}, "licensing": "None stated for reading.",
        "limits": "Kept for 7 days with Entra ID Free and 30 days with P1 or P2.",
        "docs": _DOCS + "directoryaudit-list?view=graph-rest-1.0",
    },
]  # fmt: skip
"""Least-privileged *application* permissions. All are read-only and all need administrator consent."""
