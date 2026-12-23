"""Account, workspace administration, files, notifications, search, audit, export."""
import json
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg.errors
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import Field
from starlette.background import BackgroundTask

from ..accounts import auth_admin, hash_token, new_invite_token, provision_user
from ..auth import Admin, C, Reader, Writer, needs
from ..config import settings
from ..db import many, one, system_tx
from ..resources import RESOURCES, In, friendly
from ..storage import check_name, new_key, receive, safe_name, sign, storage, unsign

router = APIRouter(tags=["platform"])
Auditor = needs("audit.read")


@router.get("/me")
async def me(ctx: C):
    p = await one(ctx.conn, "select display_name, timezone, preferences from profiles where id=app.uid()")
    o = await one(ctx.conn, "select id, name, storage_quota_bytes from organisations where id=%s", [ctx.org_id])
    u = await one(ctx.conn, "select count(*) n from notifications where org_id=%s and read_at is null", [ctx.org_id])
    return {"id": ctx.user_id, "email": ctx.email, **p, "organisation": o, "role": ctx.role, "permissions": sorted(ctx.permissions), "unread": u["n"], "session_id": ctx.claims.get("session_id")}


class ProfileIn(In): display_name: Annotated[str, Field(max_length=120)] | None = None; timezone: str | None = None; preferences: dict[str, Any] | None = None
@router.patch("/me")
async def update_me(ctx: C, body: ProfileIn):
    if body.timezone:
        try: ZoneInfo(body.timezone)
        except (KeyError, ValueError, OSError): raise HTTPException(422, "Unknown time zone") from None
    if body.preferences and len(json.dumps(body.preferences)) > 20_000: raise HTTPException(422, "Too many preferences")
    await ctx.conn.execute("update profiles set display_name=coalesce(%s,display_name), timezone=coalesce(%s,timezone), preferences=preferences || %s where id=app.uid()", [body.display_name, body.timezone, json.dumps(body.preferences or {})])
    return await me(ctx)


@router.get("/me/sessions")
async def sessions(ctx: C):
    async with system_tx() as c: rows = await many(c, "select * from app.sessions_of(%s)", [ctx.user_id])
    return {"items": [r | {"current": str(r["id"]) == ctx.claims.get("session_id")} for r in rows]}


@router.delete("/me/sessions/{id}", status_code=204)
async def revoke_session(ctx: C, id: UUID):
    async with system_tx() as c: gone = (await one(c, "select app.revoke_session(%s,%s) ok", [ctx.user_id, id]))["ok"]
    if not gone: raise HTTPException(404, "Session not found")
    await ctx.audit("session.revoked", "session", id)


@router.get("/me/export")
async def export_me(ctx: Reader):
    """Everything this account can read, as one JSON document. Files are listed, not embedded."""
    out: dict[str, Any] = {"exported_at": datetime.now(UTC), "format": "blackforge-export-1", "profile": await me(ctx)}
    for r in RESOURCES.values():
        from psycopg import sql
        rows = await many(ctx.conn, sql.SQL("select * from public.{} limit 50000").format(sql.Identifier(r.table)))
        for x in rows: x.pop("search", None); x.pop("packets", None)
        out[r.table] = rows
    for t in ("custody_events", "files", "reports", "lesson_progress", "question_attempts", "lab_attempts", "xp_events", "ai_conversations", "ai_messages"):
        out[t] = await many(ctx.conn, f"select * from public.{t} limit 50000")  # noqa: S608 - fixed names
    for x in out["files"]: x.pop("storage_key")
    await ctx.audit("data.exported", "user", ctx.user_id)
    return out


class DeleteMe(In): confirm: str
@router.post("/me/delete", status_code=204)
async def delete_me(ctx: C, body: DeleteMe):
    if body.confirm.strip().lower() != ctx.email.lower(): raise HTTPException(422, "Type your email address to confirm")
    async with system_tx(ctx.user_id) as c:
        solo = await many(c, "select org_id::text o from memberships m where user_id=%s and role='owner' and not exists (select 1 from memberships x where x.org_id=m.org_id and x.role='owner' and x.user_id<>m.user_id)", [ctx.user_id])
        for s in solo:
            if (await one(c, "select count(*) n from memberships where org_id=%s", [s["o"]]))["n"] > 1: raise HTTPException(409, "Make someone else an owner before deleting your account")
            for f in await many(c, "select storage_key from files where org_id=%s", [s["o"]]): await storage().delete(f["storage_key"])
            await c.execute("delete from organisations where id=%s", [s["o"]])
    await auth_admin("DELETE", f"/admin/users/{ctx.user_id}")


# --- Members and invitations ---
@router.get("/members")
async def members(ctx: Reader):
    async with system_tx() as c: return {"items": await many(c, "select id, role, created_at, display_name, email from app.directory(%s)", [ctx.org_id])}


class RoleIn(In): role: Annotated[str, Field(pattern="^(owner|admin|analyst|viewer)$")]
@router.patch("/members/{id}")
async def set_role(ctx: Admin, id: UUID, body: RoleIn):
    async with system_tx(ctx.user_id) as c:
        await c.execute("select 1 from organisations where id=%s for update", [ctx.org_id])
        cur = await one(c, "select role from memberships where org_id=%s and user_id=%s", [ctx.org_id, id])
        if not cur: raise HTTPException(404, "Member not found")
        if "owner" in (cur["role"], body.role) and ctx.role != "owner": raise HTTPException(403, "Only an owner can change ownership")
        if cur["role"] == "owner" and body.role != "owner" and (await one(c, "select count(*) n from memberships where org_id=%s and role='owner'", [ctx.org_id]))["n"] == 1: raise HTTPException(409, "A workspace needs at least one owner")
        await c.execute("update memberships set role=%s where org_id=%s and user_id=%s", [body.role, ctx.org_id, id])
    await ctx.audit("member.role_changed", "user", id, before=cur["role"], after=body.role)
    return {"id": id, "role": body.role}


@router.delete("/members/{id}", status_code=204)
async def remove_member(ctx: Admin, id: UUID):
    if str(id) == ctx.user_id: raise HTTPException(409, "Use account deletion to remove yourself")
    async with system_tx(ctx.user_id) as c:
        row = await one(c, "delete from memberships where org_id=%s and user_id=%s and role<>'owner' returning 1 ok", [ctx.org_id, id])
        if not row: raise HTTPException(409, "Owners cannot be removed. Change their role first.")
    await ctx.audit("member.removed", "user", id)


class InviteIn(In): email: Annotated[str, Field(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]; role: Annotated[str, Field(pattern="^(admin|analyst|viewer)$")] = "analyst"
@router.get("/invitations")
async def invitations(ctx: Admin): return {"items": await many(ctx.conn, "select id, email, role, expires_at, accepted_at, revoked_at, created_at from invitations where org_id=%s order by created_at desc limit 100", [ctx.org_id])}


@router.post("/invitations", status_code=201)
async def invite(ctx: Admin, body: InviteIn):
    token, digest = new_invite_token()
    async with system_tx(ctx.user_id) as c:
        row = await one(c, "insert into invitations (org_id, email, role, token_hash, invited_by, expires_at) values (%s,lower(%s),%s,%s,%s,%s) returning id, email, role, expires_at", [ctx.org_id, body.email, body.role, digest, ctx.user_id, datetime.now(UTC) + timedelta(days=3)])
    await ctx.audit("invitation.created", "invitation", row["id"], role=body.role)
    # Shown once. Only the hash is stored.
    return row | {"url": f"{settings().web_origin}/invite#{token}"}


@router.delete("/invitations/{id}", status_code=204)
async def revoke_invite(ctx: Admin, id: UUID):
    async with system_tx(ctx.user_id) as c: await c.execute("update invitations set revoked_at=now() where id=%s and org_id=%s and accepted_at is null", [id, ctx.org_id])
    await ctx.audit("invitation.revoked", "invitation", id)


class AcceptIn(In): token: Annotated[str, Field(min_length=20, max_length=100)]; password: Annotated[str, Field(min_length=12, max_length=72)]; name: Annotated[str, Field(min_length=1, max_length=120)]
@router.post("/public/invitations/accept", status_code=201)
async def accept(body: AcceptIn):
    """The only unauthenticated write. The token is single use, checked by hash, and claimed before the account exists."""
    async with system_tx() as c:
        inv = await one(c, "update invitations set accepted_at=now() where token_hash=%s and accepted_at is null and revoked_at is null and expires_at > now() returning *", [hash_token(body.token)])
    if not inv: raise HTTPException(410, "This invitation has expired or has already been used. Ask for a new one.")
    try: await provision_user(inv["email"], body.password, body.name, org_id=str(inv["org_id"]), role=inv["role"])
    except BaseException:
        async with system_tx() as c: await c.execute("update invitations set accepted_at=null where id=%s", [inv["id"]])
        raise
    return {"email": inv["email"]}


# --- Files ---
class TicketIn(In): name: Annotated[str, Field(min_length=1, max_length=255)]; size: Annotated[int, Field(gt=0)]; purpose: Annotated[str, Field(pattern="^(attachment|evidence|log|capture|authorisation|import)$")] = "attachment"; entity_type: Annotated[str, Field(pattern="^(engagement|finding|incident|case|kb_article|capture)$")] | None = None; entity_id: UUID | None = None
async def quota_left(ctx) -> int:
    r = await one(ctx.conn, "select storage_quota_bytes - coalesce((select sum(size_bytes) from files where org_id=o.id),0) n from organisations o where id=%s", [ctx.org_id]); return int(r["n"])


@router.post("/files/tickets", status_code=201)
async def ticket(ctx: Writer, body: TicketIn):
    check_name(body.name)
    if body.size > settings().max_upload_bytes: raise HTTPException(413, f"Files can be up to {settings().max_upload_bytes // 1024 // 1024} MB")
    if body.size > await quota_left(ctx): raise HTTPException(413, "This would exceed the workspace storage quota")
    token = sign({"p": "up", "org": ctx.org_id, "user": ctx.user_id, "name": safe_name(body.name), "size": body.size, "purpose": body.purpose, "et": body.entity_type, "eid": str(body.entity_id) if body.entity_id else None}, 300)
    return {"url": f"{settings().api_public_url}/v1/files/upload", "token": token, "expires_in": 300}


@router.put("/files/upload", status_code=201)
async def upload(request: Request):
    """Authorised by the ticket alone, so the browser never needs a session token on this origin."""
    t = unsign(request.headers.get("x-upload-ticket", ""), "up")
    path, size, digest = await receive(request.stream(), min(int(t["size"]), settings().max_upload_bytes), check_name(t["name"]))
    try:
        key = new_key(t["org"]); await storage().put(key, path)
        try:
            async with system_tx(t["user"]) as c:
                await one(c, "select pg_advisory_xact_lock(hashtextextended(%s, 3))", [t["org"]])
                left = await one(c, "select storage_quota_bytes - coalesce((select sum(size_bytes) from files where org_id=o.id),0) n from organisations o where id=%s", [t["org"]])
                if size > left["n"]: raise HTTPException(413, "This would exceed the workspace storage quota")
                # The nonce makes a ticket single use.
                await c.execute("insert into app.used_tickets (nonce) values (%s)", [t["n"]])
                row = await one(c, "insert into files (org_id, created_by, storage_key, original_name, size_bytes, sha256, purpose, entity_type, entity_id) values (%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id, original_name, size_bytes, sha256, purpose, created_at",
                                [t["org"], t["user"], key, t["name"], size, digest, t["purpose"], t["et"], t["eid"]])
                await c.execute("select app.audit(%s,'file.uploaded','files',%s,%s)", [t["org"], str(row["id"]), json.dumps({"sha256": digest, "size": size})])
                return row
        except psycopg.errors.UniqueViolation: await storage().delete(key); raise HTTPException(409, "This upload link has already been used") from None
        except BaseException: await storage().delete(key); raise
    finally: path.unlink(missing_ok=True)


@router.get("/files")
async def files(ctx: Reader, entity_type: str | None = None, entity_id: UUID | None = None, purpose: str | None = None):
    rows = await many(ctx.conn, "select id, original_name, size_bytes, sha256, purpose, entity_type, entity_id, created_at, is_demo from files where org_id=%s and (%s::text is null or entity_type=%s) and (%s::uuid is null or entity_id=%s) and (%s::text is null or purpose=%s) order by created_at desc limit 500", [ctx.org_id, entity_type, entity_type, entity_id, entity_id, purpose, purpose])
    return {"items": rows, "total": len(rows)}


@router.post("/files/{id}/link")
async def link(ctx: Reader, id: UUID):
    f = await one(ctx.conn, "select f.id, e.id evidence from files f left join evidence e on e.file_id=f.id where f.id=%s and f.org_id=%s", [id, ctx.org_id])
    if not f: raise HTTPException(404, "File not found")
    if f["evidence"]:
        ctx.require("evidence.manage")
        await ctx.conn.execute("insert into custody_events (org_id, evidence_id, action, reason) values (%s,%s,'downloaded','Download link issued')", [ctx.org_id, f["evidence"]])
    await ctx.audit("file.link_issued", "files", id)
    return {"url": f"{settings().api_public_url}/v1/files/download?token={sign({'p': 'down', 'f': str(id), 'org': ctx.org_id}, 60)}", "expires_in": 60}


@router.get("/files/download")
async def download(token: str):
    import tempfile
    from pathlib import Path
    t = unsign(token, "down")
    async with system_tx() as c: f = await one(c, "select * from files where id=%s and org_id=%s", [t["f"], t["org"]])
    if not f: raise HTTPException(404, "File not found")
    with tempfile.NamedTemporaryFile(prefix="bf-", delete=False) as tmp: path = Path(tmp.name)
    await storage().fetch(f["storage_key"], path)
    return FileResponse(path, filename=f["original_name"], media_type="application/octet-stream", content_disposition_type="attachment", headers={"content-security-policy": "sandbox; default-src 'none'"}, background=BackgroundTask(path.unlink, missing_ok=True))


@router.delete("/files/{id}", status_code=204)
async def delete_file(ctx: Writer, id: UUID):
    ctx.require("records.delete")
    try: f = await one(ctx.conn, "delete from files where id=%s and org_id=%s returning storage_key", [id, ctx.org_id])
    except psycopg.errors.Error as e: raise friendly(e) from None
    if not f: raise HTTPException(404, "File not found")
    await storage().delete(f["storage_key"]); await ctx.audit("file.deleted", "files", id)


@router.get("/usage")
async def usage(ctx: Reader):
    s = await one(ctx.conn, "select coalesce(sum(size_bytes),0)::bigint bytes, count(*) files from files where org_id=%s", [ctx.org_id])
    q = await one(ctx.conn, "select storage_quota_bytes q from organisations where id=%s", [ctx.org_id])
    j = await one(ctx.conn, "select count(*) n from jobs where org_id=%s and created_at > date_trunc('month', now())", [ctx.org_id])
    d = await one(ctx.conn, "select pg_database_size(current_database())::bigint n")
    return {"storage_bytes": s["bytes"], "storage_files": s["files"], "storage_quota_bytes": q["q"], "jobs_this_month": j["n"], "database_bytes": d["n"], "backup": {"status": "not_monitored", "detail": "Backups are run by Supabase. Check them there; this app cannot see them."}}


# --- Notifications, audit, search ---
@router.get("/notifications")
async def notifications(ctx: C): return {"items": await many(ctx.conn, "select id, kind, title, body, href, read_at, created_at from notifications where org_id=%s order by created_at desc limit 60", [ctx.org_id])}
class ReadIn(In): ids: Annotated[list[UUID], Field(max_length=100)] | None = None
@router.post("/notifications/read", status_code=204)
async def read(ctx: C, body: ReadIn): await ctx.conn.execute("update notifications set read_at=now() where read_at is null and org_id=%s and (%s::uuid[] is null or id = any(%s))", [ctx.org_id, body.ids, body.ids])


@router.get("/audit")
async def audit(ctx: Auditor, before: int | None = None, action: str | None = None):
    async with system_tx() as c: names = {str(r["id"]): r["display_name"] or r["email"] for r in await many(c, "select id, email, display_name from app.directory(%s)", [ctx.org_id])}
    rows = await many(ctx.conn, "select id, actor_id, action, entity_type, entity_id, detail, created_at from audit_events where org_id=%s and (%s::bigint is null or id < %s) and (%s::text is null or action like %s || '%%') order by id desc limit 100", [ctx.org_id, before, before, action, action])
    return {"items": [r | {"actor": names.get(str(r["actor_id"]), "System" if not r["actor_id"] else "Former member")} for r in rows]}
@router.get("/audit/verify")
async def verify_audit(ctx: Auditor):
    bad = (await one(ctx.conn, "select app.audit_verify(%s) id", [ctx.org_id]))["id"]; n = (await one(ctx.conn, "select count(*) n from audit_events where org_id=%s", [ctx.org_id]))["n"]
    return {"intact": bad is None, "first_bad_id": bad, "events": n}


@router.get("/search")
async def search(ctx: Reader, q: str):
    q = q.strip()[:120]
    if len(q) < 2: return {"items": []}
    like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    return {"items": await many(ctx.conn, """
      (select 'Engagement' kind, id::text, name title, status sub, '/engagements/'||id href from engagements where org_id=%(o)s and name ilike %(q)s limit 5) union all
      (select 'Finding', id::text, title, severity::text, '/findings/'||id from findings where org_id=%(o)s and title ilike %(q)s limit 6) union all
      (select 'Incident', id::text, reference||' '||title, status, '/soc/incidents/'||id from incidents where org_id=%(o)s and (title ilike %(q)s or reference ilike %(q)s) limit 5) union all
      (select 'Case', id::text, reference||' '||title, status, '/forensics/'||id from cases where org_id=%(o)s and (title ilike %(q)s or reference ilike %(q)s) limit 5) union all
      (select 'Evidence', id::text, reference||' '||title, status, '/forensics/evidence/'||id from evidence where org_id=%(o)s and (title ilike %(q)s or reference ilike %(q)s or sha256 = lower(%(raw)s)) limit 5) union all
      (select 'Article', id::text, title, kind, '/knowledge/'||id from kb_articles where org_id=%(o)s and (title ilike %(q)s or search @@ websearch_to_tsquery('english', %(raw)s)) limit 6) union all
      (select 'Advisory', id::text, external_id||' '||title, coalesce(severity,'not scored'), '/intel/'||id from advisories where external_id ilike %(q)s or title ilike %(q)s order by published_at desc nulls last limit 5) union all
      (select 'Lesson', slug, title, path_slug, '/academy/'||path_slug||'/'||slug from lessons where title ilike %(q)s limit 5) union all
      (select 'Lab', slug, title, level, '/labs/'||slug from labs where title ilike %(q)s limit 4)""", {"o": ctx.org_id, "q": like, "raw": q})}


# --- Toolkit: which tool and when, never what was typed ---
Slug = Annotated[str, Field(pattern=r"^[a-z0-9-]{1,80}$")]
class ToolIn(In): slug: Slug
@router.get("/tools")
async def tools(ctx: C):
    return {"favourites": [r["slug"] for r in await many(ctx.conn, "select slug from tool_favourites where user_id=app.uid() order by created_at")], "recent": [r["slug"] for r in await many(ctx.conn, "select slug from tool_usage where user_id=app.uid() group by slug order by max(used_at) desc limit 8")]}
@router.post("/tools/used", status_code=204)
async def used(ctx: C, body: ToolIn): await ctx.conn.execute("insert into tool_usage (slug) values (%s)", [body.slug])
@router.put("/tools/favourites/{slug}", status_code=204)
async def fav(ctx: C, slug: Slug): await ctx.conn.execute("insert into tool_favourites (slug) values (%s) on conflict do nothing", [slug])
@router.delete("/tools/favourites/{slug}", status_code=204)
async def unfav(ctx: C, slug: Slug): await ctx.conn.execute("delete from tool_favourites where user_id=app.uid() and slug=%s", [slug])
@router.delete("/tools/history", status_code=204)
async def clear_history(ctx: C): await ctx.conn.execute("delete from tool_usage where user_id=app.uid()")


# --- Demonstration data ---
@router.post("/demo", status_code=202)
async def add_demo(ctx: Admin):
    from ..demo import seed
    if (await one(ctx.conn, "select exists (select 1 from engagements where org_id=%s and is_demo) x", [ctx.org_id]))["x"]: raise HTTPException(409, "Demonstration data is already loaded")
    await seed(ctx.org_id, ctx.user_id); await ctx.audit("demo.loaded"); return {"ok": True}
@router.delete("/demo", status_code=204)
async def drop_demo(ctx: Admin):
    from ..demo import remove
    await remove(ctx.org_id, ctx.user_id); await ctx.audit("demo.removed")
