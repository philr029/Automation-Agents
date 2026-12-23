"""Public threat-intelligence sources, normalised to one ``Advisory`` model.

Verified against the live service while this was written:
  * the official CISA KEV mirror on raw.githubusercontent.com/cisagov/kev-data
  * the MITRE ATT&CK Enterprise STIX bundle on raw.githubusercontent.com/mitre-attack

NOT verified live, because the build environment could not reach the hosts. These were written from
the publishers' documented response shapes and are tested only with hand-made fixtures:
  * the CISA KEV feed on www.cisa.gov (the mirror holds the same document)
  * NVD CVE API 2.0 (services.nvd.nist.gov)
  * Microsoft MSRC CVRF v3 (api.msrc.microsoft.com)
  * the NCSC RSS feed (www.ncsc.gov.uk)

Privacy: requests carry no user data. The single exception is an explicit CVE id or keyword given
to ``fetch_nvd``, which is sent to NVD because that is what the caller asked for.
"""

from __future__ import annotations

import email.utils
import json
import re
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import urljoin, urlsplit

import httpx
from defusedxml import ElementTree
from pydantic import BaseModel, Field

from ._common import clean, parse_time, safe_url, utcnow

KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
KEV_MIRROR_URL = "https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json"
NVD_URL = "https://services.nvd.nist.gov/rest/json/cves/2.0"
MSRC_UPDATES_URL = "https://api.msrc.microsoft.com/cvrf/v3.0/updates"
MSRC_CVRF_URL = "https://api.msrc.microsoft.com/cvrf/v3.0/cvrf/"
NCSC_URL = "https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml"
ATTACK_URL = (
    "https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json"
)
ALLOWED_HOSTS = frozenset(
    urlsplit(url).hostname for url in (KEV_URL, KEV_MIRROR_URL, NVD_URL, MSRC_UPDATES_URL, NCSC_URL)
)
TIMEOUT = 20.0
MB = 1024 * 1024
CVE = re.compile(r"CVE-\d{4}-\d{4,19}")

Severity = Literal["critical", "high", "medium", "low", "none", "unknown"]


class SourceError(Exception):
    """A source could not be read. The message is safe to show."""

    def __init__(self, source: str, message: str, *, status: int | None = None, retry_after: float | None = None):
        super().__init__(f"{source}: {message}")
        self.source = source
        self.status = status
        self.retry_after = retry_after
        """Seconds the source asked us to wait, when it said so."""


class Advisory(BaseModel):
    source: str
    external_id: str
    title: str
    summary: str = ""
    severity: Severity = "unknown"
    cvss_score: float | None = None
    cvss_vector: str | None = None
    vendor: str | None = None
    products: list[str] = Field(default_factory=list)
    published: datetime | None = None
    modified: datetime | None = None
    known_exploited: bool | None = None
    """None when the source does not say."""
    due_date: datetime | None = None
    remediation: str | None = None
    patch_available: bool | None = None
    """True or False only when the source states it; None means unknown."""
    references: list[str] = Field(default_factory=list)
    url: str | None = None
    tags: list[str] = Field(default_factory=list)


class FetchState(BaseModel):
    """Validators from the previous fetch. Store it and pass it back to avoid re-downloading."""

    url: str | None = None
    etag: str | None = None
    last_modified: str | None = None


class FetchResult(BaseModel):
    source: str
    source_url: str
    """The address that really answered, so a mirror is never passed off as the primary."""
    not_modified: bool = False
    fetched_at: datetime
    state: FetchState
    advisories: list[Advisory] = Field(default_factory=list)
    total: int = 0
    """Records the source says exist, which can be more than were returned."""
    next_start: int | None = None
    warnings: list[str] = Field(default_factory=list)


class Tactic(BaseModel):
    id: str
    name: str
    short_name: str
    description: str
    url: str | None


class Technique(BaseModel):
    id: str
    name: str
    description: str
    tactics: list[str]
    """Tactic short names."""
    platforms: list[str]
    is_subtechnique: bool
    parent_id: str | None
    modified: datetime | None
    url: str | None


class AttackCatalog(BaseModel):
    source_url: str
    not_modified: bool = False
    fetched_at: datetime
    state: FetchState
    version: str | None = None
    tactics: list[Tactic] = Field(default_factory=list)
    techniques: list[Technique] = Field(default_factory=list)


# ---------------------------------------------------------------- transport


def make_client(**options: Any) -> httpx.Client:
    """A client with this module's timeouts. Proxy settings come from the environment."""
    return httpx.Client(
        timeout=TIMEOUT, follow_redirects=False, headers={"User-Agent": "blackforge-intel/1.0"}, **options
    )


def _retry_after(value: str | None) -> float | None:
    if not value:
        return None
    if value.strip().isdigit():
        return float(value.strip()[:9])
    try:
        when = email.utils.parsedate_to_datetime(value)
    except (ValueError, TypeError):
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=UTC)
    return max(0.0, (when - utcnow()).total_seconds())


class _Body(BaseModel):
    content: bytes
    state: FetchState
    not_modified: bool = False


def _get(
    client: httpx.Client, source: str, url: str, *, max_bytes: int, state: FetchState | None = None,
    params: dict[str, Any] | None = None, headers: dict[str, str] | None = None, retries: int = 1,
    max_wait: float = 30.0, total_seconds: float = 120.0, sleep: Callable[[float], None] = time.sleep,
) -> _Body:  # fmt: skip
    """GET with an allowlisted host, size cap, conditional headers and one polite retry."""
    send = {"Accept-Encoding": "gzip, deflate", **(headers or {})}
    if state and state.url == url:
        if state.etag:
            send["If-None-Match"] = state.etag
        if state.last_modified:
            send["If-Modified-Since"] = state.last_modified
    address, query, redirects, attempt = url, params, 0, 0
    deadline = time.monotonic() + total_seconds
    while True:
        parts = urlsplit(address)
        if parts.scheme != "https" or parts.hostname not in ALLOWED_HOSTS:
            raise SourceError(source, "the source redirected somewhere unexpected, so it was not followed.")
        wait: float | None = None
        status: int | None = None
        try:
            with client.stream("GET", address, params=query, headers=send, timeout=TIMEOUT) as response:
                status = response.status_code
                if status == 304:
                    return _Body(content=b"", state=state or FetchState(), not_modified=True)
                if status in (301, 302, 303, 307, 308) and response.headers.get("location"):
                    redirects += 1
                    if redirects > 3:
                        raise SourceError(source, "there were too many redirects.", status=status)
                    address, query = urljoin(address, response.headers["location"]), None
                    if urlsplit(address).hostname != parts.hostname:
                        send = {"Accept-Encoding": "gzip, deflate"}  # an API key must not follow to another host
                    continue
                if status == 200:
                    chunks, size = [], 0
                    for chunk in response.iter_bytes(65_536):
                        size += len(chunk)
                        if size > max_bytes:
                            raise SourceError(source, f"the response was larger than {max_bytes // MB} MB.")
                        if time.monotonic() > deadline:
                            raise SourceError(source, "the download took too long.")
                        chunks.append(chunk)
                    return _Body(content=b"".join(chunks), state=FetchState(
                        url=url, etag=response.headers.get("etag"),
                        last_modified=response.headers.get("last-modified"),
                    ))  # fmt: skip
                wait = _retry_after(response.headers.get("retry-after"))
        except httpx.TimeoutException:
            message = "the source did not answer in time."
        except httpx.HTTPError as exc:
            message = f"the source could not be reached ({type(exc).__name__})."
        else:
            message = "the source is limiting requests." if status == 429 else f"the source answered with HTTP {status}."
        if status is not None and status != 429 and status < 500:
            raise SourceError(source, message, status=status)
        delay = wait if wait is not None else 2.0
        if attempt >= retries or delay > max_wait:
            raise SourceError(source, message, status=status, retry_after=wait)
        attempt += 1
        sleep(delay)


def _json(source: str, content: bytes) -> dict[str, Any]:
    try:
        data = json.loads(content)
    except (ValueError, RecursionError):
        raise SourceError(source, "the response was not valid JSON.") from None
    if not isinstance(data, dict):
        raise SourceError(source, "the response did not have the expected shape.")
    return data


def _dicts(value: Any) -> list[dict[str, Any]]:
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _urls(values: Any, limit: int = 50) -> list[str]:
    return list(dict.fromkeys(url for url in map(safe_url, values) if url))[:limit]


def _score(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if 0 <= number <= 10 else None


def _severity(value: Any) -> Severity:
    word = str(value or "").strip().lower()
    names: dict[str, Severity] = {"critical": "critical", "high": "high", "important": "high", "medium": "medium",
                                  "moderate": "medium", "low": "low", "none": "none"}  # fmt: skip
    return names.get(word, "unknown")


# ---------------------------------------------------------------- CISA KEV


def normalise_kev(data: dict[str, Any]) -> list[Advisory]:
    out = []
    for item in _dicts(data.get("vulnerabilities")):
        cve = clean(item.get("cveID"), 40)
        if not cve:
            continue
        action = clean(item.get("requiredAction"), 2000)
        ransomware = str(item.get("knownRansomwareCampaignUse", "")).lower() == "known"
        out.append(Advisory(
            source="cisa_kev", external_id=cve, title=clean(item.get("vulnerabilityName"), 300) or cve,
            summary=clean(item.get("shortDescription"), 4000) or "", vendor=clean(item.get("vendorProject"), 200),
            products=[p for p in [clean(item.get("product"), 200)] if p], published=parse_time(item.get("dateAdded")),
            known_exploited=True, due_date=parse_time(item.get("dueDate")), remediation=action,
            # "Apply updates" states that updates exist. "Apply mitigations" says nothing either way.
            patch_available=True if re.match(r"apply updates?\b", action or "", re.I) else None,
            references=_urls(re.split(r"[;\s]+", str(item.get("notes") or "")[:8000])),
            url=f"https://nvd.nist.gov/vuln/detail/{cve}" if CVE.fullmatch(cve) else None,
            tags=[*(["ransomware"] if ransomware else []), *filter(None, (clean(c, 20) for c in item.get("cwes") or []))],
        ))  # fmt: skip
    return out


def fetch_kev(client: httpx.Client, state: FetchState | None = None, **options: Any) -> FetchResult:
    """CISA Known Exploited Vulnerabilities, falling back to CISA's own GitHub mirror."""
    warnings: list[str] = []
    for url in (KEV_URL, KEV_MIRROR_URL):
        try:
            body = _get(client, "CISA KEV", url, max_bytes=16 * MB, state=state, **options)
            advisories = [] if body.not_modified else normalise_kev(_json("CISA KEV", body.content))
            if not body.not_modified and not advisories:
                raise SourceError("CISA KEV", "the catalogue was empty.")
        except SourceError as error:
            if url == KEV_MIRROR_URL:
                raise
            warnings.append(f"{error} CISA's official mirror was used instead.")
            continue
        return FetchResult(
            source="cisa_kev", source_url=url, not_modified=body.not_modified, fetched_at=utcnow(), state=body.state,
            advisories=advisories, total=len(advisories), warnings=warnings,
        )  # fmt: skip
    raise AssertionError("unreachable")


# ---------------------------------------------------------------- NVD


class RateLimiter:
    """Sliding-window limiter shared by every NVD call in this process.

    Separate worker processes each have their own, so give NVD work to a single worker.
    """

    def __init__(self, limit: int, seconds: float = 30.0, clock: Callable[[], float] = time.monotonic,
                 sleep: Callable[[float], None] = time.sleep):  # fmt: skip
        self.limit, self.seconds, self.clock, self.sleep = limit, seconds, clock, sleep
        self._sent: deque[float] = deque()
        self._lock = threading.Lock()

    def wait(self) -> None:
        with self._lock:
            now = self.clock()
            while self._sent and now - self._sent[0] >= self.seconds:
                self._sent.popleft()
            if len(self._sent) >= self.limit:
                self.sleep(self.seconds - (now - self._sent[0]))
                self._sent.popleft()
                now = self.clock()
            self._sent.append(now)


_PUBLIC_LIMIT = RateLimiter(5)
_KEYED_LIMIT = RateLimiter(50)


def normalise_nvd(data: dict[str, Any]) -> list[Advisory]:
    out = []
    for wrapper in _dicts(data.get("vulnerabilities")):
        cve = _dict(wrapper.get("cve"))
        name = clean(cve.get("id"), 40)
        if not name:
            continue
        descriptions = _dicts(cve.get("descriptions"))
        text = next((d.get("value") for d in descriptions if d.get("lang") == "en"), None)
        metric = _nvd_metric(_dict(cve.get("metrics")))
        cvss = _dict(metric.get("cvssData"))
        vendors, products = _cpes(cve)
        references = _dicts(cve.get("references"))
        patched = any("Patch" in (ref.get("tags") or []) for ref in references)
        listed = bool(cve.get("cisaExploitAdd"))
        out.append(Advisory(
            source="nvd", external_id=name, title=clean(cve.get("cisaVulnerabilityName"), 300) or name,
            summary=clean(text, 4000) or "",
            severity=_severity(cvss.get("baseSeverity") or metric.get("baseSeverity")),
            cvss_score=_score(cvss.get("baseScore")), cvss_vector=clean(cvss.get("vectorString"), 300),
            vendor=vendors[0] if len(vendors) == 1 else None, products=products,
            published=parse_time(cve.get("published")), modified=parse_time(cve.get("lastModified")),
            known_exploited=True if listed else None, due_date=parse_time(cve.get("cisaActionDue")),
            remediation=clean(cve.get("cisaRequiredAction"), 2000), patch_available=True if patched else None,
            references=_urls(ref.get("url") for ref in references), url=f"https://nvd.nist.gov/vuln/detail/{name}",
            tags=[tag for tag in [clean(cve.get("vulnStatus"), 40)] if tag],
        ))  # fmt: skip
    return out


def _nvd_metric(metrics: dict[str, Any]) -> dict[str, Any]:
    """Prefer the newest CVSS version, and NVD's own score over a third party's."""
    for version in ("cvssMetricV40", "cvssMetricV31", "cvssMetricV30", "cvssMetricV2"):
        found = _dicts(metrics.get(version))
        if found:
            return next((item for item in found if item.get("type") == "Primary"), found[0])
    return {}


def _cpes(cve: dict[str, Any]) -> tuple[list[str], list[str]]:
    vendors: dict[str, None] = {}
    products: dict[str, None] = {}
    for configuration in _dicts(cve.get("configurations"))[:50]:
        for node in _dicts(configuration.get("nodes"))[:50]:
            for match in _dicts(node.get("cpeMatch"))[:500]:
                parts = re.split(r"(?<!\\):", str(match.get("criteria", ""))[:500])
                if match.get("vulnerable") and len(parts) > 5:
                    vendor, product = (part.replace("\\", "").replace("_", " ") for part in parts[3:5])
                    vendors[vendor] = products[product] = None
    return list(vendors), list(products)[:50]


def fetch_nvd(
    client: httpx.Client, *, cve_id: str | None = None, keyword: str | None = None,
    modified_since: datetime | None = None, modified_until: datetime | None = None, start_index: int = 0,
    page_size: int = 200, max_pages: int = 1, api_key: str | None = None, limiter: RateLimiter | None = None,
    **options: Any,
) -> FetchResult:  # fmt: skip
    """Search NVD. Continue a long result by passing ``next_start`` back as ``start_index``.

    NVD offers no conditional requests here; use a modification window for incremental updates.
    ValueError means the search itself is invalid and nothing was sent.
    """
    params: dict[str, Any] = {}
    if cve_id:
        cve_id = cve_id.strip().upper()
        if not CVE.fullmatch(cve_id):
            raise ValueError("Enter a CVE id such as CVE-2024-12345.")
        params["cveId"] = cve_id
    if keyword:
        keyword = clean(keyword, 100)
        if not keyword:
            raise ValueError("Enter a keyword to search for.")
        params["keywordSearch"] = keyword
    if modified_since:
        until = modified_until or utcnow()
        if modified_since.tzinfo is None or until.tzinfo is None:
            raise ValueError("The date range needs time zones.")
        if not timedelta(0) < until - modified_since <= timedelta(days=120):
            raise ValueError("NVD accepts a modification range of up to 120 days.")
        for name, value in (("lastModStartDate", modified_since), ("lastModEndDate", until)):
            params[name] = value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    if not params:
        raise ValueError("Give a CVE id, a keyword or a modification range.")
    params["resultsPerPage"] = max(1, min(page_size, 2000))
    limiter = limiter or (_KEYED_LIMIT if api_key else _PUBLIC_LIMIT)
    headers = {"apiKey": api_key} if api_key else None
    advisories: list[Advisory] = []
    start, total, body = max(0, start_index), 0, None
    for _ in range(max(1, max_pages)):
        limiter.wait()
        body = _get(client, "NVD", NVD_URL, max_bytes=32 * MB, params={**params, "startIndex": start}, headers=headers,
                    **options)  # fmt: skip
        page = _json("NVD", body.content)
        advisories += normalise_nvd(page)
        returned = len(_dicts(page.get("vulnerabilities")))
        total = page["totalResults"] if isinstance(page.get("totalResults"), int) else start + returned
        start += returned
        if not returned or start >= total:
            break
    return FetchResult(
        source="nvd", source_url=NVD_URL, fetched_at=utcnow(), state=FetchState(), advisories=advisories, total=total,
        next_start=start if start < total else None,
    )  # fmt: skip


# ---------------------------------------------------------------- MSRC


def _strip_html(value: Any, limit: int) -> str | None:
    text = re.sub(r"<[^<>]{0,2000}>", " ", str(value or "")[:20_000])
    for entity, char in (("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&#39;", "'"), ("&amp;", "&")):
        text = text.replace(entity, char)
    return clean(re.sub(r"\s+", " ", text), limit)


def _value(node: Any) -> Any:
    return node.get("Value") if isinstance(node, dict) else None


def normalise_msrc_updates(data: dict[str, Any]) -> list[Advisory]:
    """The monthly release index: one advisory per release, not per vulnerability."""
    out = []
    for item in _dicts(data.get("value")):
        name = clean(item.get("ID"), 40)
        if name:
            out.append(Advisory(
                source="msrc", external_id=name, title=clean(item.get("DocumentTitle"), 300) or name,
                severity=_severity(item.get("Severity")), vendor="Microsoft",
                published=parse_time(item.get("InitialReleaseDate")), modified=parse_time(item.get("CurrentReleaseDate")),
                url=safe_url(item.get("CvrfUrl")), tags=["release"],
            ))  # fmt: skip
    return out


def normalise_msrc_cvrf(data: dict[str, Any]) -> list[Advisory]:
    """One monthly CVRF document: one advisory per vulnerability."""
    names = {
        str(product.get("ProductID")): clean(product.get("Value"), 200)
        for product in _dicts(_dict(data.get("ProductTree")).get("FullProductName"))
    }
    tracking = _dict(data.get("DocumentTracking"))
    released = parse_time(tracking.get("InitialReleaseDate"))
    out = []
    for item in _dicts(data.get("Vulnerability")):
        name = clean(item.get("CVE"), 40)
        if not name:
            continue
        scores = [s for s in _dicts(item.get("CVSSScoreSets")) if _score(s.get("BaseScore")) is not None]
        top = max(scores, key=lambda s: _score(s.get("BaseScore")) or 0, default={})
        threats = [(t.get("Type"), clean(_value(t.get("Description")), 500) or "") for t in _dicts(item.get("Threats"))]
        ratings = [_severity(text) for kind, text in threats if kind == 3]
        worst = next((level for level in ("critical", "high", "medium", "low") if level in ratings), "unknown")
        exploited = next(
            (m[1].lower() for kind, text in threats if kind == 1 and (m := re.search(r"\bExploited:\s*(Yes|No)", text, re.I))),
            None,
        )  # fmt: skip
        fixes = [r for r in _dicts(item.get("Remediations")) if r.get("Type") == 2]
        links = _urls(r.get("URL") for r in fixes)
        affected = [
            str(pid) for status in _dicts(item.get("ProductStatuses")) if status.get("Type") == 3
            for pid in (status.get("ProductID") or [])
        ]  # fmt: skip
        notes = _dicts(item.get("Notes"))
        text = next((n.get("Value") for n in notes if n.get("Type") == 1 or n.get("Title") == "Description"), None)
        history = [d for d in (parse_time(r.get("Date")) for r in _dicts(item.get("RevisionHistory"))) if d]
        kbs = list(dict.fromkeys(filter(None, (clean(_value(r.get("Description")), 40) for r in fixes))))[:20]
        out.append(Advisory(
            source="msrc", external_id=name, title=clean(_value(item.get("Title")), 300) or name,
            summary=_strip_html(text, 4000) or "", severity=worst,  # type: ignore[arg-type]
            cvss_score=_score(top.get("BaseScore")), cvss_vector=clean(top.get("Vector"), 300), vendor="Microsoft",
            products=list(dict.fromkeys(filter(None, (names.get(pid) for pid in affected))))[:50],
            published=min(history, default=released), modified=max(history, default=None),
            known_exploited=None if exploited is None else exploited == "yes",
            remediation=f"Vendor fixes: {', '.join(kbs)}" if kbs else None,
            patch_available=True if links else None, references=links,
            url=f"https://msrc.microsoft.com/update-guide/vulnerability/{name}" if CVE.fullmatch(name) else None,
        ))  # fmt: skip
    return out


def fetch_msrc(
    client: httpx.Client, release: str | None = None, state: FetchState | None = None, **options: Any
) -> FetchResult:
    """The release index, or one release (for example ``2026-Jan``) in full."""
    if release is not None and not re.fullmatch(r"\d{4}-[A-Z][a-z]{2}(-[A-Z])?", release):
        raise ValueError("Enter a release such as 2026-Jan.")
    url = MSRC_CVRF_URL + release if release else MSRC_UPDATES_URL
    body = _get(client, "MSRC", url, max_bytes=64 * MB, state=state, headers={"Accept": "application/json"}, **options)
    advisories: list[Advisory] = []
    if not body.not_modified:
        advisories = (normalise_msrc_cvrf if release else normalise_msrc_updates)(_json("MSRC", body.content))
    return FetchResult(
        source="msrc", source_url=url, not_modified=body.not_modified, fetched_at=utcnow(), state=body.state,
        advisories=advisories, total=len(advisories),
    )  # fmt: skip


# ---------------------------------------------------------------- NCSC


def normalise_ncsc(content: bytes) -> list[Advisory]:
    try:
        root = ElementTree.fromstring(content, forbid_dtd=True)
    except Exception:  # expat and defusedxml raise unrelated types; all mean unusable input
        raise SourceError("NCSC", "the feed was not safe, well-formed XML.") from None
    out = []
    for item in list(root.iter("item"))[:1000]:
        link = safe_url(item.findtext("link"))
        title = _strip_html(item.findtext("title"), 300)
        name = clean(item.findtext("guid"), 500) or link
        if not name or not title:
            continue
        try:
            when = email.utils.parsedate_to_datetime(item.findtext("pubDate") or "")
            published = when.replace(tzinfo=UTC) if when.tzinfo is None else when.astimezone(UTC)
        except (ValueError, TypeError, OverflowError):
            published = parse_time(item.findtext("pubDate"))
        out.append(Advisory(
            source="ncsc", external_id=name, title=title, summary=_strip_html(item.findtext("description"), 4000) or "",
            published=published, url=link, tags=[t for t in [clean(item.findtext("category"), 80)] if t],
        ))  # fmt: skip
    return out


def fetch_ncsc(client: httpx.Client, state: FetchState | None = None, **options: Any) -> FetchResult:
    body = _get(client, "NCSC", NCSC_URL, max_bytes=8 * MB, state=state, **options)
    advisories = [] if body.not_modified else normalise_ncsc(body.content)
    return FetchResult(
        source="ncsc", source_url=NCSC_URL, not_modified=body.not_modified, fetched_at=utcnow(), state=body.state,
        advisories=advisories, total=len(advisories),
    )  # fmt: skip


# ---------------------------------------------------------------- ATT&CK


def _attack_reference(item: dict[str, Any]) -> tuple[str | None, str | None]:
    for reference in _dicts(item.get("external_references")):
        if reference.get("source_name") == "mitre-attack":
            return clean(reference.get("external_id"), 20), safe_url(reference.get("url"))
    return None, None


def _markdown(value: Any, limit: int = 1200) -> str:
    """Drop citation markers and link targets from an ATT&CK description."""
    text = re.sub(r"\(Citation: [^)]{0,300}\)", "", str(value or "")[:20_000])
    return clean(re.sub(r"\[([^\]]{1,300})\]\([^)]{1,500}\)", r"\1", text), limit) or ""


def normalise_attack(data: dict[str, Any]) -> tuple[str | None, list[Tactic], list[Technique]]:
    """Return (version, tactics in matrix order, techniques). Revoked and deprecated ones are left out."""
    version = None
    tactics: dict[str, Tactic] = {}
    order: list[str] = []
    techniques: list[Technique] = []
    for item in _dicts(data.get("objects")):
        kind = item.get("type")
        if kind == "x-mitre-collection":
            version = clean(item.get("x_mitre_version"), 20)
        elif kind == "x-mitre-matrix":
            order = [str(ref) for ref in item.get("tactic_refs") or []]
        if kind not in ("x-mitre-tactic", "attack-pattern") or item.get("revoked") or item.get("x_mitre_deprecated"):
            continue
        name, link = _attack_reference(item)
        title = clean(item.get("name"), 200)
        if not name or not title:
            continue
        if kind == "x-mitre-tactic":
            tactics[str(item.get("id"))] = Tactic(
                id=name, name=title, short_name=clean(item.get("x_mitre_shortname"), 80) or "",
                description=_markdown(item.get("description")), url=link,
            )  # fmt: skip
        else:
            sub = bool(item.get("x_mitre_is_subtechnique"))
            techniques.append(Technique(
                id=name, name=title, description=_markdown(item.get("description")),
                tactics=[p for phase in _dicts(item.get("kill_chain_phases")) if (p := clean(phase.get("phase_name"), 80))],
                platforms=[p for p in (clean(v, 80) for v in item.get("x_mitre_platforms") or []) if p],
                is_subtechnique=sub, parent_id=name.split(".")[0] if sub else None,
                modified=parse_time(item.get("modified")), url=link,
            ))  # fmt: skip
    ranked = sorted(tactics.items(), key=lambda kv: order.index(kv[0]) if kv[0] in order else len(order))
    return version, [tactic for _, tactic in ranked], sorted(techniques, key=lambda t: t.id)


def fetch_attack(client: httpx.Client, state: FetchState | None = None, **options: Any) -> AttackCatalog:
    """MITRE ATT&CK Enterprise. The bundle is over 50 MB, so run this in a background worker."""
    body = _get(client, "MITRE ATT&CK", ATTACK_URL, max_bytes=128 * MB, state=state, **options)
    version, tactics, techniques = None, [], []
    if not body.not_modified:
        version, tactics, techniques = normalise_attack(_json("MITRE ATT&CK", body.content))
        if not tactics or not techniques:
            raise SourceError("MITRE ATT&CK", "the bundle held no tactics or techniques.")
    return AttackCatalog(
        source_url=ATTACK_URL, not_modified=body.not_modified, fetched_at=utcnow(), state=body.state, version=version,
        tactics=tactics, techniques=techniques,
    )  # fmt: skip
