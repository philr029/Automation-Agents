"""Typed CRUD for organisation and personal records.

Each resource is a Pydantic model plus a few options. Column names only ever come from
the model, never from the request, and row-level security scopes every statement.
"""
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

import psycopg.errors
from fastapi import APIRouter, HTTPException, Query, Request
from psycopg import sql
from pydantic import BaseModel, ConfigDict, Field, create_model
from pydantic import ValidationError as _VE
from psycopg.types.json import Jsonb

from .auth import C
from .db import insert_sql, many, one, update_sql

Short = Annotated[str, Field(min_length=1, max_length=300, pattern=r"\S")]
Name = Annotated[str, Field(min_length=1, max_length=200, pattern=r"\S")]
Line = Annotated[str, Field(max_length=500)]
Long = Annotated[str, Field(max_length=100_000)]
Severity = Literal["info", "low", "medium", "high", "critical"]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ClientIn(In): name: Name; contact_name: Line | None = None; contact_email: Line | None = None; notes: Long | None = None
class ProjectIn(In): name: Name; description: Long | None = None; status: Literal["active", "paused", "complete", "archived"] = "active"


class EngagementIn(In):
    name: Name; client_id: UUID | None = None; project_id: UUID | None = None
    kind: Literal["assessment", "penetration_test", "configuration_review", "retest", "imported_report"] = "assessment"
    status: Literal["planning", "active", "reporting", "complete", "archived"] = "planning"
    methodology: Literal["ptes", "owasp_wstg", "nist_800_115", "custom"] = "ptes"
    objectives: Long | None = None; rules_of_engagement: Long | None = None; executive_summary: Long | None = None
    starts_on: date | None = None; ends_on: date | None = None


class AuthorisationIn(In):
    engagement_id: UUID; signatory_name: Short; signatory_role: Line | None = None; reference: Line | None = None
    signed_on: date; valid_from: date; valid_to: date; file_id: UUID | None = None; notes: Long | None = None


class AssetIn(In):
    name: Name; engagement_id: UUID | None = None
    kind: Literal["host", "network", "web_application", "api", "cloud", "identity", "mobile", "physical", "other"] = "host"
    identifier: Line | None = None; scope: Literal["in_scope", "excluded", "inventory"] = "in_scope"; criticality: Severity = "medium"
    owner: Line | None = None; notes: Long | None = None


class ChecklistIn(In):
    engagement_id: UUID; phase: Short; title: Short; position: int = 0
    status: Literal["todo", "in_progress", "done", "not_applicable"] = "todo"; notes: Long | None = None


class FindingIn(In):
    title: Short; engagement_id: UUID | None = None; asset_id: UUID | None = None
    description: Long | None = None; impact: Long | None = None; recommendation: Long | None = None; reference_links: Long | None = None
    severity: Severity = "medium"; cvss_vector: Annotated[str, Field(max_length=200)] | None = None
    status: Literal["open", "in_progress", "remediated", "accepted", "closed", "false_positive"] = "open"
    category: Line | None = None; found_on: date | None = None; due_on: date | None = None; remediated_on: date | None = None


class RetestIn(In):
    finding_id: UUID; tested_on: date | None = None; result: Literal["resolved", "partially_resolved", "not_resolved", "not_tested"]; notes: Long | None = None


class IncidentIn(In):
    title: Short; description: Long | None = None
    category: Literal["identity", "malware", "phishing", "network", "data", "policy", "availability", "other"] = "other"
    severity: Severity = "medium"; priority: Literal["p1", "p2", "p3", "p4"] = "p3"
    status: Literal["new", "investigating", "contained", "resolved", "closed"] = "new"
    assignee_id: UUID | None = None; detected_at: datetime | None = None; resolved_at: datetime | None = None; resolution: Long | None = None
    review_what_happened: Long | None = None; review_went_well: Long | None = None; review_improve: Long | None = None; review_completed_at: datetime | None = None


class IncidentEventIn(In):
    incident_id: UUID; occurred_at: datetime; kind: Literal["observation", "action", "decision", "communication", "evidence", "alert"] = "observation"
    title: Short; detail: Long | None = None; source: Line | None = None


class TaskIn(In):
    title: Short; description: Long | None = None; project_id: UUID | None = None; engagement_id: UUID | None = None; incident_id: UUID | None = None; finding_id: UUID | None = None
    status: Literal["todo", "doing", "review", "done"] = "todo"; priority: Literal["low", "medium", "high"] = "medium"; due_on: date | None = None; position: float = 0


class AlertIn(In):
    status: Literal["new", "triaged", "escalated", "dismissed"] = "new"; triage_note: Long | None = None; incident_id: UUID | None = None; triaged_at: datetime | None = None


class CaptureIn(In): name: Name; description: Long | None = None


class CaseIn(In):
    title: Short; description: Long | None = None; status: Literal["open", "on_hold", "closed"] = "open"; lead_name: Line | None = None
    opened_on: date | None = None; closed_on: date | None = None; retention_until: date | None = None; legal_hold: bool = False


class EvidenceIn(In):
    """Editable details only. Registration goes through /evidence so the file is hashed and custody starts."""
    title: Short; description: Long | None = None; case_id: UUID | None = None; incident_id: UUID | None = None; engagement_id: UUID | None = None; finding_id: UUID | None = None
    collected_by: Line | None = None; source_location: Line | None = None
    status: Literal["registered", "in_review", "reviewed"] = "registered"; retention_until: date | None = None; legal_hold: bool = False


class EvidenceLinkIn(In):
    evidence_id: UUID; related_id: UUID; relationship: Literal["derived_from", "duplicates", "corroborates", "contradicts", "related"]; notes: Long | None = None


class NoteIn(In):
    entity_type: Literal["engagement", "incident", "case", "evidence", "capture", "finding", "alert", "log_import"]; entity_id: UUID; body: Annotated[str, Field(min_length=1, max_length=50_000)]


class RiskIn(In):
    title: Short; description: Long | None = None; category: Line | None = None; likelihood: Annotated[int, Field(ge=1, le=5)] = 3; impact: Annotated[int, Field(ge=1, le=5)] = 3
    treatment: Literal["mitigate", "accept", "transfer", "avoid"] = "mitigate"; treatment_plan: Long | None = None; owner: Line | None = None
    status: Literal["open", "treated", "closed"] = "open"; review_on: date | None = None


class FolderIn(In): name: Short; parent_id: UUID | None = None


class ArticleIn(In):
    title: Short; body: Annotated[str, Field(max_length=500_000)] = ""; folder_id: UUID | None = None
    kind: Literal["note", "study", "investigation", "glossary", "command", "resource", "template"] = "note"
    tags: Annotated[list[Annotated[str, Field(min_length=1, max_length=40)]], Field(max_length=30)] = []; bookmarked: bool = False; source_url: Line | None = None


class WatchIn(In): kind: Literal["vendor", "product", "cve", "keyword"]; value: Annotated[str, Field(min_length=2, max_length=200)]
class SavedAdvisoryIn(In): advisory_id: UUID; status: Literal["to_review", "reviewing", "actioned", "not_applicable"] = "to_review"; notes: Long | None = None
class SoftwareIn(In): name: Name; vendor: Line | None = None; version: Line | None = None; host: Line | None = None; notes: Long | None = None
class CoverageIn(In): technique_id: Annotated[str, Field(pattern=r"^T\d{4}(\.\d{3})?$")]; level: Annotated[int, Field(ge=0, le=3)] = 0; notes: Long | None = None
class StudyIn(In): studied_on: date; minutes: Annotated[int, Field(ge=1, le=1440)]; topic: Line = ""; planned: bool = False; notes: Long | None = None
class GoalIn(In): week_start: date; title: Annotated[str, Field(min_length=1, max_length=200)]; target: Annotated[int, Field(ge=1, le=1000)] = 1; progress: Annotated[int, Field(ge=0, le=1000)] = 0


class CertificationIn(In):
    name: Annotated[str, Field(min_length=1, max_length=200)]; provider: Line | None = None; status: Literal["planned", "studying", "booked", "passed", "expired"] = "planned"
    target_on: date | None = None; passed_on: date | None = None; expires_on: date | None = None; path_slug: str | None = None; notes: Long | None = None


class ExternalIn(In):
    platform: Literal["tryhackme", "hackthebox", "other"]; handle: Line | None = None; rank: Line | None = None; rooms_completed: Annotated[int, Field(ge=0)] = 0
    points: Annotated[int, Field(ge=0)] = 0; recorded_on: date | None = None; notes: Long | None = None


@dataclass
class Resource:
    path: str
    table: str
    model: type[In]
    write: str = "records.write"
    search: tuple[str, ...] = ("title",)
    order: str = "created_at desc"
    personal: bool = False
    create: bool = True
    delete: bool = True
    hide: tuple[str, ...] = ()   # columns left out of lists
    filters: tuple[str, ...] = ()  # read-only columns a list can be filtered by
    lookup: dict[str, tuple[str, str]] = field(default_factory=dict)  # alias -> (fk column, "table.column")


R = [
    Resource("clients", "clients", ClientIn, search=("name", "contact_name"), order="name"),
    Resource("projects", "projects", ProjectIn, search=("name",)),
    Resource("engagements", "engagements", EngagementIn, search=("name", "objectives"), lookup={"client_name": ("client_id", "clients.name")}),
    Resource("authorisations", "authorisations", AuthorisationIn, search=("signatory_name", "reference"), order="valid_to desc"),
    Resource("assets", "assets", AssetIn, search=("name", "identifier", "owner"), order="name"),
    Resource("checklist", "checklist_items", ChecklistIn, order="position, created_at"),
    Resource("findings", "findings", FindingIn, search=("title", "description", "category"),
             order="array_position(array['critical','high','medium','low','info'], severity::text), created_at desc",
             lookup={"engagement_name": ("engagement_id", "engagements.name"), "asset_name": ("asset_id", "assets.name")}),
    Resource("retests", "retests", RetestIn, search=("notes",), order="tested_on desc, created_at desc"),
    Resource("incidents", "incidents", IncidentIn, search=("title", "description", "reference")),
    Resource("incident-events", "incident_events", IncidentEventIn, order="occurred_at, created_at"),
    Resource("tasks", "tasks", TaskIn, order="position, created_at desc"),
    Resource("alerts", "alerts", AlertIn, search=("title", "summary"), create=False, filters=("severity", "rule_id", "confidence"),
             order="array_position(array['critical','high','medium','low','info'], severity::text), last_seen desc nulls last"),
    Resource("captures", "captures", CaptureIn, search=("name",), create=False, hide=("packets",)),
    Resource("cases", "cases", CaseIn, write="evidence.manage", search=("title", "reference", "description")),
    Resource("evidence", "evidence", EvidenceIn, write="evidence.manage", search=("title", "reference", "description"), create=False, delete=False,
             lookup={"case_reference": ("case_id", "cases.reference"), "file_name": ("file_id", "files.original_name"), "file_size": ("file_id", "files.size_bytes")}),
    Resource("evidence-links", "evidence_links", EvidenceLinkIn, write="evidence.manage", search=("notes",)),
    Resource("notes", "notes", NoteIn, search=("body",)),
    Resource("risks", "risks", RiskIn, search=("title", "description"), order="likelihood*impact desc, created_at desc"),
    Resource("kb/folders", "kb_folders", FolderIn, search=("name",), order="name"),
    Resource("kb/articles", "kb_articles", ArticleIn, order="updated_at desc", hide=("body", "search")),
    Resource("watchlist", "watchlist_items", WatchIn, search=("value",), order="kind, value"),
    Resource("saved-advisories", "saved_advisories", SavedAdvisoryIn, search=("notes",), order="created_at desc",
             lookup={"advisory_title": ("advisory_id", "advisories.title"), "external_id": ("advisory_id", "advisories.external_id"), "severity": ("advisory_id", "advisories.severity"), "due_on": ("advisory_id", "advisories.due_on")}),
    Resource("software", "software_inventory", SoftwareIn, search=("name", "vendor", "host"), order="name"),
    Resource("attack-coverage", "attack_coverage", CoverageIn, search=("notes",)),
    Resource("study-sessions", "study_sessions", StudyIn, search=("topic",), order="studied_on desc", personal=True),
    Resource("learning-goals", "learning_goals", GoalIn, order="week_start desc, created_at", personal=True),
    Resource("certifications", "certifications", CertificationIn, search=("name",), order="target_on nulls last, name", personal=True),
    Resource("external-progress", "external_progress", ExternalIn, search=("handle",), order="recorded_on desc", personal=True),
]
RESOURCES = {r.path: r for r in R}


def _values(data: dict[str, Any]) -> dict[str, Any]:
    return {k: Jsonb(v) if isinstance(v, dict) else v for k, v in data.items()}


def _select(res: Resource) -> sql.Composed:
    """Joined names come from tables that carry their own policies, so they cannot leak another organisation's data."""
    joins, cols = [], []
    for i, (alias, (fk, target)) in enumerate(res.lookup.items()):
        table, col = target.split("."); j = sql.Identifier(f"j{i}")
        joins.append(sql.SQL(" left join public.{} {} on {}.id = t.{}").format(sql.Identifier(table), j, j, sql.Identifier(fk)))
        cols.append(sql.SQL(", {}.{} as {}").format(j, sql.Identifier(col), sql.Identifier(alias)))
    return sql.SQL("select t.*{} from public.{} t{}").format(sql.Composed(cols), sql.Identifier(res.table), sql.Composed(joins))


def friendly(e: psycopg.errors.Error) -> HTTPException:
    if isinstance(e, psycopg.errors.InsufficientPrivilege): return HTTPException(403, "Your role does not allow this")
    if isinstance(e, psycopg.errors.UniqueViolation): return HTTPException(409, "That already exists")
    if isinstance(e, psycopg.errors.RestrictViolation): return HTTPException(409, e.diag.message_primary or "That record is protected")
    if isinstance(e, psycopg.errors.ForeignKeyViolation): return HTTPException(409, "A linked record is missing, or other records still depend on this one")
    if isinstance(e, psycopg.errors.NotNullViolation): return HTTPException(422, f"{(e.diag.column_name or 'A required field').replace('_', ' ').capitalize()} cannot be empty")
    if isinstance(e, psycopg.errors.CheckViolation): return HTTPException(422, "Those values are not allowed together. Check dates and ranges.")
    raise e


async def before_write(ctx: C, res: Resource, values: dict[str, Any], current: dict[str, Any] | None) -> None:
    """Rules that belong to one record type."""
    if res.table == "findings" and "cvss_vector" in values:
        from .cvss import score
        values["cvss_score"] = None
        if values["cvss_vector"]:
            try: values["cvss_score"] = score(values["cvss_vector"])
            except ValueError as e: raise HTTPException(422, str(e)) from None
    if res.table == "engagements" and values.get("status") == "active" and (current or {}).get("status") != "active":
        ok = current and await one(ctx.conn, "select 1 from authorisations where engagement_id=%s and current_date between valid_from and valid_to", [current["id"]])
        if not ok: raise HTTPException(409, "Record a written authorisation that is valid today before making this engagement active")
    if res.table == "incidents" and "status" in values and "resolved_at" not in values:
        done = values["status"] in ("resolved", "closed")
        if not done: values["resolved_at"] = None
        elif not (current or {}).get("resolved_at"): values["resolved_at"] = datetime.now(UTC)
    if res.table == "alerts" and "status" in values and values["status"] != "new":
        values["triaged_at"] = datetime.now(UTC)


# Uploads belong to the record they were added to. Files registered as evidence are always kept.
ATTACHED = {"engagements": "engagement", "findings": "finding", "incidents": "incident", "cases": "case", "kb_articles": "kb_article", "captures": "capture", "log_imports": "log_import"}


async def drop_files(ctx: C, table: str, id: UUID, file_id: UUID | None) -> None:
    from .storage import storage
    gone = await many(ctx.conn, """delete from files f where f.org_id=%s and ((f.entity_type=%s and f.entity_id=%s) or f.id=%s) and f.purpose <> 'evidence'
        and not exists (select 1 from evidence e where e.file_id=f.id) and not exists (select 1 from captures c where c.file_id=f.id) and not exists (select 1 from log_imports l where l.file_id=f.id)
        and not exists (select 1 from authorisations a where a.file_id=f.id) returning storage_key""", [ctx.org_id, ATTACHED[table], id, file_id])
    for f in gone: await storage().delete(f["storage_key"])


def router_for(res: Resource) -> APIRouter:
    router = APIRouter(prefix=f"/{res.path}", tags=[res.path])
    fields = res.model.model_fields
    Patch = create_model(f"{res.model.__name__}Patch", __base__=In, **{k: (f.annotation | None if f.annotation else Any, None) for k, f in fields.items()})
    table = sql.Identifier(res.table)
    filterable = {k for k, f in fields.items()} | {"is_demo", "import_id", "incident_id", "case_id", "file_id"} | set(res.filters)

    @router.get("", name=f"list_{res.table}")
    async def list_records(ctx: C, request: Request, q: str | None = Query(None, max_length=200), limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0, le=100_000)):
        where, params = [sql.SQL("true")], {}
        if not res.personal: where.append(sql.SQL("t.org_id = %(org)s")); params["org"] = ctx.org_id
        for key, value in request.query_params.items():
            if key in ("q", "limit", "offset"): continue
            if key not in filterable or (key not in fields and res.personal): raise HTTPException(422, f"Cannot filter by {key}")
            values = value.split(",")[:20]
            where.append(sql.SQL("t.{}::text = any({})").format(sql.Identifier(key), sql.Placeholder(f"f_{key}"))); params[f"f_{key}"] = values
        if q:
            params["q"] = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            where.append(sql.SQL("({})").format(sql.SQL(" or ").join(sql.SQL("t.{} ilike %(q)s").format(sql.Identifier(c)) for c in res.search)))
        cond = sql.SQL(" and ").join(where)
        try:
            total = (await one(ctx.conn, sql.SQL("select count(*) n from public.{} t where {}").format(table, cond), params))["n"]
            # Order expressions are fixed per resource, but joined names can shadow columns, so sort inside a subquery.
            query = sql.SQL("with t as (select t.*, row_number() over (order by {}, t.id) n__ from public.{} t where {} order by n__ limit %(limit)s offset %(offset)s) ").format(sql.SQL(res.order), table, cond)
            inner = _select(res).as_string(ctx.conn).replace(f'public."{res.table}" t', "t", 1)
            rows = await many(ctx.conn, query + sql.SQL(inner + " order by t.n__"), {**params, "limit": limit, "offset": offset})
        except psycopg.errors.UndefinedColumn: raise HTTPException(422, "Unknown filter") from None
        for r in rows:
            for h in (*res.hide, "n__"): r.pop(h, None)
        return {"items": rows, "total": total}

    @router.get("/{id}", name=f"get_{res.table}")
    async def get_record(ctx: C, id: UUID):
        row = await one(ctx.conn, _select(res) + sql.SQL(" where t.id = %s"), [id])
        if not row or (not res.personal and str(row["org_id"]) != ctx.org_id): raise HTTPException(404, "Not found")
        row.pop("search", None)
        return row

    if res.create:
        @router.post("", status_code=201, name=f"create_{res.table}")
        async def create_record(ctx: C, body: res.model):  # type: ignore[name-defined]
            if not res.personal: ctx.require(res.write)
            values = body.model_dump(exclude_unset=True)
            await before_write(ctx, res, values, None)
            if not res.personal: values |= {"org_id": ctx.org_id, "created_by": ctx.user_id}
            try: row = await one(ctx.conn, insert_sql(res.table, _values(values)), _values(values))
            except psycopg.errors.Error as e: raise friendly(e) from None
            if not res.personal: await ctx.audit(f"{res.table}.created", res.table, row["id"])
            row.pop("search", None)
            return row

    @router.patch("/{id}", name=f"update_{res.table}")
    async def update_record(ctx: C, id: UUID, body: Patch):  # type: ignore[valid-type]
        if not res.personal: ctx.require(res.write)
        values = body.model_dump(exclude_unset=True)
        if not values: raise HTTPException(422, "Nothing to change")
        current = await one(ctx.conn, sql.SQL("select * from public.{} where id = %s").format(table), [id])
        if not current or (not res.personal and str(current["org_id"]) != ctx.org_id): raise HTTPException(404, "Not found")
        if res.table == "evidence" and current["status"] == "disposed": raise HTTPException(409, "This item has been disposed of. Its record can no longer be changed.")
        # A patch may clear optional fields but must leave a valid record.
        try: res.model.model_validate({**{k: v for k, v in current.items() if k in fields}, **values})
        except _VE as e:
            raise HTTPException(422, "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())) from None
        await before_write(ctx, res, values, current)
        try: row = await one(ctx.conn, update_sql(res.table, _values(values)), {**_values(values), "__id": id})
        except psycopg.errors.Error as e: raise friendly(e) from None
        if not row: raise HTTPException(403, "Your role does not allow this")
        if not res.personal: await ctx.audit(f"{res.table}.updated", res.table, id, fields=sorted(values))
        row.pop("search", None)
        return row

    if res.delete:
        @router.delete("/{id}", status_code=204, name=f"delete_{res.table}")
        async def delete_record(ctx: C, id: UUID):
            if not res.personal: ctx.require("records.delete"); ctx.require(res.write)
            children = await many(ctx.conn, "select id from findings where engagement_id=%s", [id]) if res.table == "engagements" else []
            try: row = await one(ctx.conn, sql.SQL("delete from public.{} where id = %s{} returning *").format(table, sql.SQL("") if res.personal else sql.SQL(" and org_id = {}").format(sql.Literal(ctx.org_id))), [id])
            except psycopg.errors.Error as e: raise friendly(e) from None
            if not row: raise HTTPException(404, "Not found")
            if res.table in ATTACHED: await drop_files(ctx, res.table, id, row.get("file_id"))
            for f in children: await drop_files(ctx, "findings", f["id"], None)
            if not res.personal: await ctx.audit(f"{res.table}.deleted", res.table, id)
    return router


routers = [router_for(r) for r in R]
