"""Engagement helpers, log imports, alerts, captures and evidence."""
from datetime import UTC, date, datetime
from typing import Annotated, Any
from uuid import UUID

import psycopg.errors
from fastapi import APIRouter, HTTPException, Query
from pydantic import Field

from ..auth import C, EvidenceManager, Reader, Writer
from ..automation import enqueue
from ..checklists import TEMPLATES
from ..db import many, one
from ..resources import FindingIn, In, Line, Long, Severity, Short, drop_files, friendly

router = APIRouter(tags=["investigate"])


async def own_file(ctx: C, id: UUID, purpose: str) -> dict[str, Any]:
    f = await one(ctx.conn, "select * from files where id=%s and org_id=%s", [id, ctx.org_id])
    if not f: raise HTTPException(404, "Upload not found")
    if f["purpose"] != purpose: raise HTTPException(422, "That file was uploaded for a different purpose")
    return f


# --- Engagements ---
@router.get("/checklist-templates")
async def checklist_templates(ctx: Reader): return {"items": [{"key": k, "name": n, "items": sum(len(x) for _, x in t)} for k, (n, t) in TEMPLATES.items()]}


class TemplateIn(In): template: str
@router.post("/engagements/{id}/checklist", status_code=201)
async def add_checklist(ctx: Writer, id: UUID, body: TemplateIn):
    if body.template not in TEMPLATES: raise HTTPException(422, "Unknown checklist")
    if not await one(ctx.conn, "select 1 from engagements where id=%s and org_id=%s", [id, ctx.org_id]): raise HTTPException(404, "Engagement not found")
    rows = [(p, t) for p, items in TEMPLATES[body.template][1] for t in items]
    async with ctx.conn.cursor() as cur:
        await cur.executemany("insert into checklist_items (org_id, engagement_id, phase, title, position) select %s,%s,%s,%s,%s where not exists (select 1 from checklist_items where engagement_id=%s and phase=%s and title=%s)", [[ctx.org_id, id, p, t, i, id, p, t] for i, (p, t) in enumerate(rows)])
        added = max(cur.rowcount, 0)
    await ctx.audit("checklist.added", "engagements", id, template=body.template)
    return {"added": added}


class ImportFindings(In): items: Annotated[list[FindingIn], Field(min_length=1, max_length=500)]
@router.post("/engagements/{id}/findings/import", status_code=201)
async def import_findings(ctx: Writer, id: UUID, body: ImportFindings):
    """Brings findings from an existing report into an engagement. The browser maps the CSV or JSON columns first."""
    from ..cvss import score
    if not await one(ctx.conn, "select 1 from engagements where id=%s and org_id=%s", [id, ctx.org_id]): raise HTTPException(404, "Engagement not found")
    for n, f in enumerate(body.items, 1):
        try: s = score(f.cvss_vector) if f.cvss_vector else None
        except ValueError as e: raise HTTPException(422, f"Row {n}: {e}") from None
        try:
            await ctx.conn.execute("""insert into findings (org_id, engagement_id, asset_id, title, description, impact, recommendation, reference_links, severity, cvss_vector, cvss_score, status, category, found_on, due_on, source)
                values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,coalesce(%s,current_date),%s,'import')""", [ctx.org_id, id, f.asset_id, f.title, f.description, f.impact, f.recommendation, f.reference_links, f.severity, f.cvss_vector, s, f.status, f.category, f.found_on, f.due_on])
        except psycopg.errors.Error as e: raise friendly(e) from None
    await ctx.audit("findings.imported", "engagements", id, count=len(body.items))
    return {"imported": len(body.items)}


class CvssIn(In): vector: Annotated[str, Field(max_length=200)]
@router.post("/cvss")
async def cvss(ctx: C, body: CvssIn):
    from ..cvss import score
    try: s = score(body.vector)
    except ValueError as e: raise HTTPException(422, str(e)) from None
    return {"score": s, "severity": "critical" if s >= 9 else "high" if s >= 7 else "medium" if s >= 4 else "low" if s > 0 else "info"}


# --- Logs and alerts ---
class LogImportIn(In):
    file_id: UUID; name: Short
    format: Annotated[str, Field(pattern="^(auto|windows_evtx|windows_xml|entra_signin|m365_audit|firewall|auth_log|web_access|endpoint|json|csv|syslog)$")] = "auto"


@router.get("/log-imports")
async def log_imports(ctx: Reader):
    return {"items": await many(ctx.conn, "select i.*, f.original_name file_name, f.size_bytes, (select count(*) from alerts a where a.import_id=i.id) alerts from log_imports i left join files f on f.id=i.file_id where i.org_id=%s order by i.created_at desc limit 200", [ctx.org_id])}


@router.post("/log-imports", status_code=202)
async def import_log(ctx: Writer, body: LogImportIn):
    await own_file(ctx, body.file_id, "log")
    row = await one(ctx.conn, "insert into log_imports (org_id, file_id, name, requested_format) values (%s,%s,%s,%s) returning *", [ctx.org_id, body.file_id, body.name, body.format])
    await enqueue(ctx.conn, ctx.org_id, "import_logs", {"import_id": row["id"]}, by=ctx.user_id); await ctx.audit("log.imported", "log_imports", row["id"])
    return row


@router.get("/log-imports/{id}")
async def log_import(ctx: Reader, id: UUID):
    row = await one(ctx.conn, "select i.*, f.original_name file_name, f.size_bytes, f.sha256 from log_imports i left join files f on f.id=i.file_id where i.id=%s and i.org_id=%s", [id, ctx.org_id])
    if not row: raise HTTPException(404, "Import not found")
    return row


@router.delete("/log-imports/{id}", status_code=204)
async def delete_import(ctx: Writer, id: UUID):
    ctx.require("records.delete")
    row = await one(ctx.conn, "delete from log_imports where id=%s and org_id=%s returning file_id", [id, ctx.org_id])
    if not row: raise HTTPException(404, "Import not found")
    await drop_files(ctx, "log_imports", id, row["file_id"])
    await ctx.audit("log.deleted", "log_imports", id)


@router.get("/log-events")
async def log_events(ctx: Reader, import_id: UUID, q: Annotated[str | None, Query(max_length=200)] = None, user: str | None = None, ip: str | None = None, outcome: str | None = None, category: str | None = None, offset: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=500)] = 100):
    where = "org_id=%(o)s and import_id=%(i)s and (%(u)s::text is null or username ilike %(u)s) and (%(ip)s::text is null or src_ip=%(ip)s or dst_ip=%(ip)s) and (%(oc)s::text is null or outcome=%(oc)s) and (%(c)s::text is null or category=%(c)s) and (%(q)s::text is null or strpos(lower(coalesce(raw,'')||' '||coalesce(message,'')), lower(%(q)s))>0)"
    p = {"o": ctx.org_id, "i": import_id, "u": user or None, "ip": ip or None, "oc": outcome or None, "c": category or None, "q": q or None, "lim": limit, "off": offset}
    return {"total": (await one(ctx.conn, f"select count(*) n from log_events where {where}", p))["n"], "items": await many(ctx.conn, f"select * from log_events where {where} order by ts nulls last, idx limit %(lim)s offset %(off)s", p)}  # noqa: S608 - fixed text


@router.get("/log-events/timeline")
async def timeline(ctx: Reader, import_id: UUID):
    span = await one(ctx.conn, "select min(ts) a, max(ts) b from log_events where import_id=%s and org_id=%s", [import_id, ctx.org_id])
    if not span["a"]: return {"bucket_seconds": 0, "items": []}
    size = max(60, int((span["b"] - span["a"]).total_seconds() / 60)); size = next((x for x in (60, 300, 900, 3600, 10800, 21600, 86400, 604800) if x >= size), 2592000)
    return {"bucket_seconds": size, "items": await many(ctx.conn, "select to_timestamp(floor(extract(epoch from ts)/%(s)s)*%(s)s) at, count(*) filter (where outcome='failure') failure, count(*) filter (where outcome is distinct from 'failure') other from log_events where import_id=%(i)s and org_id=%(o)s and ts is not null group by 1 order by 1", {"s": size, "i": import_id, "o": ctx.org_id})}


@router.get("/rules")
async def rules(ctx: Reader):
    from ..engines.detections import RULES
    return {"items": [r.model_dump() for r in RULES.values()]}


class EscalateIn(In): title: Short | None = None; severity: Severity | None = None; incident_id: UUID | None = None; note: Long | None = None
@router.post("/alerts/{id}/escalate", status_code=201)
async def escalate(ctx: Writer, id: UUID, body: EscalateIn):
    a = await one(ctx.conn, "select * from alerts where id=%s and org_id=%s for update", [id, ctx.org_id])
    if not a: raise HTTPException(404, "Alert not found")
    if a["incident_id"]: raise HTTPException(409, "This alert already belongs to an incident")
    iid = body.incident_id
    if iid and not await one(ctx.conn, "select 1 from incidents where id=%s and org_id=%s", [iid, ctx.org_id]): raise HTTPException(404, "Incident not found")
    if not iid:
        cat = {"auth": "identity", "account": "identity", "privilege": "identity", "mail": "identity", "admin": "policy", "control": "policy", "dns": "network", "network": "network"}.get(a["rule_id"].split(".")[0], "other")
        iid = (await one(ctx.conn, "insert into incidents (org_id, title, description, category, severity, priority, detected_at, is_demo) values (%s,%s,%s,%s,%s,%s,coalesce(%s,now()),%s) returning id",
                         [ctx.org_id, body.title or a["title"], a["summary"], cat, body.severity or a["severity"], {"critical": "p1", "high": "p2", "medium": "p3"}.get(body.severity or a["severity"], "p4"), a["first_seen"], a["is_demo"]]))["id"]
    await ctx.conn.execute("insert into incident_events (org_id, incident_id, occurred_at, kind, title, detail, source, is_demo) values (%s,%s,coalesce(%s,now()),'alert',%s,%s,%s,%s)", [ctx.org_id, iid, a["first_seen"], a["title"], f"{a['summary']}\n\nConfidence: {a['confidence']}. {a['confidence_reason']}", f"Detection rule {a['rule_id']}", a["is_demo"]])
    await ctx.conn.execute("update alerts set status='escalated', incident_id=%s, triage_note=coalesce(%s,triage_note), triaged_at=now() where id=%s", [iid, body.note, id])
    await ctx.audit("alert.escalated", "alerts", id, incident=str(iid))
    return {"incident_id": iid}


# --- Captures ---
class CaptureNew(In): file_id: UUID; name: Short; description: Long | None = None
@router.post("/captures", status_code=202)
async def add_capture(ctx: Writer, body: CaptureNew):
    f = await own_file(ctx, body.file_id, "capture")
    if not f["original_name"].lower().endswith((".pcap", ".pcapng", ".cap")): raise HTTPException(422, "Upload a .pcap, .pcapng or .cap file")
    row = await one(ctx.conn, "insert into captures (org_id, file_id, name, description) values (%s,%s,%s,%s) returning id, name, status, created_at", [ctx.org_id, body.file_id, body.name, body.description])
    await enqueue(ctx.conn, ctx.org_id, "analyse_capture", {"capture_id": row["id"]}, by=ctx.user_id); await ctx.audit("capture.imported", "captures", row["id"])
    return row


@router.post("/captures/{id}/evidence", status_code=201)
async def capture_evidence(ctx: EvidenceManager, id: UUID, body: "EvidenceNew"):
    cap = await one(ctx.conn, "select file_id from captures where id=%s and org_id=%s", [id, ctx.org_id])
    if not cap: raise HTTPException(404, "Capture not found")
    body.file_id = cap["file_id"]
    return await register(ctx, body, None)


# --- Evidence ---
class EvidenceNew(In):
    title: Short; description: Long | None = None; file_id: UUID | None = None; case_id: UUID | None = None; incident_id: UUID | None = None; engagement_id: UUID | None = None; finding_id: UUID | None = None
    parent_id: UUID | None = None; collected_at: datetime | None = None; collected_by: Line | None = None; source_location: Line | None = None; retention_until: date | None = None; legal_hold: bool = False
    expected_sha256: Annotated[str, Field(pattern="^[0-9a-fA-F]{64}$")] | None = None


async def register(ctx: C, b: EvidenceNew, purpose: str | None = "evidence") -> dict[str, Any]:
    f = None
    if b.file_id:
        f = await own_file(ctx, b.file_id, purpose) if purpose else await one(ctx.conn, "select * from files where id=%s and org_id=%s", [b.file_id, ctx.org_id])
        if not f: raise HTTPException(404, "Upload not found")
        if await one(ctx.conn, "select 1 from evidence where file_id=%s", [b.file_id]): raise HTTPException(409, "That file is already registered as evidence")
        if b.expected_sha256 and b.expected_sha256.lower() != f["sha256"]: raise HTTPException(409, "The uploaded file’s SHA-256 does not match the hash you gave. Check the source before registering it.")
    parent = None
    if b.parent_id:
        parent = await one(ctx.conn, "select id, sha256 from evidence where id=%s and org_id=%s", [b.parent_id, ctx.org_id])
        if not parent: raise HTTPException(404, "Original evidence not found")
    try:
        row = await one(ctx.conn, """insert into evidence (org_id, title, description, file_id, sha256, case_id, incident_id, engagement_id, finding_id, kind, parent_id, collected_at, collected_by, source_location, retention_until, legal_hold)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,coalesce(%s,now()),%s,%s,%s,%s) returning *""", [ctx.org_id, b.title, b.description, b.file_id, f["sha256"] if f else None, b.case_id, b.incident_id, b.engagement_id, b.finding_id, "derived" if parent else "original", b.parent_id, b.collected_at, b.collected_by, b.source_location, b.retention_until, b.legal_hold])
        if b.collected_by: await ctx.conn.execute("insert into custody_events (org_id, evidence_id, action, to_party, reason, occurred_at) values (%s,%s,'collected',%s,%s,coalesce(%s,now()))", [ctx.org_id, row["id"], b.collected_by, b.source_location, b.collected_at])
        await ctx.conn.execute("insert into custody_events (org_id, evidence_id, action, to_party, reason, sha256) values (%s,%s,'registered',%s,%s,%s)", [ctx.org_id, row["id"], "BLACKFORGE evidence store" if f else None, "Hash recorded at upload" if f else "Registered without a stored file", row["sha256"]])
        if parent: await ctx.conn.execute("insert into evidence_links (org_id, evidence_id, related_id, relationship) values (%s,%s,%s,'derived_from')", [ctx.org_id, row["id"], b.parent_id])
    except psycopg.errors.Error as e: raise friendly(e) from None
    await ctx.audit("evidence.registered", "evidence", row["id"], sha256=row["sha256"])
    return row


@router.post("/evidence", status_code=201)
async def add_evidence(ctx: EvidenceManager, body: EvidenceNew): return await register(ctx, body)


@router.post("/evidence/{id}/verify")
async def verify(ctx: EvidenceManager, id: UUID):
    from ..worker import JobError, verify_one
    e = await one(ctx.conn, "select * from evidence where id=%s and org_id=%s", [id, ctx.org_id])
    if not e: raise HTTPException(404, "Evidence not found")
    if not e["file_id"]: raise HTTPException(409, "This item has no stored file to verify")
    try: ok = await verify_one(ctx.org_id, e, ctx.user_id, "Manual check")
    except JobError as x: raise HTTPException(409, str(x)) from None
    await ctx.audit("evidence.verified", "evidence", id, ok=ok)
    return {"ok": ok, "sha256": e["sha256"], "verified_at": datetime.now(UTC)}


@router.get("/evidence/{id}/custody")
async def custody(ctx: Reader, id: UUID):
    return {"items": await many(ctx.conn, "select c.*, p.display_name actor from custody_events c left join profiles p on p.id=c.actor_id where c.evidence_id=%s and c.org_id=%s order by c.id", [id, ctx.org_id])}


class CustodyIn(In):
    action: Annotated[str, Field(pattern="^(transferred|accessed|analysed|returned)$")]; from_party: Line | None = None; to_party: Line | None = None; reason: Short; occurred_at: datetime | None = None
@router.post("/evidence/{id}/custody", status_code=201)
async def add_custody(ctx: EvidenceManager, id: UUID, body: CustodyIn):
    if body.action == "transferred" and not (body.from_party and body.to_party): raise HTTPException(422, "A transfer needs both the person handing over and the person receiving")
    if body.occurred_at and body.occurred_at > datetime.now(UTC): raise HTTPException(422, "Custody events cannot be in the future")
    if not await one(ctx.conn, "select 1 from evidence where id=%s and org_id=%s", [id, ctx.org_id]): raise HTTPException(404, "Evidence not found")
    return await one(ctx.conn, "insert into custody_events (org_id, evidence_id, action, from_party, to_party, reason, occurred_at) values (%s,%s,%s,%s,%s,%s,coalesce(%s,now())) returning *", [ctx.org_id, id, body.action, body.from_party, body.to_party, body.reason, body.occurred_at])


class DisposeIn(In): reason: Short; confirm: str
@router.post("/evidence/{id}/dispose")
async def dispose(ctx: EvidenceManager, id: UUID, body: DisposeIn):
    """Deletes the stored file but keeps the record, its hash and its custody history."""
    from ..storage import storage
    e = await one(ctx.conn, "select e.*, f.storage_key from evidence e left join files f on f.id=e.file_id where e.id=%s and e.org_id=%s", [id, ctx.org_id])
    if not e: raise HTTPException(404, "Evidence not found")
    if body.confirm != e["reference"]: raise HTTPException(422, f"Type {e['reference']} to confirm")
    if await one(ctx.conn, "select 1 from cases where id=%s and legal_hold", [e["case_id"]]): raise HTTPException(409, "The case is under legal hold")
    if await one(ctx.conn, "select 1 from cases where id=%s and retention_until > current_date", [e["case_id"]]): raise HTTPException(409, "The case must be kept until its retention date")
    try: await ctx.conn.execute("update evidence set status='disposed', file_id=null where id=%s", [id])
    except psycopg.errors.Error as x: raise friendly(x) from None
    await ctx.conn.execute("insert into custody_events (org_id, evidence_id, action, reason, sha256) values (%s,%s,'disposed',%s,%s)", [ctx.org_id, id, body.reason, e["sha256"]])
    if e["storage_key"] and not await one(ctx.conn, "select 1 from captures where file_id=%s", [e["file_id"]]):
        await ctx.conn.execute("delete from files where id=%s", [e["file_id"]]); await storage().delete(e["storage_key"])
    await ctx.audit("evidence.disposed", "evidence", id, reason=body.reason)
    return {"id": id, "status": "disposed"}


@router.get("/evidence/{id}/links")
async def links(ctx: Reader, id: UUID):
    return {"items": await many(ctx.conn, """select l.id, l.relationship, l.notes, (l.evidence_id=%(i)s) outgoing, e.id other_id, e.reference, e.title from evidence_links l join evidence e on e.id = case when l.evidence_id=%(i)s then l.related_id else l.evidence_id end
        where l.org_id=%(o)s and %(i)s in (l.evidence_id, l.related_id) order by l.created_at""", {"i": id, "o": ctx.org_id})}


@router.get("/entity-map")
async def entity_map(ctx: Reader):
    """Accounts, addresses and hosts that alerts have in common."""
    nodes: dict[str, dict[str, Any]] = {}; edges = []
    for a in await many(ctx.conn, "select id, title, severity, entities from alerts where org_id=%s and status<>'dismissed' order by last_seen desc nulls last limit 120", [ctx.org_id]):
        aid = f"alert:{a['id']}"; nodes[aid] = {"id": aid, "label": a["title"], "kind": "alert", "severity": a["severity"], "href": f"/soc/alerts/{a['id']}"}
        for kind, values in (a["entities"] or {}).items():
            for v in (values if isinstance(values, list) else [values])[:12]:
                if v is None: continue
                k = f"{kind}:{v}"; nodes.setdefault(k, {"id": k, "label": str(v), "kind": kind}); edges.append({"from": aid, "to": k})
    return {"nodes": list(nodes.values()), "edges": edges}


