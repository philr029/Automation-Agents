"""Knowledge base extras, threat intelligence and Microsoft security."""
import json
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from pydantic import Field

from ..auth import C, Reader, Writer, needs
from ..automation import enqueue
from ..db import many, one, system_tx
from ..resources import In, Short

router = APIRouter(tags=["knowledge"])
Owner = needs("org.admin")


@router.get("/kb/search")
async def kb_search(ctx: Reader, q: Annotated[str, Query(max_length=200)] = "", tag: str | None = None, kind: str | None = None, folder: UUID | None = None, bookmarked: bool = False):
    return {"items": await many(ctx.conn, """select id, title, kind, tags, bookmarked, folder_id, updated_at, version, is_demo,
            case when %(q)s<>'' then ts_headline('english', left(body,20000), websearch_to_tsquery('english',%(q)s), 'MaxWords=24, MinWords=10, StartSel=«, StopSel=»') else left(regexp_replace(body,'[#*`>\\[\\]]','','g'),160) end excerpt
        from kb_articles where org_id=%(o)s and (%(q)s='' or search @@ websearch_to_tsquery('english',%(q)s) or strpos(lower(title), lower(%(q)s))>0) and (%(t)s::text is null or %(t)s = any(tags)) and (%(k)s::text is null or kind=%(k)s)
          and (%(f)s::uuid is null or folder_id=%(f)s) and (not %(b)s or bookmarked)
        order by case when %(q)s<>'' then ts_rank(search, websearch_to_tsquery('english',%(q)s)) else 0 end desc, updated_at desc limit 300""", {"q": q.strip(), "o": ctx.org_id, "t": tag, "k": kind, "f": folder, "b": bookmarked}),
            "tags": await many(ctx.conn, "select t tag, count(*) n from kb_articles, unnest(tags) t where org_id=%s group by 1 order by 2 desc, 1 limit 100", [ctx.org_id])}


@router.get("/kb/articles/{id}/context")
async def kb_context(ctx: Reader, id: UUID):
    a = await one(ctx.conn, "select title, body from kb_articles where id=%s and org_id=%s", [id, ctx.org_id])
    if not a: raise HTTPException(404, "Article not found")
    return {"backlinks": await many(ctx.conn, "select a.id, a.title, a.kind from kb_links l join kb_articles a on a.id=l.from_id where l.to_id=%s order by a.title", [id]),
            "links": await many(ctx.conn, "select a.id, a.title, a.kind from kb_links l join kb_articles a on a.id=l.to_id where l.from_id=%s order by a.title", [id]),
            "versions": await many(ctx.conn, "select v.version, v.title, v.created_at, length(v.body) length, p.display_name author from kb_versions v left join profiles p on p.id=v.created_by where v.article_id=%s order by v.version desc", [id])}


@router.get("/kb/articles/{id}/versions/{version}")
async def kb_version(ctx: Reader, id: UUID, version: int):
    v = await one(ctx.conn, "select version, title, body, created_at from kb_versions where article_id=%s and version=%s and org_id=%s", [id, version, ctx.org_id])
    if not v: raise HTTPException(404, "Version not found")
    return v


class ImportArticles(In):
    class Doc(In): title: Short; body: Annotated[str, Field(max_length=500_000)]
    items: Annotated[list[Doc], Field(min_length=1, max_length=200)]; folder_id: UUID | None = None
@router.post("/kb/import", status_code=201)
async def kb_import(ctx: Writer, body: ImportArticles):
    for d in body.items: await ctx.conn.execute("insert into kb_articles (org_id, folder_id, title, body, kind) values (%s,%s,%s,%s,'note')", [ctx.org_id, body.folder_id, d.title, d.body])
    await ctx.audit("kb.imported", count=len(body.items)); return {"imported": len(body.items)}


@router.get("/kb/export")
async def kb_export(ctx: Reader): return {"items": await many(ctx.conn, "select a.title, a.body, a.kind, a.tags, a.source_url, f.name folder from kb_articles a left join kb_folders f on f.id=a.folder_id where a.org_id=%s order by a.title", [ctx.org_id])}


# --- Threat intelligence ---
@router.get("/intel/feeds")
async def feeds(ctx: C):
    return {"items": await many(ctx.conn, "select f.source, f.name, f.url, f.attribution, f.last_attempt_at, f.last_success_at, f.last_error, f.item_count, f.origin, coalesce(i.enabled,false) enabled from intel_feeds f left join integrations i on i.key='feed:'||f.source and i.org_id=%s order by array_position(array['cisa_kev','nvd','msrc','ncsc','attack'], f.source)", [ctx.org_id])}


class FeedIn(In): enabled: bool
@router.put("/intel/feeds/{source}")
async def set_feed(ctx: Owner, source: str, body: FeedIn):
    if not await one(ctx.conn, "select 1 from intel_feeds where source=%s", [source]): raise HTTPException(404, "Unknown feed")
    await ctx.conn.execute("insert into integrations (org_id, key, enabled) values (%s,%s,%s) on conflict (org_id, key) do update set enabled=excluded.enabled", [ctx.org_id, f"feed:{source}", body.enabled])
    if body.enabled:
        await enqueue(ctx.conn, ctx.org_id, "refresh_intel", {"source": source}, dedupe=f"feed:{source}", by=ctx.user_id)
        await ctx.conn.execute("update schedules set enabled=true where org_id=%s and kind='refresh_intel'", [ctx.org_id])
    await ctx.audit("feed.enabled" if body.enabled else "feed.disabled", "feed", source); return {"source": source, "enabled": body.enabled}


@router.post("/intel/feeds/{source}/refresh", status_code=202)
async def refresh_feed(ctx: C, source: str):
    ctx.require("automation.manage")
    if not await one(ctx.conn, "select 1 from integrations where org_id=%s and key=%s and enabled", [ctx.org_id, f"feed:{source}"]): raise HTTPException(409, "Enable this feed first")
    recent = await one(ctx.conn, "select 1 from intel_feeds where source=%s and last_attempt_at > now()-interval '5 minutes'", [source])
    if recent: raise HTTPException(429, "This feed was checked in the last five minutes")
    return {"job_id": await enqueue(ctx.conn, ctx.org_id, "refresh_intel", {"source": source}, dedupe=f"feed:{source}", by=ctx.user_id)}


@router.get("/intel/advisories")
async def advisories(ctx: C, q: Annotated[str, Query(max_length=200)] = "", source: str | None = None, vendor: str | None = None, severity: str | None = None, exploited: bool = False, mine: bool = False, days: Annotated[int | None, Query(ge=1, le=3650)] = None, offset: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=200)] = 50):
    where = """(%(q)s='' or a.external_id ilike %(q)s||'%%' or a.search @@ websearch_to_tsquery('simple',%(q)s)) and (%(s)s::text is null or a.source=%(s)s) and (%(v)s::text is null or lower(a.vendor)=lower(%(v)s)) and (%(sev)s::text is null or a.severity=any(string_to_array(%(sev)s,',')))
        and (not %(x)s or a.known_exploited) and (%(d)s::int is null or a.published_at > now()-make_interval(days=>%(d)s::int)) and (not %(m)s or exists (select 1 from watchlist_items w where w.org_id=%(o)s and ((w.kind='vendor' and lower(w.value)=lower(a.vendor)) or (w.kind='cve' and lower(w.value)=lower(a.external_id))
          or (w.kind='product' and lower(array_to_string(a.products,' ')) like '%%'||lower(w.value)||'%%') or (w.kind='keyword' and strpos(lower(a.title||' '||coalesce(a.summary,'')), lower(w.value))>0)))
          or exists (select 1 from software_inventory i where i.org_id=%(o)s and length(i.name)>2 and strpos(lower(a.title||' '||coalesce(a.vendor,'')||' '||array_to_string(a.products,' ')), lower(i.name))>0))"""
    p = {"q": q.strip(), "s": source, "v": vendor, "sev": severity, "x": exploited, "m": mine, "d": days, "o": ctx.org_id, "lim": limit, "off": offset}
    return {"total": (await one(ctx.conn, f"select count(*) n from advisories a where {where}", p))["n"],  # noqa: S608 - fixed text
            "items": await many(ctx.conn, f"select a.id, a.source, a.external_id, a.title, a.severity, a.cvss_score, a.vendor, a.products[1:6] products, a.published_at, a.known_exploited, a.due_on, a.url, s.id saved_id, s.status saved_status from advisories a left join saved_advisories s on s.advisory_id=a.id and s.org_id=%(o)s where {where} order by a.published_at desc nulls last, a.external_id desc limit %(lim)s offset %(off)s", p)}  # noqa: S608


@router.get("/intel/advisories/{id}")
async def advisory(ctx: C, id: UUID):
    a = await one(ctx.conn, "select a.*, f.name source_name, f.attribution, f.last_success_at, s.id saved_id, s.status saved_status, s.notes saved_notes from advisories a join intel_feeds f on f.source=a.source left join saved_advisories s on s.advisory_id=a.id and s.org_id=%s where a.id=%s", [ctx.org_id, id])
    if not a: raise HTTPException(404, "Advisory not found")
    from ..intel_sync import matches_inventory
    a.pop("search"); a["matches"] = matches_inventory(a, await many(ctx.conn, "select name, vendor from software_inventory where org_id=%s", [ctx.org_id]))
    a["related"] = await many(ctx.conn, "select id, source, external_id, title from advisories where external_id=%s and id<>%s", [a["external_id"], id])
    return a


@router.get("/intel/vendors")
async def vendors(ctx: C): return {"items": await many(ctx.conn, "select vendor, count(*) n from advisories where vendor is not null group by 1 order by 2 desc limit 60")}


@router.get("/intel/attack")
async def attack(ctx: C):
    return {"items": await many(ctx.conn, "select t.id, t.name, t.tactics, t.is_subtechnique, t.url, c.id coverage_id, coalesce(c.level,0) level from attack_techniques t left join attack_coverage c on c.technique_id=t.id and c.org_id=%s order by t.id", [ctx.org_id]),
            "alerts": await many(ctx.conn, "select m technique, count(*) n from alerts, jsonb_array_elements_text(mitre) m where org_id=%s group by 1", [ctx.org_id])}


@router.get("/intel/attack/{id}")
async def technique(ctx: C, id: str):
    t = await one(ctx.conn, "select t.*, c.id coverage_id, coalesce(c.level,0) level, c.notes from attack_techniques t left join attack_coverage c on c.technique_id=t.id and c.org_id=%s where t.id=%s", [ctx.org_id, id])
    if not t: raise HTTPException(404, "Technique not found")
    return t


# --- Microsoft security ---
@router.get("/microsoft/permissions")
async def permissions(ctx: C):
    from ..engines.msft import GRAPH_PERMISSIONS
    return {"items": GRAPH_PERMISSIONS, "connected": False}


@router.get("/microsoft/snapshots")
async def snapshots(ctx: Reader): return {"items": await many(ctx.conn, "select id, label, origin, is_demo, created_at, jsonb_array_length(data->'findings') findings from msft_snapshots where org_id=%s order by created_at desc", [ctx.org_id])}


@router.get("/microsoft/snapshots/{id}")
async def snapshot(ctx: Reader, id: UUID):
    s = await one(ctx.conn, "select * from msft_snapshots where id=%s and org_id=%s", [id, ctx.org_id])
    if not s: raise HTTPException(404, "Snapshot not found")
    return s


@router.delete("/microsoft/snapshots/{id}", status_code=204)
async def drop_snapshot(ctx: Writer, id: UUID):
    ctx.require("records.delete"); await ctx.conn.execute("delete from msft_snapshots where id=%s and org_id=%s", [id, ctx.org_id])


async def save_snapshot(ctx: C, label: str, origin: str, dash, demo: bool = False):
    data = dash.model_dump(mode="json")
    return await one(ctx.conn, "insert into msft_snapshots (org_id, label, origin, data, is_demo) values (%s,%s,%s,%s,%s) returning id, label, origin", [ctx.org_id, label, origin, json.dumps(data), demo])


@router.post("/microsoft/synthetic", status_code=201)
async def synthetic(ctx: Writer):
    import secrets
    from datetime import UTC, datetime

    from ..engines.msft import build_dashboard, synthetic_tenant
    now = datetime.now(UTC); t = synthetic_tenant(secrets.randbelow(9999) + 1, reference_time=now)
    return await save_snapshot(ctx, t.label, "synthetic", build_dashboard(t.reports, now=now, synthetic=True, label=t.label), True)


class ReportsIn(In): label: Short; file_ids: Annotated[list[UUID], Field(min_length=1, max_length=8)]
@router.post("/microsoft/import", status_code=201)
async def import_reports(ctx: Writer, body: ReportsIn):
    """Parses exports the user already has. Nothing contacts Microsoft."""
    import asyncio

    from ..engines.msft import build_dashboard, normalise_report_isolated
    from ..engines.sandbox import SandboxError
    from ..worker import _local_copy
    reports = {}
    for fid in body.file_ids:
        f = await one(ctx.conn, "select original_name from files where id=%s and org_id=%s and purpose='import'", [fid, ctx.org_id])
        if not f: raise HTTPException(404, "Upload not found")
        path = await _local_copy(ctx.org_id, fid)
        try: data, _ = await asyncio.to_thread(normalise_report_isolated, path)
        except SandboxError as e: raise HTTPException(422, f"{f['original_name']}: {e}") from None
        finally: path.unlink(missing_ok=True)
        if data.kind in reports: raise HTTPException(422, f"Two of these files are both {data.kind.replace('_', ' ')} reports. Import them separately.")
        reports[data.kind] = data
    row = await save_snapshot(ctx, body.label, "import", build_dashboard(reports, label=body.label))
    await ctx.audit("microsoft.imported", "msft_snapshots", row["id"], reports=sorted(reports)); return row


class FromFinding(In): finding: str
@router.post("/microsoft/snapshots/{id}/findings", status_code=201)
async def to_finding(ctx: Writer, id: UUID, body: FromFinding):
    s = await snapshot(ctx, id); f = next((x for x in s["data"]["findings"] if x["id"] == body.finding), None)
    if not f: raise HTTPException(404, "Item not found")
    sev = {"informational": "info", "none": "info", "unknown": "info"}.get(f["severity"], f["severity"]); affected = "\n".join(f"- {a}" for a in f["affected"][:50])
    return await one(ctx.conn, "insert into findings (org_id, title, description, recommendation, severity, category, source, is_demo) values (%s,%s,%s,%s,%s,'Microsoft 365','microsoft',%s) returning id", [ctx.org_id, f["title"], f"{f['description']}\n\nAffected ({f['affected_total']}):\n{affected}", f["recommendation"], sev, s["is_demo"]])


__all__ = ["router", "system_tx"]
