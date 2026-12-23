"""Fetches enabled public feeds and stores them. Nothing about the user is sent: requests are plain downloads."""
import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

from .automation import run_workflows
from .config import settings
from .db import many, one, system_tx

DEFAULT_WINDOW = timedelta(days=7)


async def enabled(org: str) -> list[str]:
    async with system_tx() as c:
        return [r["key"].removeprefix("feed:") for r in await many(c, "select key from integrations where org_id=%s and enabled and key like 'feed:%%'", [org])]


def fetch(source: str, state: Any, since: datetime | None) -> Any:
    from .engines import intel
    with intel.make_client() as client:
        if source == "cisa_kev": return intel.fetch_kev(client, state)
        if source == "ncsc": return intel.fetch_ncsc(client, state)
        if source == "attack": return intel.fetch_attack(client, state)
        if source == "nvd":
            key = settings().nvd_api_key
            start = max(since or datetime.now(UTC) - DEFAULT_WINDOW, datetime.now(UTC) - timedelta(days=30))
            return intel.fetch_nvd(client, modified_since=start, page_size=2000, max_pages=5, api_key=key.get_secret_value() if key else None)
        if source == "msrc":
            index = intel.fetch_msrc(client, None, state)
            if index.not_modified: return index
            latest = max((a for a in index.advisories if a.published), key=lambda a: a.published, default=None)
            if not latest: return index
            full = intel.fetch_msrc(client, latest.external_id); full.state = index.state
            return full
    raise ValueError(source)


UPSERT = """insert into advisories (source, external_id, title, summary, severity, cvss_score, cvss_vector, vendor, products, published_at, modified_at, known_exploited, due_on, remediation, patch_available, reference_urls, url)
  values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict (source, external_id) do update set title=excluded.title, summary=excluded.summary, severity=excluded.severity, cvss_score=excluded.cvss_score,
  cvss_vector=excluded.cvss_vector, vendor=excluded.vendor, products=excluded.products, published_at=excluded.published_at, modified_at=excluded.modified_at, known_exploited=excluded.known_exploited, due_on=excluded.due_on,
  remediation=excluded.remediation, patch_available=excluded.patch_available, reference_urls=excluded.reference_urls, url=excluded.url, fetched_at=now()"""


def row(a: Any) -> list[Any]:
    sev = a.severity if a.severity in ("critical", "high", "medium", "low") else "info" if a.severity == "none" else None
    return [a.source, a.external_id, a.title, a.summary, sev, a.cvss_score, a.cvss_vector, a.vendor, a.products[:200], a.published, a.modified, bool(a.known_exploited), a.due_date, a.remediation, a.patch_available, a.references[:50], a.url]


async def sync(source: str) -> dict[str, Any]:
    """Refreshes one shared feed. Returns the advisories not seen before."""
    from .engines.intel import FetchState, SourceError
    async with system_tx() as c: feed = await one(c, "update intel_feeds set last_attempt_at=now() where source=%s returning *", [source])
    state = FetchState(url=feed["origin"], etag=feed["etag"], last_modified=feed["last_modified"]) if feed["etag"] or feed["last_modified"] else None
    try: r = await asyncio.to_thread(fetch, source, state, feed["last_success_at"])
    except SourceError as e:
        async with system_tx() as c: await c.execute("update intel_feeds set last_error=%s where source=%s", [str(e), source])
        return {"error": str(e), "new": []}
    new: list[dict[str, Any]] = []
    async with system_tx() as c:
        await c.execute("select set_config('statement_timeout','120000',true)")
        if source == "attack":
            if not r.not_modified:
                names = {t.short_name: t.name for t in r.tactics}
                async with c.cursor() as cur:
                    await cur.executemany("""insert into attack_techniques values (%s,%s,%s,%s,%s,%s,%s) on conflict (id) do update set name=excluded.name, tactics=excluded.tactics, description=excluded.description, platforms=excluded.platforms, is_subtechnique=excluded.is_subtechnique, url=excluded.url""",
                                          [[t.id, t.name, [names.get(x, x) for x in t.tactics], t.description, t.platforms, t.is_subtechnique, t.url] for t in r.techniques])
            count = (await one(c, "select count(*) n from attack_techniques"))["n"]
        else:
            first = not (await one(c, "select exists (select 1 from advisories where source=%s) x", [source]))["x"]
            known = {x["external_id"] for x in await many(c, "select external_id from advisories where source=%s and external_id = any(%s)", [source, [a.external_id for a in r.advisories]])}
            async with c.cursor() as cur: await cur.executemany(UPSERT, [row(a) for a in r.advisories])
            fresh = [a.external_id for a in r.advisories if a.external_id not in known]
            # The first download is a back catalogue, not news, so only recent items raise notifications.
            new = await many(c, "select * from advisories where source=%s and external_id = any(%s) and (not %s or published_at > now()-interval '7 days')", [source, fresh, first])
            count = (await one(c, "select count(*) n from advisories where source=%s", [source]))["n"]
        await c.execute("update intel_feeds set last_success_at=now(), last_error=null, item_count=%s, etag=%s, last_modified=%s, origin=%s where source=%s", [count, r.state.etag, r.state.last_modified, r.state.url, source])
    return {"error": None, "new": new, "count": count}


def matches_inventory(a: dict[str, Any], software: list[dict[str, Any]]) -> list[str]:
    """Name matching only. Versions are not compared, so a match means "check this", not "you are vulnerable"."""
    hay = " ".join([a["title"], a["vendor"] or "", *a["products"]]).lower()
    return [s["name"] for s in software if len(s["name"]) > 2 and s["name"].lower() in hay and (not s["vendor"] or s["vendor"].lower() in hay or not a["vendor"])]


def watched(a: dict[str, Any], items: list[dict[str, Any]]) -> list[str]:
    out = []
    for w in items:
        v = w["value"].lower()
        if (w["kind"] == "vendor" and v == (a["vendor"] or "").lower()) or (w["kind"] == "product" and any(v in p.lower() for p in a["products"])) or (w["kind"] == "cve" and v == a["external_id"].lower()) or (w["kind"] == "keyword" and v in f"{a['title']} {a['summary']}".lower()): out.append(w["value"])
    return out


async def refresh(job: dict[str, Any]) -> dict[str, Any]:
    from .worker import JobError
    org = str(job["org_id"]); on = await enabled(org); wanted = [job["payload"]["source"]] if job["payload"].get("source") else on
    if not wanted: return {"skipped": "No feeds are enabled"}
    out: dict[str, Any] = {}
    for source in wanted:
        if source not in on: raise JobError(f"The {source} feed is not enabled", final=True)
        r = await sync(source); out[source] = r["error"] or f"{len(r['new'])} new"
        async with system_tx() as c:
            # Every organisation that follows this feed hears about it, whoever triggered the download.
            for o in await many(c, "select org_id::text o from integrations where key=%s and enabled", [f"feed:{source}"]) if r["new"] else []:
                software = await many(c, "select name, vendor from software_inventory where org_id=%s", [o["o"]]); items = await many(c, "select kind, value from watchlist_items where org_id=%s", [o["o"]])
                for a in r["new"][:500]:
                    inv, watch = matches_inventory(a, software), watched(a, items)
                    await run_workflows(c, o["o"], "advisory.new", {"id": str(a["id"]), "title": f"{a['external_id']}: {a['title']}"[:300], "vendor": a["vendor"], "severity": a["severity"], "known_exploited": str(a["known_exploited"]).lower(), "source": source,
                                                                  "matches_inventory": str(bool(inv)).lower(), "matches_watchlist": str(bool(watch)).lower()}, f"/intel/{a['id']}")
    if all("new" not in str(v) for v in out.values()): raise JobError("; ".join(map(str, out.values())))
    return out
