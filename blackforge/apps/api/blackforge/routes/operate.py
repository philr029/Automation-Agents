"""Command centre, reports, jobs, schedules, workflows and settings."""
import json
from typing import Annotated, Any
from uuid import UUID

import psycopg.errors
from fastapi import APIRouter, HTTPException, Query
from pydantic import Field

from ..auth import Admin, Automator, C, Reader, Writer
from ..automation import ACTIONS, JOB_KINDS, TRIGGERS, ScheduleIn, WorkflowIn, enqueue, matches, next_run, workflow_problem
from ..db import many, one, system_tx
from ..reports import TEMPLATES
from ..resources import In, Short, friendly

router = APIRouter(tags=["operate"])

OPEN = "('open','in_progress')"


@router.get("/dashboard")
async def dashboard(ctx: Reader, days: Annotated[int, Query(ge=7, le=365)] = 90):
    c, o = ctx.conn, {"o": ctx.org_id, "d": days}
    async def q(s: str): return await many(c, s, o)
    figures = await one(c, f"""select (select count(*) from findings where org_id=%(o)s and status in {OPEN}) open_findings, (select count(*) from findings where org_id=%(o)s and status in {OPEN} and severity in ('critical','high')) serious_findings,
        (select count(*) from findings where org_id=%(o)s and status in {OPEN} and due_on < current_date) overdue, (select count(*) from incidents where org_id=%(o)s and status not in ('resolved','closed')) open_incidents, (select count(*) from alerts where org_id=%(o)s and status='new') new_alerts,
        (select count(*) from evidence where org_id=%(o)s and status<>'disposed') evidence, (select count(*) from evidence where org_id=%(o)s and last_verified_ok=false) evidence_mismatch, (select count(*) from tasks where org_id=%(o)s and status<>'done') open_tasks,
        (select count(*) from advisories a join watchlist_items w on w.org_id=%(o)s and lower(w.value)=lower(a.vendor) and w.kind='vendor' where a.published_at > now()-interval '14 days') watched_advisories""", o)  # noqa: S608
    demo = (await one(c, "select exists (select 1 from findings where org_id=%(o)s and is_demo) or exists (select 1 from incidents where org_id=%(o)s and is_demo) x", o))["x"]
    return {
        "figures": figures, "contains_demo": demo,
        "findings_by_severity": await q(f"select severity::text, count(*) filter (where status in {OPEN}) open, count(*) filter (where status not in {OPEN}) resolved from findings where org_id=%(o)s and status<>'false_positive' group by 1"),
        "findings_over_time": await q("""select w::date as week, count(f.id) filter (where f.severity='critical') critical, count(f.id) filter (where f.severity='high') high, count(f.id) filter (where f.severity='medium') medium, count(f.id) filter (where f.severity in ('low','info')) low
            from generate_series(date_trunc('week', current_date - %(d)s), current_date, '1 week') w left join findings f on f.org_id=%(o)s and f.found_on >= w and f.found_on < w + interval '1 week' and f.status<>'false_positive' group by 1 order by 1"""),
        "outstanding_over_time": await q("""select w::date as week, count(f.id) filter (where f.found_on <= w and (f.remediated_on is null or f.remediated_on > w)) outstanding, count(f.id) filter (where f.remediated_on <= w) remediated
            from generate_series(date_trunc('week', current_date - %(d)s) + interval '6 days', current_date + 6, '1 week') w left join findings f on f.org_id=%(o)s and f.status not in ('false_positive','accepted') group by 1 order by 1"""),
        "incident_categories": await q("select category, count(*) n from incidents where org_id=%(o)s group by 1 order by 2 desc"),
        "incident_status": await q("select status, count(*) n from incidents where org_id=%(o)s group by 1"),
        "remediation": await q("select status, count(*) n from findings where org_id=%(o)s group by 1"),
        "alerts": await q("select id, title, severity, confidence, status, last_seen, is_demo from alerts where org_id=%(o)s and status='new' order by array_position(array['critical','high','medium','low','info'], severity::text), last_seen desc nulls last limit 8"),
        "incidents": await q("select id, reference, title, severity, status, priority, detected_at, is_demo from incidents where org_id=%(o)s and status not in ('resolved','closed') order by priority, detected_at desc limit 6"),
        "tasks": await q("select id, title, due_on, priority, status, is_demo from tasks where org_id=%(o)s and status<>'done' order by due_on nulls last, array_position(array['high','medium','low'], priority) limit 8"),
        "findings": await q(f"select f.id, f.title, f.severity, f.status, f.due_on, e.name engagement_name, f.is_demo from findings f left join engagements e on e.id=f.engagement_id where f.org_id=%(o)s and f.status in {OPEN} order by (f.due_on < current_date) desc nulls last, array_position(array['critical','high','medium','low','info'], f.severity::text) limit 8"),
        "activity": await q("select a.id, a.action, a.entity_type, a.entity_id, a.created_at, coalesce(p.display_name,'System') actor from audit_events a left join profiles p on p.id=a.actor_id where a.org_id=%(o)s order by a.id desc limit 12"),
        "advisories": await many(c, "select id, source, external_id, title, severity, known_exploited, published_at from advisories where source<>'nvd' or known_exploited order by published_at desc nulls last limit 8"),
        "feeds": await many(c, "select f.name, f.source, f.last_success_at, f.last_error, coalesce(i.enabled,false) enabled from intel_feeds f left join integrations i on i.key='feed:'||f.source and i.org_id=%s", [ctx.org_id]),
        "reports": await q("select id, title, format, status, created_at from reports where org_id=%(o)s order by created_at desc limit 5"),
        "jobs": await q("select kind, status, count(*) n from jobs where org_id=%(o)s and created_at > now()-interval '7 days' group by 1,2"),
        "integrations": await q("select key, status, detail, last_checked_at from integrations where org_id=%(o)s and key not like 'feed:%%' order by key"),
        "traffic": await q("select id, name, summary->'timeline' timeline, summary->'bucket_seconds' bucket_seconds, is_demo from captures where org_id=%(o)s and status='complete' order by created_at desc limit 1"),
        "ai_cost": float((await one(c, "select coalesce(sum(estimated_cost_usd),0) n from ai_usage where org_id=%s and created_at >= date_trunc('month', now())", [ctx.org_id]))["n"]),
        "layout": (await one(c, "select layout from dashboard_layouts where user_id=app.uid()") or {}).get("layout"),
    }


class Widget(In): id: Annotated[str, Field(pattern=r"^[a-z_]{1,40}$")]; size: Annotated[str, Field(pattern="^(s|m|l)$")] = "m"
class LayoutIn(In): widgets: Annotated[list[Widget], Field(max_length=40)]
@router.put("/dashboard/layout", status_code=204)
async def save_layout(ctx: C, body: LayoutIn): await ctx.conn.execute("insert into dashboard_layouts (layout) values (%s) on conflict (user_id) do update set layout=excluded.layout, updated_at=now()", [body.model_dump_json()])
@router.delete("/dashboard/layout", status_code=204)
async def reset_layout(ctx: C): await ctx.conn.execute("delete from dashboard_layouts where user_id=app.uid()")


# --- Reports ---
@router.get("/reports/templates")
async def templates(ctx: Reader): return {"items": [{"key": k, **v} for k, v in TEMPLATES.items()]}
@router.get("/reports")
async def reports(ctx: Reader): return {"items": await many(ctx.conn, "select r.id, r.title, r.template, r.format, r.status, r.error, r.file_id, r.created_at, f.size_bytes from reports r left join files f on f.id=r.file_id where r.org_id=%s and (r.template<>'learning' or r.created_by=app.uid()) order by r.created_at desc limit 200", [ctx.org_id])}


class ReportIn(In): title: Short; template: str; format: Annotated[str, Field(pattern="^(pdf|docx|csv|json)$")] = "pdf"; subject_id: UUID | None = None
def params_for(template: str, subject: UUID | None) -> dict[str, Any]:
    if template not in TEMPLATES: raise HTTPException(422, "Unknown report")
    need = TEMPLATES[template]["needs"]
    if need and not subject: raise HTTPException(422, f"Choose the {need} this report is about")
    return {f"{need}_id": str(subject)} if need else {}


@router.post("/reports", status_code=202)
async def create_report(ctx: Writer, body: ReportIn):
    row = await one(ctx.conn, "insert into reports (org_id, title, template, format, parameters) values (%s,%s,%s,%s,%s) returning id, title, status", [ctx.org_id, body.title, body.template, body.format, json.dumps(params_for(body.template, body.subject_id))])
    await enqueue(ctx.conn, ctx.org_id, "generate_report", {"report_id": row["id"]}, by=ctx.user_id); await ctx.audit("report.requested", "reports", row["id"], template=body.template)
    return row


@router.get("/reports/preview")
async def preview_report(ctx: Reader, template: str, subject_id: UUID | None = None):
    """The same content as structured data, for the on-screen and print views."""
    from dataclasses import asdict

    from ..reports import build
    try: r = await build(ctx.conn, ctx.org_id, template, params_for(template, subject_id), TEMPLATES[template]["name"], ctx.user_id)
    except ValueError as e: raise HTTPException(404, str(e)) from None
    out = asdict(r)
    for s, src in zip(out["sections"], r.sections, strict=True):
        for b, bs in zip(s["blocks"], src.blocks, strict=True): b["type"] = type(bs).__name__.lower()
    return out


@router.delete("/reports/{id}", status_code=204)
async def delete_report(ctx: Writer, id: UUID):
    from ..storage import storage
    ctx.require("records.delete"); r = await one(ctx.conn, "delete from reports where id=%s and org_id=%s returning file_id", [id, ctx.org_id])
    if not r: raise HTTPException(404, "Report not found")
    if r["file_id"] and (f := await one(ctx.conn, "delete from files where id=%s returning storage_key", [r["file_id"]])): await storage().delete(f["storage_key"])
    await ctx.audit("report.deleted", "reports", id)


# --- Jobs, schedules, workflows ---
@router.get("/automation/catalogue")
async def catalogue(ctx: C): return {"jobs": [{"kind": k, **v} for k, v in JOB_KINDS.items()], "triggers": TRIGGERS, "actions": ACTIONS}


@router.get("/jobs")
async def jobs(ctx: Reader, status: str | None = None): return {"items": await many(ctx.conn, "select id, kind, status, attempts, max_attempts, run_at, started_at, finished_at, error, result, created_at from jobs where org_id=%s and (%s::text is null or status=%s) order by created_at desc limit 100", [ctx.org_id, status, status])}
@router.post("/jobs/{id}/retry")
async def retry(ctx: Automator, id: UUID):
    try: r = await one(ctx.conn, "update jobs set status='queued', attempts=0, run_at=now(), error=null, finished_at=null where id=%s and org_id=%s and status in ('failed','cancelled') returning id", [id, ctx.org_id])
    except psycopg.errors.UniqueViolation: raise HTTPException(409, "The same job is already waiting to run") from None
    if not r: raise HTTPException(409, "Only failed or cancelled jobs can be retried")
    await ctx.audit("job.retried", "jobs", id); return {"id": id, "status": "queued"}
@router.post("/jobs/{id}/cancel")
async def cancel(ctx: Automator, id: UUID):
    if not await one(ctx.conn, "update jobs set status='cancelled', finished_at=now() where id=%s and org_id=%s and status='queued' returning id", [id, ctx.org_id]): raise HTTPException(409, "Only queued jobs can be cancelled")
    await ctx.audit("job.cancelled", "jobs", id); return {"id": id, "status": "cancelled"}


def check_schedule(b: ScheduleIn):
    if not JOB_KINDS.get(b.kind, {}).get("schedulable"): raise HTTPException(422, "That job cannot be scheduled")
    if b.kind == "scheduled_report" and (b.payload.get("template") not in TEMPLATES or TEMPLATES[b.payload["template"]]["needs"]): raise HTTPException(422, "Choose a report that covers the whole workspace")
    try: return next_run(b.cron, b.timezone)
    except ValueError as e: raise HTTPException(422, str(e)) from None


@router.get("/schedules")
async def schedules(ctx: Reader): return {"items": await many(ctx.conn, "select s.*, j.status last_status, j.error last_error from schedules s left join jobs j on j.id=s.last_job_id where s.org_id=%s order by s.name", [ctx.org_id])}
@router.post("/schedules", status_code=201)
async def add_schedule(ctx: Automator, body: ScheduleIn):
    at = check_schedule(body); r = await one(ctx.conn, "insert into schedules (org_id, name, kind, cron, timezone, payload, enabled, next_run_at) values (%s,%s,%s,%s,%s,%s,%s,%s) returning *", [ctx.org_id, body.name, body.kind, body.cron, body.timezone, json.dumps(body.payload), body.enabled, at])
    await ctx.audit("schedule.created", "schedules", r["id"]); return r
@router.put("/schedules/{id}")
async def edit_schedule(ctx: Automator, id: UUID, body: ScheduleIn):
    at = check_schedule(body); r = await one(ctx.conn, "update schedules set name=%s, kind=%s, cron=%s, timezone=%s, payload=%s, enabled=%s, next_run_at=%s where id=%s and org_id=%s returning *", [body.name, body.kind, body.cron, body.timezone, json.dumps(body.payload), body.enabled, at, id, ctx.org_id])
    if not r: raise HTTPException(404, "Schedule not found")
    await ctx.audit("schedule.updated", "schedules", id); return r
@router.delete("/schedules/{id}", status_code=204)
async def drop_schedule(ctx: Automator, id: UUID): await ctx.conn.execute("delete from schedules where id=%s and org_id=%s", [id, ctx.org_id]); await ctx.audit("schedule.deleted", "schedules", id)
@router.post("/schedules/{id}/run", status_code=202)
async def run_now(ctx: Automator, id: UUID):
    s = await one(ctx.conn, "select kind, payload from schedules where id=%s and org_id=%s", [id, ctx.org_id])
    if not s: raise HTTPException(404, "Schedule not found")
    jid = await enqueue(ctx.conn, ctx.org_id, s["kind"], s["payload"], dedupe=f"schedule:{id}", by=ctx.user_id)
    if not jid: raise HTTPException(409, "This is already queued or running")
    await ctx.conn.execute("update schedules set last_job_id=%s, last_run_at=now() where id=%s", [jid, id]); return {"job_id": jid}


@router.get("/workflows")
async def workflows(ctx: Reader): return {"items": await many(ctx.conn, "select w.*, (select count(*) from workflow_runs r where r.workflow_id=w.id) runs, (select max(created_at) from workflow_runs r where r.workflow_id=w.id) last_run_at from workflows w where w.org_id=%s order by w.name", [ctx.org_id])}
def wf_args(b: WorkflowIn) -> list[Any]:
    if p := workflow_problem(b): raise HTTPException(422, p)
    return [b.name, b.description, b.trigger, json.dumps([c.model_dump() for c in b.conditions]), json.dumps([a.model_dump() for a in b.actions]), b.enabled]
@router.post("/workflows", status_code=201)
async def add_workflow(ctx: Automator, body: WorkflowIn):
    r = await one(ctx.conn, "insert into workflows (name, description, trigger, conditions, actions, enabled, org_id) values (%s,%s,%s,%s,%s,%s,%s) returning *", [*wf_args(body), ctx.org_id]); await ctx.audit("workflow.created", "workflows", r["id"]); return r
@router.put("/workflows/{id}")
async def edit_workflow(ctx: Automator, id: UUID, body: WorkflowIn):
    r = await one(ctx.conn, "update workflows set name=%s, description=%s, trigger=%s, conditions=%s, actions=%s, enabled=%s where id=%s and org_id=%s returning *", [*wf_args(body), id, ctx.org_id])
    if not r: raise HTTPException(404, "Workflow not found")
    await ctx.audit("workflow.updated", "workflows", id); return r
@router.delete("/workflows/{id}", status_code=204)
async def drop_workflow(ctx: Automator, id: UUID): await ctx.conn.execute("delete from workflows where id=%s and org_id=%s", [id, ctx.org_id]); await ctx.audit("workflow.deleted", "workflows", id)
@router.get("/workflows/{id}/runs")
async def workflow_runs(ctx: Reader, id: UUID): return {"items": await many(ctx.conn, "select * from workflow_runs where workflow_id=%s and org_id=%s order by created_at desc limit 50", [id, ctx.org_id])}


class TestIn(In): context: Annotated[dict[str, Annotated[str, Field(max_length=300)]], Field(max_length=10)]
@router.post("/workflows/{id}/test")
async def test_workflow(ctx: Reader, id: UUID, body: TestIn):
    """Evaluates the conditions against sample values. Actions are described, never performed."""
    w = await one(ctx.conn, "select * from workflows where id=%s and org_id=%s", [id, ctx.org_id])
    if not w: raise HTTPException(404, "Workflow not found")
    ok, steps = matches(w["conditions"], body.context); return {"would_run": ok, "steps": steps, "actions": [{"name": ACTIONS[a["kind"]]["name"], "text": (a.get("text") or "{title}").replace("{title}", body.context.get("title", ""))} for a in w["actions"]] if ok else []}


# --- Workspace ---
@router.get("/integrations")
async def integrations(ctx: Reader): return {"items": await many(ctx.conn, "select key, enabled, status, detail, last_checked_at, last_success_at from integrations where org_id=%s order by key", [ctx.org_id])}
@router.post("/integrations/check", status_code=202)
async def check_now(ctx: Automator): return {"job_id": await enqueue(ctx.conn, ctx.org_id, "health_check", dedupe="health", by=ctx.user_id)}


class OrgIn(In): name: Annotated[str, Field(min_length=1, max_length=120)]
@router.patch("/organisation")
async def rename(ctx: Admin, body: OrgIn):
    try:
        async with system_tx(ctx.user_id) as c: r = await one(c, "update organisations set name=%s where id=%s returning id, name", [body.name, ctx.org_id])
    except psycopg.errors.Error as e: raise friendly(e) from None
    await ctx.audit("organisation.renamed", "organisation", ctx.org_id); return r
