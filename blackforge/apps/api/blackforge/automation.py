"""Schedules, notifications and the workflow builder's engine.

Workflows are data: an allowlisted trigger, typed conditions and allowlisted actions.
Nothing here evaluates code, runs a shell or calls a URL.
"""
import json
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from croniter import croniter
from psycopg import AsyncConnection
from pydantic import Field

from .db import many, one
from .resources import In, Short

JOB_KINDS: dict[str, dict[str, Any]] = {
    "refresh_intel": {"name": "Refresh threat intelligence", "schedulable": True, "description": "Fetch advisories from enabled public sources."},
    "daily_summary": {"name": "Daily security summary", "schedulable": True, "description": "Notify you of open alerts, incidents and due work."},
    "weekly_learning": {"name": "Weekly learning summary", "schedulable": True, "description": "Notify you of study time, lessons and goals."},
    "scheduled_report": {"name": "Scheduled report", "schedulable": True, "description": "Generate a report from current records."},
    "retention_review": {"name": "Evidence retention review", "schedulable": True, "description": "Flag evidence past its retention date. Never deletes anything."},
    "verify_evidence": {"name": "Evidence integrity check", "schedulable": True, "description": "Re-hash stored evidence and compare with registration."},
    "health_check": {"name": "Integration health checks", "schedulable": True, "description": "Check storage, database and configured integrations."},
    "import_logs": {"name": "Log import", "schedulable": False, "description": "Parse an uploaded log and run detection rules."},
    "analyse_capture": {"name": "Capture analysis", "schedulable": False, "description": "Summarise an uploaded packet capture."},
    "generate_report": {"name": "Report generation", "schedulable": False, "description": "Build a report file."},
}
TRIGGERS = {
    "advisory.new": {"name": "New vendor advisory", "fields": ["title", "vendor", "severity", "known_exploited", "source", "matches_inventory", "matches_watchlist"]},
    "alert.created": {"name": "Alert raised", "fields": ["title", "severity", "confidence", "rule_id"]},
    "job.failed": {"name": "Background job failed", "fields": ["kind"]},
}
ACTIONS = {
    "create_task": {"name": "Create a review task", "params": ["title"]},
    "notify": {"name": "Notify me", "params": ["message"]},
    "save_advisory": {"name": "Save advisory for the weekly report", "params": []},
}


class Condition(In):
    field: Annotated[str, Field(max_length=40)]; op: Literal["is", "is_not", "contains"]; value: Annotated[str, Field(max_length=200)]
class Action(In):
    kind: Literal["create_task", "notify", "save_advisory"]; text: Annotated[str, Field(max_length=300)] = ""
class WorkflowIn(In):
    name: Short; description: Annotated[str, Field(max_length=2000)] | None = None
    trigger: Literal["advisory.new", "alert.created", "job.failed"]
    conditions: Annotated[list[Condition], Field(max_length=10)] = []; actions: Annotated[list[Action], Field(min_length=1, max_length=5)]; enabled: bool = False
class ScheduleIn(In):
    name: Short; kind: str; cron: Annotated[str, Field(max_length=100)]; timezone: Annotated[str, Field(max_length=60)] = "Europe/London"
    payload: dict[str, str] = {}; enabled: bool = True


def workflow_problem(w: WorkflowIn) -> str | None:
    allowed = TRIGGERS[w.trigger]["fields"]
    for c in w.conditions:
        if c.field not in allowed: return f"{c.field} is not available for this trigger"
    if w.trigger != "advisory.new" and any(a.kind == "save_advisory" for a in w.actions): return "Only advisory workflows can save an advisory"
    return None


def next_run(cron: str, tz: str, after: datetime | None = None) -> datetime:
    """Evaluates the expression in the schedule's own time zone so 08:00 stays 08:00 across clock changes."""
    if len(cron.split()) != 5: raise ValueError("Use a five-field cron expression, for example 0 8 * * 1-5")
    try: zone = ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError): raise ValueError(f"{tz} is not a known time zone") from None
    base = (after or datetime.now(UTC)).astimezone(zone)
    try:
        it = croniter(cron, base); first, second = it.get_next(datetime), it.get_next(datetime)
    except (ValueError, KeyError): raise ValueError("That cron expression is not valid") from None
    if (second - first).total_seconds() < 900: raise ValueError("Schedules can run at most every 15 minutes")
    return first.astimezone(UTC)


async def enqueue(c: AsyncConnection, org: str, kind: str, payload: dict[str, Any] | None = None, *, dedupe: str | None = None, by: str | None = None, attempts: int = 3) -> str | None:
    if kind not in JOB_KINDS: raise ValueError("Unknown job")
    row = await one(c, """insert into jobs (org_id, kind, payload, dedupe_key, created_by, max_attempts) values (%s,%s,%s,%s,%s,%s)
        on conflict (org_id, dedupe_key) where status in ('queued','running') and dedupe_key is not null do nothing returning id::text""",
                    [org, kind, json.dumps(payload or {}, default=str), dedupe, by, attempts])
    return row["id"] if row else None


async def notify(c: AsyncConnection, org: str, kind: str, title: str, body: str | None = None, href: str | None = None, user: str | None = None) -> None:
    """Service role only. Goes to one user, or to everyone in the organisation who works on records."""
    await c.execute("""insert into notifications (org_id, user_id, kind, title, body, href)
        select org_id, user_id, %s, %s, %s, %s from memberships where org_id = %s and (%s::uuid is null or user_id = %s::uuid) and (role <> 'viewer' or %s::uuid is not null)""",
                    [kind, title[:300], body, href, org, user, user, user])


def matches(conditions: list[dict[str, str]], ctx: dict[str, Any]) -> tuple[bool, list[dict[str, Any]]]:
    steps = []
    for c in conditions:
        actual = ctx.get(c["field"]); text = str(actual).lower() if actual is not None else ""; want = c["value"].lower()
        ok = {"is": text == want, "is_not": text != want, "contains": want in text}[c["op"]]
        steps.append({"check": f"{c['field']} {c['op'].replace('_', ' ')} {c['value']}", "found": actual, "passed": ok})
        if not ok: return False, steps
    return True, steps


async def run_workflows(c: AsyncConnection, org: str, trigger: str, ctx: dict[str, Any], href: str | None = None) -> int:
    ran = 0
    for w in await many(c, "select * from workflows where org_id=%s and trigger=%s and enabled", [org, trigger]):
        ok, steps = matches(w["conditions"], ctx)
        if not ok: continue  # only matches are recorded, or a busy feed would bury the history
        status = "complete"
        try:
            async with c.transaction():
                for a in w["actions"]:
                    label = (a.get("text") or "{title}").replace("{title}", str(ctx.get("title", "")))[:300]
                    if a["kind"] == "create_task":
                        await c.execute("insert into tasks (org_id, title, description, source, priority) values (%s,%s,%s,'automation',%s)",
                                        [org, label, f"Created by the workflow “{w['name']}”.", "high" if ctx.get("severity") in ("critical", "high") else "medium"])
                    elif a["kind"] == "notify": await notify(c, org, "automation", label, f"From the workflow “{w['name']}”.", href)
                    elif a["kind"] == "save_advisory":
                        await c.execute("insert into saved_advisories (org_id, advisory_id, notes) values (%s,%s,%s) on conflict do nothing", [org, ctx["id"], f"Saved by the workflow “{w['name']}”."])
                    steps.append({"action": ACTIONS[a["kind"]]["name"], "text": label, "passed": True})
        except Exception as e:  # noqa: BLE001 - one broken workflow must not stop the job that triggered it
            status = "failed"; steps.append({"action": "error", "text": type(e).__name__, "passed": False})
        await c.execute("insert into workflow_runs (org_id, workflow_id, status, context, steps) values (%s,%s,%s,%s,%s)",
                        [org, w["id"], status, json.dumps({k: v for k, v in ctx.items() if k != "id"}, default=str), json.dumps(steps, default=str)])
        ran += 1
    return ran


async def install_defaults(c: AsyncConnection, org: str) -> None:
    """Starting schedules and one example workflow. Outbound fetching stays off until the owner enables it."""
    for name, kind, cron, on in [("Advisory updates", "refresh_intel", "15 6 * * *", False), ("Morning security summary", "daily_summary", "30 7 * * 1-5", True),
                                 ("Weekly learning summary", "weekly_learning", "0 18 * * 0", True), ("Retention review", "retention_review", "0 5 1 * *", True),
                                 ("Evidence integrity check", "verify_evidence", "0 4 * * 0", True), ("Integration health", "health_check", "0 */6 * * *", True)]:
        await c.execute("insert into schedules (org_id, name, kind, cron, enabled, next_run_at) values (%s,%s,%s,%s,%s,%s)", [org, name, kind, cron, on, next_run(cron, "Europe/London")])
    await c.execute("insert into workflows (org_id, name, description, trigger, conditions, actions, enabled) values (%s,%s,%s,'advisory.new',%s,%s,true)",
                    [org, "Advisory affects my software", "When a new advisory matches something in your software inventory, create a task, notify you and keep it for the weekly report.",
                     json.dumps([{"field": "matches_inventory", "op": "is", "value": "true"}]),
                     json.dumps([{"kind": "create_task", "text": "Review advisory: {title}"}, {"kind": "notify", "text": "{title}"}, {"kind": "save_advisory", "text": ""}])])
