"""Fixtures here are hand-made from the publishers' documented shapes. No test uses the network."""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from blackforge.engines import FetchState, SourceError, fetch_attack, fetch_kev, fetch_msrc, fetch_ncsc, fetch_nvd, intel

KEV = {"vulnerabilities": [
    {"cveID": "CVE-2024-0001", "vendorProject": "Example", "product": "Widget", "vulnerabilityName": "Widget bug",
     "dateAdded": "2024-01-02", "shortDescription": "Bad.", "requiredAction": "Apply updates per vendor instructions.",
     "dueDate": "2024-01-23", "knownRansomwareCampaignUse": "Known", "notes": "https://example.com/a ; javascript:alert(1)",
     "cwes": ["CWE-79"]},
    {"cveID": "CVE-2024-0002", "requiredAction": "Apply mitigations per vendor instructions or discontinue use."},
    "junk", {"cveID": None},
]}  # fmt: skip
NVD = {"totalResults": 3, "vulnerabilities": [{"cve": {
    "id": "CVE-2024-0003", "published": "2024-02-01T10:00:00.000", "lastModified": "2024-02-02T10:00:00.000",
    "vulnStatus": "Analyzed", "descriptions": [{"lang": "es", "value": "x"}, {"lang": "en", "value": "A flaw."}],
    "metrics": {
        "cvssMetricV31": [
            {"type": "Secondary", "cvssData": {"baseScore": 5.0, "baseSeverity": "MEDIUM"}},
            {"type": "Primary", "cvssData": {"baseScore": 9.8, "baseSeverity": "CRITICAL", "vectorString": "CVSS:3.1/AV:N"}}],
        "cvssMetricV2": [{"type": "Primary", "cvssData": {"baseScore": 7.5}, "baseSeverity": "HIGH"}]},
    "configurations": [{"nodes": [{"cpeMatch": [
        {"vulnerable": True, "criteria": "cpe:2.3:a:example:big_widget:1.0:*:*:*:*:*:*:*"}]}]}],
    "references": [{"url": "https://example.com/p", "tags": ["Patch"]}, {"url": "ftp://x"}],
}}]}  # fmt: skip


def client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def no_wait():
    return intel.RateLimiter(1000)


def test_kev_normalisation():
    first, second = intel.normalise_kev(KEV)
    assert (first.patch_available, second.patch_available) == (True, None)
    assert first.known_exploited is True
    assert first.due_date == datetime(2024, 1, 23, tzinfo=UTC)
    assert first.references == ["https://example.com/a"]
    assert (first.severity, first.cvss_score, first.tags) == ("unknown", None, ["ransomware", "CWE-79"])


def test_kev_falls_back_and_says_so():
    def handler(request):
        if request.url.host == "www.cisa.gov":
            return httpx.Response(403)
        return httpx.Response(200, json=KEV, headers={"etag": '"v1"'})

    result = fetch_kev(client(handler))
    assert result.source_url == intel.KEV_MIRROR_URL
    assert "HTTP 403" in result.warnings[0]
    assert result.state == FetchState(url=intel.KEV_MIRROR_URL, etag='"v1"')


def test_conditional_request():
    state = FetchState(url=intel.KEV_URL, etag='"v1"', last_modified="Tue, 13 Jan 2026 10:00:00 GMT")

    def handler(request):
        assert request.headers["if-none-match"] == '"v1"'
        assert request.headers["if-modified-since"] == state.last_modified
        return httpx.Response(304)

    result = fetch_kev(client(handler), state)
    assert result.not_modified
    assert result.state == state


def test_nvd_normalisation_and_paging():
    seen = []

    def handler(request):
        seen.append(dict(request.url.params))
        assert request.headers["apikey"] == "k"
        return httpx.Response(200, json=NVD)

    result = fetch_nvd(client(handler), keyword="widget", api_key="k", page_size=1, max_pages=2, limiter=no_wait())
    assert [page["startIndex"] for page in seen] == ["0", "1"]
    assert (result.total, result.next_start) == (3, 2)
    advisory = result.advisories[0]
    assert (advisory.cvss_score, advisory.severity, advisory.cvss_vector) == (9.8, "critical", "CVSS:3.1/AV:N")
    assert (advisory.vendor, advisory.products, advisory.summary) == ("example", ["big widget"], "A flaw.")
    assert (advisory.patch_available, advisory.known_exploited) == (True, None)
    assert advisory.references == ["https://example.com/p"]


def test_nvd_rejects_bad_searches_before_sending():
    def handler(request):
        raise AssertionError("nothing should be sent")

    now = datetime.now(UTC)
    for options in ({}, {"cve_id": "CVE-1&x=y"}, {"modified_since": now - timedelta(days=121)},
                    {"modified_since": now + timedelta(days=1)}, {"modified_since": datetime(2026, 1, 1)}):  # noqa: DTZ001  # fmt: skip
        with pytest.raises(ValueError, match=r"\w"):
            fetch_nvd(client(handler), **options)


def test_rate_limiter():
    clock, slept = [0.0], []

    def sleep(seconds):
        slept.append(seconds)
        clock[0] += seconds

    limiter = intel.RateLimiter(5, 30, lambda: clock[0], sleep)
    for _ in range(11):
        limiter.wait()
        clock[0] += 1
    assert slept == [25.0, 25.0]


def test_retry_after():
    answers = [httpx.Response(429, headers={"retry-after": "7"}), httpx.Response(200, json=NVD)]
    slept = []
    fetch_nvd(client(lambda r: answers.pop(0)), cve_id="cve-2024-0003", limiter=no_wait(), sleep=slept.append)
    assert slept == [7.0]
    with pytest.raises(SourceError) as error:  # too long to wait for: hand it back to the scheduler
        fetch_nvd(client(lambda r: httpx.Response(429, headers={"retry-after": "900"})), keyword="x",
                  limiter=no_wait(), sleep=slept.append)  # fmt: skip
    assert (error.value.retry_after, error.value.status, slept) == (900, 429, [7.0])


def test_transport_failures_are_source_errors():
    def boom(request):
        raise httpx.ConnectTimeout("secret detail")

    with pytest.raises(SourceError) as error:
        fetch_ncsc(client(boom), sleep=lambda s: None)
    assert "secret" not in str(error.value)
    with pytest.raises(SourceError, match="JSON"):
        fetch_msrc(client(lambda r: httpx.Response(200, content=b"<html>")))
    with pytest.raises(SourceError, match="larger"):
        intel._get(client(lambda r: httpx.Response(200, content=b"x" * 5000)), "T", intel.NCSC_URL, max_bytes=1000)


def test_redirects_stay_on_known_hosts():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})

    with pytest.raises(SourceError, match="redirected"):
        fetch_ncsc(client(handler))
    assert len(seen) == 1

    def hop(request):
        if request.url.host == "services.nvd.nist.gov":
            return httpx.Response(302, headers={"location": intel.NCSC_URL})
        assert "apikey" not in request.headers
        return httpx.Response(200, json=NVD)

    fetch_nvd(client(hop), keyword="x", api_key="k", limiter=no_wait())


def test_msrc():
    updates = {"value": [{"ID": "2026-Jan", "DocumentTitle": "January 2026", "Severity": "Critical",
                          "InitialReleaseDate": "2026-01-13T08:00:00Z", "CvrfUrl": "https://api.msrc.microsoft.com/x"}]}  # fmt: skip
    index = fetch_msrc(client(lambda r: httpx.Response(200, json=updates))).advisories[0]
    assert (index.external_id, index.severity) == ("2026-Jan", "critical")
    cvrf = {
        "ProductTree": {"FullProductName": [{"ProductID": "1", "Value": "Example OS"}]},
        "DocumentTracking": {"InitialReleaseDate": "2026-01-13T08:00:00"},
        "Vulnerability": [
            {"CVE": "CVE-2026-0001", "Title": {"Value": "Flaw"},
             "Notes": [{"Type": 1, "Title": "Description", "Value": "<p>Text &amp; <b>more</b></p>"}],
             "Threats": [{"Type": 3, "Description": {"Value": "Important"}},
                         {"Type": 1, "Description": {"Value": "Publicly Disclosed:No;Exploited:Yes"}}],
             "CVSSScoreSets": [{"BaseScore": 7.8, "Vector": "CVSS:3.1/x"}],
             "ProductStatuses": [{"Type": 3, "ProductID": ["1"]}],
             "Remediations": [{"Type": 2, "Description": {"Value": "5000001"}, "URL": "https://example.com/kb"}]},
            {"CVE": "CVE-2026-0002"},
        ],
    }  # fmt: skip
    full, bare = fetch_msrc(client(lambda r: httpx.Response(200, json=cvrf)), "2026-Jan").advisories
    assert (full.severity, full.summary, full.products) == ("high", "Text & more", ["Example OS"])
    assert (full.known_exploited, full.patch_available) == (True, True)
    assert (bare.known_exploited, bare.patch_available, bare.severity) == (None, None, "unknown")
    with pytest.raises(ValueError, match="release"):
        fetch_msrc(client(lambda r: httpx.Response(200)), "../../x")


def test_ncsc():
    feed = b"""<?xml version="1.0"?><rss><channel><item><title>Advice &amp; more</title><link>https://www.ncsc.gov.uk/a</link>
      <description>&lt;p&gt;Hello&lt;/p&gt;</description><pubDate>Tue, 13 Jan 2026 10:00:00 GMT</pubDate><guid>g1</guid></item>
      <item><title>Odd</title><link>javascript:alert(1)</link><guid>g2</guid></item></channel></rss>"""
    first, second = fetch_ncsc(client(lambda r: httpx.Response(200, content=feed))).advisories
    assert (first.title, first.summary, first.patch_available) == ("Advice & more", "Hello", None)
    assert first.published == datetime(2026, 1, 13, 10, tzinfo=UTC)
    assert second.url is None
    with pytest.raises(SourceError, match="safe"):
        intel.normalise_ncsc(b'<!DOCTYPE x [<!ENTITY a "b">]><rss>&a;</rss>')


def test_attack():
    def item(kind, number, **extra):
        return {"type": kind, "id": f"{kind}--{number}", "name": number,
                "external_references": [{"source_name": "mitre-attack", "external_id": number}], **extra}  # fmt: skip

    phase = [{"kill_chain_name": "mitre-attack", "phase_name": "impact"}]
    bundle = {"objects": [
        {"type": "x-mitre-collection", "x_mitre_version": "20.1"},
        {"type": "x-mitre-matrix", "tactic_refs": ["x-mitre-tactic--TA0002", "x-mitre-tactic--TA0001"]},
        item("x-mitre-tactic", "TA0001", x_mitre_shortname="impact"), item("x-mitre-tactic", "TA0002"),
        item("attack-pattern", "T1001.001", x_mitre_is_subtechnique=True, kill_chain_phases=phase,
             description="Uses [Tool](https://x.example) well.(Citation: Someone)"),
        item("attack-pattern", "T1002", revoked=True), item("attack-pattern", "T1003", x_mitre_deprecated=True),
    ]}  # fmt: skip
    result = fetch_attack(client(lambda r: httpx.Response(200, content=json.dumps(bundle).encode())))
    assert (result.version, [t.id for t in result.tactics]) == ("20.1", ["TA0002", "TA0001"])
    (only,) = result.techniques
    assert (only.id, only.parent_id, only.tactics, only.description) == ("T1001.001", "T1001", ["impact"], "Uses Tool well.")


@pytest.mark.parametrize("data", [{}, {"vulnerabilities": None}, {"vulnerabilities": [1, None, {"cve": 5}]}, {"value": 3},
                                  {"Vulnerability": [{"CVE": "x", "Threats": 4, "Title": 1}]}, {"objects": [{"type": []}]}])  # fmt: skip
def test_odd_shapes_do_not_crash(data):
    for normalise in (intel.normalise_kev, intel.normalise_nvd, intel.normalise_msrc_updates, intel.normalise_msrc_cvrf,
                      intel.normalise_attack):  # fmt: skip
        normalise(data)
