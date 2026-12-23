"""Background worker. Postgres is the queue (FOR UPDATE SKIP LOCKED), so no Redis is needed."""
import asyncio
import json
import logging
import os
import secrets
import smtplib
import socket
import tempfile
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

from .automation import JOB_KINDS, enqueue, next_run, notify, run_workflows
from .config import settings
from .db import close_pool, many, one, open_pool, system_tx
from .storage import new_key, storage

log = logging.getLogger("blackforge.worker")
NAME = f"{socket.gethostname()}:{os.getpid()}:{secrets.token_hex(3)}"
LEASE = 300  # seconds before another worker may take over a job


class JobError(Exception):
    """A failure with a message that is safe to show. `final` skips retries."""
    def __init__(self, message: str, final: bool = False): super().__init__(message); self.final = final


async def store(c, org: str, data: bytes, name: str, mime: str, purpose: str, by: str | None, **link: Any) -> str:
    import hashlib
    with tempfile.NamedTemporaryFile(prefix="bf-") as f:
        f.write(data); f.flush(); key = new_key(org); await storage().put(key, Path(f.name))
    row = await one(c, "insert into files (org_id, created_by, storage_key, original_name, mime, size_bytes, sha256, purpose, entity_type, entity_id) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id::text",
                    [org, by, key, name, mime, len(data), hashlib.sha256(data).hexdigest(), purpose, link.get("entity_type"), link.get("entity_id")])
    return row["id"]


async def _local_copy(org: str, file_id: Any) -> Path:
    async with system_tx() as c: f = await one(c, "select storage_key, sha256 from files where id=%s and org_id=%s", [file_id, org])
    if not f: raise JobError("The uploaded file is no longer stored", final=True)
    fd, name = tempfile.mkstemp(prefix="bf-"); os.close(fd)
    try: await storage().fetch(f["storage_key"], Path(name))
    except Exception: Path(name).unlink(missing_ok=True); raise JobError("The stored file could not be read") from None
    return Path(name)


async def import_logs(job: dict[str, Any]) -> dict[str, Any]:
    from .engines.detections import RULES, run_detections
    from .engines.logs import parse_log_isolated
    from .engines.sandbox import SandboxError
    org, iid = str(job["org_id"]), job["payload"]["import_id"]
    async with system_tx() as c:
        imp = await one(c, "update log_imports set status='running', error=null where id=%s and org_id=%s returning *", [iid, org])
    if not imp: raise JobError("The import was deleted", final=True)
    path = await _local_copy(org, imp["file_id"])
    try:
        fmt = None if imp["requested_format"] == "auto" else imp["requested_format"]
        result, isolation = await asyncio.to_thread(parse_log_isolated, path, format=fmt, cpu_seconds=60, wall_seconds=120, memory_mb=1024, max_output_bytes=256 * 1024 * 1024)
    except SandboxError as e: raise JobError(str(e), final=True) from None
    finally: path.unlink(missing_ok=True)
    found = await asyncio.to_thread(run_detections, result.events)
    from collections import Counter
    count = lambda k: dict(Counter(getattr(e, k) or "none" for e in result.events).most_common(12))  # noqa: E731
    stats = {"parsed": result.parsed, "skipped": result.skipped, "total_lines": result.total_lines, "isolation": isolation, "category": count("category"), "outcome": count("outcome"), "user": count("user"), "src_ip": count("src_ip")}
    async with system_tx(str(job["created_by"]) if job["created_by"] else None) as c:
        await c.execute("delete from log_events where import_id=%s", [iid]); await c.execute("delete from alerts where import_id=%s and status='new'", [iid])
        async with c.cursor().copy("copy log_events (org_id, import_id, idx, ts, source, category, action, outcome, username, src_ip, dst_ip, host, country, app, event_code, message, raw) from stdin") as cp:
            for i, e in enumerate(result.events): await cp.write_row([org, iid, i, e.ts, e.source, e.category, e.action, e.outcome, e.user, e.src_ip, e.dst_ip, e.host, e.country, e.app, e.event_code, e.message, e.raw])
        for d in found:
            sev = "info" if d.severity == "informational" else d.severity; rule = RULES[d.rule_id]
            row = await one(c, """insert into alerts (org_id, created_by, import_id, rule_id, title, severity, confidence, confidence_reason, summary, evidence, entities, mitre, first_seen, last_seen, is_demo)
                values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id::text""",
                            [org, job["created_by"], iid, d.rule_id, d.title, sev, d.confidence, d.confidence_reason, d.summary, json.dumps([x.model_dump(mode="json") for x in d.evidence]), json.dumps(d.entities), json.dumps(rule.mitre), d.first_seen, d.last_seen, imp["is_demo"]])
            if not imp["is_demo"]: await run_workflows(c, org, "alert.created", {"title": d.title, "severity": sev, "confidence": d.confidence, "rule_id": d.rule_id}, f"/soc/alerts/{row['id']}")
        await c.execute("update log_imports set status='complete', format=%s, event_count=%s, stats=%s, warnings=%s where id=%s", [result.format, len(result.events), json.dumps(stats), json.dumps(result.warnings), iid])
        if found and not imp["is_demo"]: await notify(c, org, "alert", f"{len(found)} alert{'s' if len(found) != 1 else ''} from {imp['name']}", "Review the evidence before drawing conclusions.", "/soc")
    return {"events": len(result.events), "alerts": len(found)}


async def analyse_capture(job: dict[str, Any]) -> dict[str, Any]:
    from .engines.pcap import summarise_pcap_isolated
    from .engines.sandbox import SandboxError
    org, cid = str(job["org_id"]), job["payload"]["capture_id"]
    async with system_tx() as c: cap = await one(c, "update captures set status='running', error=null where id=%s and org_id=%s returning *", [cid, org])
    if not cap: raise JobError("The capture was deleted", final=True)
    path = await _local_copy(org, cap["file_id"])
    try: s, isolation = await asyncio.to_thread(summarise_pcap_isolated, path, memory_mb=1024, max_output_bytes=64 * 1024 * 1024)
    except SandboxError as e: raise JobError(str(e), final=True) from None
    finally: path.unlink(missing_ok=True)
    data = s.model_dump(mode="json"); packets = data.pop("index"); data["isolation"] = isolation
    async with system_tx() as c: await c.execute("update captures set status='complete', summary=%s, packets=%s where id=%s", [json.dumps(data), json.dumps(packets), cid])
    return {"packets": s.packets}


async def generate_report(job: dict[str, Any]) -> dict[str, Any]:
    from .reports import RENDERERS, build
    org, rid = str(job["org_id"]), job["payload"]["report_id"]; user = str(job["created_by"]) if job["created_by"] else None
    async with system_tx() as c:
        rep = await one(c, "update reports set status='running', error=null where id=%s and org_id=%s returning *", [rid, org])
        if not rep: raise JobError("The report was deleted", final=True)
        try: model = await build(c, org, rep["template"], rep["parameters"], rep["title"], user)
        except ValueError as e: raise JobError(str(e), final=True) from None
    render, mime = RENDERERS[rep["format"]]; data = await asyncio.to_thread(render, model)
    async with system_tx(user) as c:
        fid = await store(c, org, data, f"{rep['title'][:120]}.{rep['format']}".replace("/", "-"), mime, "report", user, entity_type="report", entity_id=rid)
        await c.execute("update reports set status='complete', file_id=%s where id=%s", [fid, rid])
        await notify(c, org, "report", f"Report ready: {rep['title']}", None, "/reports", user)
    return {"bytes": len(data)}


async def scheduled_report(job: dict[str, Any]) -> dict[str, Any]:
    from .reports import TEMPLATES
    org, p = str(job["org_id"]), job["payload"]; template = p.get("template", "monthly_summary")
    if template not in TEMPLATES or TEMPLATES[template]["needs"] or (template == "learning" and not job["created_by"]): raise JobError("That report cannot be scheduled", final=True)
    fmt = p.get("format", "pdf"); fmt = fmt if fmt in ("pdf", "docx", "csv", "json") else "pdf"
    async with system_tx() as c:
        row = await one(c, "insert into reports (org_id, created_by, title, template, format) values (%s,%s,%s,%s,%s) returning id::text", [org, job["created_by"], f"{TEMPLATES[template]['name']}, {datetime.now(UTC):%d %B %Y}", template, fmt])
        await enqueue(c, org, "generate_report", {"report_id": row["id"]}, by=job["created_by"])
    return {"report_id": row["id"]}


async def daily_summary(job: dict[str, Any]) -> dict[str, Any]:
    org = str(job["org_id"])
    async with system_tx() as c:
        s = await one(c, """select (select count(*) from alerts where org_id=%(o)s and status='new') alerts, (select count(*) from incidents where org_id=%(o)s and status not in ('resolved','closed')) incidents,
            (select count(*) from tasks where org_id=%(o)s and status<>'done' and due_on <= current_date) due, (select count(*) from findings where org_id=%(o)s and status in ('open','in_progress') and due_on < current_date) overdue""", {"o": org})
        body = f"{s['alerts']} alerts to triage, {s['incidents']} open incidents, {s['due']} tasks due and {s['overdue']} overdue findings."
        await notify(c, org, "summary", "Daily security summary", body, "/"); await _email(c, org, "daily_summary", "BLACKFORGE daily summary", body)
    return dict(s)


async def weekly_learning(job: dict[str, Any]) -> dict[str, Any]:
    org = str(job["org_id"]); n = 0
    async with system_tx() as c:
        for m in await many(c, "select user_id::text u from memberships where org_id=%s", [org]):
            s = await one(c, """select (select coalesce(sum(minutes),0) from study_sessions where user_id=%(u)s and not planned and studied_on > current_date-7) minutes, (select count(*) from lesson_progress where user_id=%(u)s and completed_at > now()-interval '7 days') lessons,
                (select coalesce(sum(amount),0) from xp_events where user_id=%(u)s and created_at > now()-interval '7 days') xp, (select count(*) from flashcard_reviews where user_id=%(u)s and due_on <= current_date) cards""", {"u": m["u"]})
            await notify(c, org, "learning", "Your week of study", f"{s['lessons']} lessons, {s['minutes']} minutes and {s['xp']} XP. {s['cards']} flashcards are due.", "/academy", m["u"]); n += 1
    return {"people": n}


async def retention_review(job: dict[str, Any]) -> dict[str, Any]:
    org = str(job["org_id"])
    async with system_tx() as c:
        rows = await many(c, "select reference from evidence where org_id=%s and status<>'disposed' and not legal_hold and retention_until < current_date order by reference", [org])
        if rows: await notify(c, org, "retention", f"{len(rows)} evidence item{'s are' if len(rows) != 1 else ' is'} past retention", "Review and dispose of: " + ", ".join(r["reference"] for r in rows[:20]), "/forensics")
    return {"past_retention": len(rows), "deleted": 0}


async def verify_one(org: str, e: dict[str, Any], actor: str | None, reason: str) -> bool:
    import hashlib
    path = await _local_copy(org, e["file_id"])
    try: digest = await asyncio.to_thread(lambda: hashlib.file_digest(path.open("rb"), "sha256").hexdigest())
    finally: path.unlink(missing_ok=True)
    ok = digest == e["sha256"]
    async with system_tx(actor) as c:
        await c.execute("update evidence set last_verified_at=now(), last_verified_ok=%s where id=%s", [ok, e["id"]])
        await c.execute("insert into custody_events (org_id, evidence_id, actor_id, action, reason, sha256) values (%s,%s,%s,'verified',%s,%s)", [org, e["id"], actor, reason + (": hash matches" if ok else ": HASH DOES NOT MATCH"), digest])
        if not ok: await notify(c, org, "evidence", f"{e['reference']} failed its integrity check", "The stored file no longer matches the hash recorded at registration.", f"/forensics/evidence/{e['id']}")
    return ok


async def verify_evidence(job: dict[str, Any]) -> dict[str, Any]:
    org = str(job["org_id"]); bad = 0
    async with system_tx() as c: rows = await many(c, "select * from evidence where org_id=%s and status<>'disposed' and file_id is not null order by last_verified_at nulls first limit 200", [org])
    for e in rows: bad += not await verify_one(org, e, None, "Scheduled check")
    return {"checked": len(rows), "mismatches": bad}


async def health_check(job: dict[str, Any]) -> dict[str, Any]:
    from .ai import providers
    org = str(job["org_id"]); checks: dict[str, tuple[str, str]] = {}
    try: await storage().check(); checks["storage"] = ("healthy", f"{settings().storage} storage is reachable")
    except Exception as e: checks["storage"] = ("failing", f"Storage check failed ({type(e).__name__})")
    p = providers(); checks["ai"] = ("configured", f"{', '.join(p)} key present. Not called, to avoid cost.") if p else ("not_configured", "No provider key is set")
    checks["email"] = ("configured", "SMTP is configured") if settings().smtp_url else ("not_configured", "In-app notifications only")
    checks["microsoft_graph"] = ("not_configured", "Imports and synthetic data only")
    async with system_tx() as c:
        checks["database"] = ("healthy", "Database is reachable")
        for f in await many(c, "select source, last_success_at, last_error from intel_feeds"):
            checks[f"feed:{f['source']}"] = ("failing", f["last_error"]) if f["last_error"] else ("healthy", f"Last update {f['last_success_at']:%d %b %H:%M} UTC") if f["last_success_at"] else ("unknown", "Not fetched yet")
        for k, (status, detail) in checks.items():
            await c.execute("""insert into integrations (org_id, key, status, detail, last_checked_at, last_success_at) values (%s,%s,%s,%s,now(), case when %s in ('healthy','configured') then now() end)
                on conflict (org_id, key) do update set status=excluded.status, detail=excluded.detail, last_checked_at=now(), last_success_at=coalesce(excluded.last_success_at, integrations.last_success_at)""", [org, k, status, detail, status])
    return {k: v[0] for k, v in checks.items()}


async def refresh_intel(job: dict[str, Any]) -> dict[str, Any]:
    from .intel_sync import refresh
    return await refresh(job)


async def _email(c, org: str, kind: str, subject: str, body: str) -> None:
    s = settings()
    if not s.smtp_url or not s.mail_from: return
    people = await many(c, "select email from app.directory(%s) where coalesce((preferences->'email'->>%s)::boolean, false)", [org, kind])
    if not people: return
    def send() -> None:
        u = urlsplit(s.smtp_url.get_secret_value())
        with (smtplib.SMTP_SSL if u.scheme == "smtps" else smtplib.SMTP)(u.hostname, u.port or 587, timeout=15) as m:
            if u.scheme != "smtps": m.starttls()
            if u.username: m.login(unquote(u.username), unquote(u.password or ""))
            for p in people: e = EmailMessage(); e["Subject"], e["From"], e["To"] = subject, s.mail_from, p["email"]; e.set_content(f"{body}\n\n{s.web_origin}"); m.send_message(e)
    try: await asyncio.to_thread(send)
    except (OSError, smtplib.SMTPException) as e: log.warning("email failed: %s", type(e).__name__)


HANDLERS: dict[str, Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]] = {k: globals()[k] for k in
    ("import_logs", "analyse_capture", "generate_report", "scheduled_report", "daily_summary", "weekly_learning", "retention_review", "verify_evidence", "health_check", "refresh_intel")}
PARENT = {"import_logs": ("log_imports", "import_id"), "analyse_capture": ("captures", "capture_id"), "generate_report": ("reports", "report_id")}


async def run_once() -> bool:
    """Claims and runs one due job. Returns False when there was nothing to do."""
    async with system_tx() as c:
        job = await one(c, """update jobs set status='running', attempts=attempts+1, locked_by=%s, locked_until=now()+%s, started_at=now(), error=null where id = (
            select id from jobs where (status='queued' and run_at <= now()) or (status='running' and locked_until < now()) order by run_at for update skip locked limit 1) returning *""", [NAME, timedelta(seconds=LEASE)])
    if not job: return False
    error, final, result = None, False, None
    try:
        if job["attempts"] > job["max_attempts"]: raise JobError("The worker stopped while running this job", final=True)
        async with asyncio.timeout(LEASE - 20): result = await HANDLERS[job["kind"]](job)
    except JobError as e: error, final = str(e), e.final
    except TimeoutError: error = "The job took too long and was stopped"
    except Exception as e:
        log.exception("job %s %s", job["kind"], job["id"]); error = f"Unexpected error ({type(e).__name__}). Details are in the worker log."
    async with system_tx() as c:
        mine = {"id": job["id"], "me": NAME}
        if error is None:
            await c.execute("update jobs set status='complete', finished_at=now(), locked_until=null, result=%(r)s where id=%(id)s and locked_by=%(me)s", {**mine, "r": json.dumps(result, default=str)})
        elif not final and job["attempts"] < job["max_attempts"]:
            await c.execute("update jobs set status='queued', run_at=now()+%(d)s, locked_until=null, error=%(e)s where id=%(id)s and locked_by=%(me)s", {**mine, "e": error, "d": timedelta(seconds=15 * 4 ** (job["attempts"] - 1))})
        else:
            await c.execute("update jobs set status='failed', finished_at=now(), locked_until=null, error=%(e)s where id=%(id)s and locked_by=%(me)s", {**mine, "e": error})
            if job["kind"] in PARENT:
                from psycopg import sql
                table, key = PARENT[job["kind"]]
                await c.execute(sql.SQL("update public.{} set status='failed', error=%s where id=%s").format(sql.Identifier(table)), [error, job["payload"].get(key)])
            await run_workflows(c, str(job["org_id"]), "job.failed", {"title": JOB_KINDS.get(job["kind"], {}).get("name", job["kind"]), "kind": job["kind"]}, "/automation")
    log.info("job %s %s %s", job["kind"], job["id"], "ok" if error is None else "failed")
    return True


async def tick_schedules() -> int:
    async with system_tx() as c:
        due = await many(c, "select * from schedules where enabled and next_run_at <= now() for update skip locked limit 20")
        for s in due:
            jid = await enqueue(c, str(s["org_id"]), s["kind"], s["payload"], dedupe=f"schedule:{s['id']}", by=s["created_by"])
            await c.execute("update schedules set last_run_at=now(), last_job_id=coalesce(%s::uuid, last_job_id), next_run_at=%s where id=%s", [jid, next_run(s["cron"], s["timezone"]), s["id"]])
    return len(due)


async def loop(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await tick_schedules()
            while not stop.is_set() and await run_once(): pass
        except Exception: log.exception("worker loop")
        try: await asyncio.wait_for(stop.wait(), 2)
        except TimeoutError: pass


async def main() -> None:
    import signal
    logging.basicConfig(level="INFO", format="%(asctime)s %(levelname)s %(name)s %(message)s")
    stop = asyncio.Event()
    for s in (signal.SIGTERM, signal.SIGINT): asyncio.get_running_loop().add_signal_handler(s, stop.set)
    await open_pool()
    try: log.info("worker ready"); await loop(stop)
    finally: await close_pool()
