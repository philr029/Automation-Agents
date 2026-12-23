import re
from datetime import UTC, datetime, timedelta

import pytest

from blackforge.engines import RULES, SAMPLES, Event, build_sample, parse_log, run_detections

BASE = datetime(2026, 1, 13, 10, 0, tzinfo=UTC)


def auth(minute, user="ann@example.com", good=False, ip="203.0.113.5", **extra):
    return Event(ts=BASE + timedelta(minutes=minute), source="t", category="authentication", action="sign-in",
                 outcome="success" if good else "failure", user=user, src_ip=ip, **extra)  # fmt: skip


def fired(events, **options):
    return {detection.rule_id for detection in run_detections(events, **options)}


EXPECTED = {
    "windows_evtx": {"auth.repeated_failures_user", "auth.repeated_failures_source", "auth.success_after_failures",
                     "account.created", "privilege.granted", "control.disabled", "admin.configuration_change"},
    "entra_signin_csv": {"auth.password_spray", "auth.repeated_failures_source", "auth.country_change",
                         "auth.legacy_protocol", "auth.out_of_hours"},
    "m365_audit_csv": {"mail.access_or_forwarding", "privilege.granted", "account.created", "control.disabled",
                       "admin.configuration_change"},
    "auth_log": {"auth.repeated_failures_user", "auth.repeated_failures_source", "auth.success_after_failures",
                 "account.created", "privilege.granted", "control.disabled"},
    "endpoint_json": {"control.disabled", "account.created"},
}  # fmt: skip


@pytest.mark.parametrize("name", EXPECTED)
def test_samples_trigger_exactly_the_intended_rules(name):
    assert fired(parse_log(build_sample(name)).events) == EXPECTED[name]


def test_every_rule_is_exercised():
    assert set().union(*EXPECTED.values()) == set(RULES)


@pytest.mark.parametrize("name", [s.name for s in SAMPLES.values() if s.format != "pcap"])
def test_benign_samples_do_not_alert(name):
    assert run_detections(parse_log(build_sample(name, benign=True)).events) == []


def test_ordinary_mistakes_do_not_alert():
    assert fired([auth(0), auth(1), auth(2), auth(3, good=True)]) == set()
    assert fired([auth(n * 30) for n in range(20)]) == set()  # spread out


def test_machine_accounts_and_undated_events_are_ignored():
    assert fired([auth(n / 10, user="HOST$") for n in range(40)]) == set()
    undated = [event.model_copy(update={"ts": None}) for event in (auth(0),) * 40]
    assert fired(undated) == set()


def test_window_boundary():
    only = {"enabled": ["auth.repeated_failures_user"]}
    assert fired([auth(n * 2) for n in range(6)], **only)  # exactly ten minutes
    assert not fired([auth(n * 2.1) for n in range(6)], **only)


def test_confidence_follows_the_evidence():
    def find(events):
        return run_detections(events, enabled=["auth.success_after_failures"])[0]

    failures = [auth(n / 10) for n in range(10)]
    same = find([*failures, auth(5, good=True)])
    other = find([*failures, auth(5, good=True, ip="192.0.2.1")])
    assert (same.confidence, other.confidence) == ("high", "low")
    assert "different or unrecorded" in other.confidence_reason
    assert same.evidence_total == 11
    assert same.entities["source_ips"] == ["203.0.113.5"]
    assert (same.first_seen, same.last_seen) == (BASE, BASE + timedelta(minutes=5))


def test_brute_force_on_one_account_is_not_a_spray():
    assert "auth.password_spray" not in fired([auth(n / 10) for n in range(60)])
    many = [auth(n / 10, user=f"user{n % 8}") for n in range(80)]  # ten attempts each
    assert "auth.password_spray" not in fired(many)
    spray = [auth(n / 10, user=f"user{n}") for n in range(12)]
    focused = [auth(2 + n / 10, user="user3") for n in range(60)]  # then one account is tried hard
    assert "auth.password_spray" in fired([*spray, *focused])


def test_country_change_needs_speed_and_success():
    def pair(gap, good=True):
        return [auth(0, good=True, country="GB"), auth(gap, good=good, country="FR", ip="198.51.100.2")]

    assert fired(pair(60)) == {"auth.country_change"}
    assert fired(pair(600)) == set()
    assert fired(pair(60, good=False)) == set()
    assert fired(pair(60), parameters={"auth.country_change": {"ignore_countries": ["fr"]}}) == set()


def test_out_of_hours_needs_history():
    night = auth(17 * 60, good=True)
    assert fired([night]) == set()
    assert fired([*(auth(n * 1440 / 24, good=True) for n in range(6)), night]) == {"auth.out_of_hours"}


def test_allowlists_and_failed_changes():
    event = Event(ts=BASE, source="t", category="account", action="user created", outcome="success", user="Provisioner",
                  attributes={"target": "new"})  # fmt: skip
    assert fired([event]) == {"account.created"}
    assert fired([event], parameters={"account.created": {"expected_creators": ["provisioner"]}}) == set()
    assert fired([event.model_copy(update={"outcome": "failure"})]) == set()


def test_internal_forwarding_is_not_called_external():
    def rule(address):
        return Event(ts=BASE, source="m365", category="mail", action="inbox rule changed", outcome="success",
                     user="ann@example.com", attributes={"forward_to": address})  # fmt: skip

    assert run_detections([rule("bob@example.com")])[0].severity == "medium"
    assert run_detections([rule("bob@example.net")])[0].severity == "high"
    known = {"mail.access_or_forwarding": {"internal_domains": ["example.net", "example.com"]}}
    assert run_detections([rule("bob@example.net")], parameters=known)[0].severity == "medium"


def test_bad_settings_are_rejected():
    for options in ({"enabled": ["nope"]}, {"parameters": {"nope": {}}}, {"parameters": {"account.created": {"x": 1}}},
                    {"parameters": {"auth.password_spray": {"min_users": "6"}}},
                    {"parameters": {"auth.password_spray": {"min_users": -1}}},
                    {"parameters": {"account.created": {"expected_creators": "bob"}}}):  # fmt: skip
        with pytest.raises(ValueError, match=r"Unknown|Invalid"):
            run_detections([], **options)


def test_evidence_points_at_the_input_and_is_capped():
    events = [auth(n / 100) for n in range(100)]
    found = run_detections(events, enabled=["auth.repeated_failures_user"])[0]
    assert (len(found.evidence), found.evidence_total) == (25, 100)
    assert (found.evidence[0].index, found.evidence[-1].index) == (0, 99)
    assert found.id == run_detections(events, enabled=["auth.repeated_failures_user"])[0].id


CLAIM = re.compile(r"\b(compromised|breach(ed)?|hacked|attackers?|malicious|intruder|confirmed)\b", re.I)


def test_wording_never_claims_a_verdict():
    texts = [text for rule in RULES.values() for text in (rule.title, rule.description, rule.rationale)]
    for name in EXPECTED:
        for found in run_detections(parse_log(build_sample(name)).events):
            texts += [found.title, found.summary, found.confidence_reason]
            assert re.search(r"needs review|[Cc]onfirm that|review it|not accepted", found.summary)
            assert found.confidence_reason
    assert [text for text in texts if CLAIM.search(text)] == []


def test_mitre_ids_are_current():
    ids = {name for rule in RULES.values() for name in rule.mitre}
    assert all(re.fullmatch(r"T\d{4}(\.\d{3})?", name) for name in ids)
    assert not any(name.startswith("T1562") or name == "T1070.001" for name in ids)  # revoked in v19+
