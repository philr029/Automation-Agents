import json
from datetime import UTC, datetime

import pytest

from blackforge.engines import (
    GRAPH_PERMISSIONS,
    ParseFailure,
    ParserError,
    build_dashboard,
    normalise_report,
    normalise_report_isolated,
    synthetic_tenant,
)
from blackforge.engines.msft import KINDS

NOW = datetime(2026, 1, 15, tzinfo=UTC)


def ids(dashboard):
    return {finding.id for finding in dashboard.findings}


def report(rows, kind=None):
    return normalise_report(json.dumps({"value": rows}).encode(), kind)


def test_synthetic_tenant_is_labelled_and_deterministic():
    tenant = synthetic_tenant(3)
    assert tenant == synthetic_tenant(3) != synthetic_tenant(4)
    dashboard = tenant.dashboard()
    assert dashboard.synthetic is True
    assert "Synthetic" in dashboard.label
    assert dashboard.missing_reports == []
    assert {"mfa.admins_unregistered", "roles.guest_admins", "ca.no_mfa_for_all"} <= ids(dashboard)
    names = [row["user"] for row in tenant.reports["users"].rows]
    assert all(name.endswith("contoso.example") for name in names)


def test_missing_reports_are_unknown_not_zero():
    dashboard = build_dashboard({"users": report([{"userPrincipalName": "a@example.com"}])}, now=NOW)
    assert dashboard.summary["users"]["total"] == 1
    assert dashboard.summary["users"]["enabled"] is None
    assert dashboard.summary["users"]["stale"] is None
    assert "mfa" not in dashboard.summary
    assert set(dashboard.missing_reports) == set(KINDS) - {"users"}
    assert dashboard.findings == []


def test_csv_exports(tmp_path):
    mfa = b"userPrincipalName,isAdmin,isMfaRegistered,methodsRegistered\nA@example.com,True,False,\nb@example.com,False,True,fido2;push\n"
    path = tmp_path / "mfa.csv"
    path.write_bytes(mfa)
    data, isolation = normalise_report_isolated(path)
    assert isolation["rlimits"]
    assert (data.kind, data.rows[0]["user"], data.rows[1]["methods"]) == ("mfa_registration", "a@example.com", ["fido2", "push"])
    dashboard = build_dashboard({"mfa_registration": data}, now=NOW)
    assert dashboard.summary["mfa"]["registered_percent"] == 50.0
    assert ids(dashboard) == {"mfa.admins_unregistered"}
    devices = normalise_report(b"Device name,Compliance,OS,Encrypted,Last check-in\nLT1,Noncompliant,Windows,Yes,1/14/2026 9:00:00 AM\n")
    assert (devices.kind, devices.rows[0]["compliance"], devices.rows[0]["encrypted"]) == ("devices", "noncompliant", True)
    assert any("month/day" in warning for warning in devices.warnings)


def test_conditional_access_logic():
    def policy(controls, operator="OR", state="enabled", clients=("all",)):
        return {"displayName": "p", "state": state,
                "conditions": {"users": {"includeUsers": ["All"]}, "applications": {"includeApplications": ["All"]},
                               "clientAppTypes": list(clients)},
                "grantControls": {"builtInControls": controls, "operator": operator}}  # fmt: skip

    def result(*policies):
        return ids(build_dashboard({"conditional_access": report(list(policies))}, now=NOW))

    block = policy(["block"], clients=("other",))
    assert result(policy(["mfa"]), block) == set()
    assert "ca.no_mfa_for_all" in result(policy(["mfa", "compliantDevice"]), block)  # MFA is only one option
    assert "ca.no_mfa_for_all" not in result(policy(["mfa", "compliantDevice"], "AND"), block)
    assert "ca.no_mfa_for_all" in result(policy(["mfa"], state="enabledForReportingButNotEnforced"), block)


def test_healthy_tenant_has_no_findings():
    people = [{"userPrincipalName": f"u{n}@example.com", "accountEnabled": True, "userType": "Member",
               "signInActivity": {"lastSignInDateTime": "2026-01-10T00:00:00Z"}} for n in range(5)]  # fmt: skip
    reports = {
        "users": report(people),
        "mfa_registration": report([{"userPrincipalName": p["userPrincipalName"], "isMfaRegistered": True} for p in people]),
        "role_assignments": report([{"roleDefinition": {"displayName": "Global Administrator"},
                                     "principal": {"userPrincipalName": f"u{n}@example.com"}} for n in range(2)]),
        "licences": report([{"skuPartNumber": "SPE_E3", "consumedUnits": 5, "prepaidUnits": {"enabled": 5}}]),
        "devices": report([{"deviceName": "a", "complianceState": "compliant", "isEncrypted": True,
                            "lastSyncDateTime": "2026-01-14T00:00:00Z"}]),
        "secure_score": report([{"currentScore": 80, "maxScore": 100, "createdDateTime": "2026-01-14T00:00:00Z"}]),
    }  # fmt: skip
    assert build_dashboard(reports, now=NOW).findings == []


@pytest.mark.parametrize("data", [b"", b"a,b\n1,2\n", b"[1,2]", b"[" * 100_000, b"\xff\xfe\x00", b"{}"], ids=range(6))
def test_bad_reports_fail_cleanly(data, tmp_path):
    with pytest.raises(ParseFailure):
        normalise_report(data)
    path = tmp_path / "bad"
    path.write_bytes(data)
    with pytest.raises(ParserError):
        normalise_report_isolated(path)


def test_graph_permissions_are_read_only():
    assert set(KINDS) <= {entry["dashboard"] for entry in GRAPH_PERMISSIONS}
    for entry in GRAPH_PERMISSIONS:
        names = [*entry["permissions"], *entry["optional_permissions"]]
        assert entry["endpoint"].startswith("GET /v1.0/")
        assert all(".Read." in name and "Write" not in name for name in names)
        assert entry["licensing"] and entry["limits"] and entry["docs"].startswith("https://learn.microsoft.com/")
