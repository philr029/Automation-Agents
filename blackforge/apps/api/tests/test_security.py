import asyncio
import json
import os

import httpx
import psycopg
import pytest

from blackforge.db import many, one, system_tx, user_tx


async def test_every_route_needs_mfa(app, make_user):
    """Walks the OpenAPI document, so a new endpoint cannot be added without protection."""
    u = await make_user(mfa=False)
    public = {"/healthz", "/v1/public/invitations/accept", "/v1/files/upload", "/v1/files/download"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://api") as c:
        checked = 0
        for path, ops in app.openapi()["paths"].items():
            if path in public: continue
            url = path.replace("{id}", "00000000-0000-0000-0000-000000000000")
            for method in ops:
                assert (await c.request(method, url, json={})).status_code == 401, (method, path)
                assert (await c.request(method, url, json={}, headers={"authorization": f"Bearer {u.aal1}"})).status_code == 403, (method, path); checked += 1
    assert checked > 150


async def test_forged_and_anonymous_tokens(app):
    import time

    import jwt
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://api") as c:
        body = {"sub": "00000000-0000-0000-0000-000000000000", "aud": "authenticated", "role": "authenticated", "aal": "aal2", "exp": time.time() + 60}
        for t in (jwt.encode(body, "wrong" * 10, "HS256"), jwt.encode(body, None, "none"), jwt.encode({**body, "exp": 1}, os.environ["BF_JWT_SECRET"], "HS256"), jwt.encode({**body, "role": "service_role"}, os.environ["BF_JWT_SECRET"], "HS256"), jwt.encode(body, os.environ["BF_JWT_SECRET"], "HS256")):
            assert (await c.get("/v1/me", headers={"authorization": f"Bearer {t}"})).status_code == 401


async def test_session_revocation_is_immediate(make_user):
    u = await make_user(); me = await u.get("/me"); s = await u.get("/me/sessions"); assert [x["current"] for x in s["items"]] == [True]
    await u.delete(f"/me/sessions/{me['session_id']}"); await u.get("/me", 401)


async def test_organisations_are_isolated(owner, stranger):
    e = await owner.post("/engagements", {"name": "Private"}); f = await owner.post("/findings", {"title": "Secret weakness", "engagement_id": e["id"]}); n = await owner.post("/kb/articles", {"title": "Secret article", "body": "zanzibar"})
    up = await owner.upload(b"private", "a.txt"); inc = await owner.post("/incidents", {"title": "Secret incident"})
    for p in (f"/engagements/{e['id']}", f"/findings/{f['id']}", f"/kb/articles/{n['id']}", f"/kb/articles/{n['id']}/context", f"/incidents/{inc['id']}"): await stranger.get(p, 404)
    await stranger.patch(f"/findings/{f['id']}", {"title": "x"}, 404); await stranger.delete(f"/findings/{f['id']}", 404); await stranger.post(f"/files/{up['id']}/link", expect=404); await stranger.delete(f"/files/{up['id']}", 404)
    assert not (await stranger.get("/findings"))["total"] and not (await stranger.get("/search?q=secret weakness"))["items"] and not (await stranger.get("/kb/search?q=zanzibar"))["items"]
    # Linking to another organisation's record is refused even when the id is known.
    await stranger.post("/findings", {"title": "Cross link", "engagement_id": e["id"]}, 409)
    await stranger.get("/findings", 403, headers={"x-bf-org": owner.org})


async def test_rls_holds_without_the_api(owner, stranger):
    """Direct SQL with a stranger's claims, as Supabase's Data API would run it."""
    await owner.post("/findings", {"title": "Direct"})
    claims = {"sub": stranger.id, "aal": "aal2", "role": "authenticated"}
    async with user_tx(claims) as c:
        for t in [r["tablename"] for r in await many(c, "select tablename from pg_tables where schemaname='public'")]:
            cols = {r["column_name"] for r in await many(c, "select column_name from information_schema.columns where table_schema='public' and table_name=%s", [t])}
            if "org_id" not in cols: continue
            assert not await many(c, f"select 1 from public.{t} where org_id=%s", [owner.org]), t
    async with user_tx({"sub": owner.id, "aal": "aal1", "role": "authenticated"}) as c: assert not await many(c, "select 1 from findings")
    for stmt in ("select * from question_answers", "select * from lab_answers", "insert into xp_events (reason, ref, amount) values ('x','x',99999)", "update memberships set role='owner'", "delete from audit_events", f"insert into findings (org_id, title) values ('{owner.org}','x')", f"select app.audit('{owner.org}','forged',null,null)"):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            async with user_tx(claims) as c: await c.execute(stmt)


async def test_roles(owner, make_user):
    viewer, analyst = await make_user("viewer", owner.org), await make_user("analyst", owner.org)
    f = await owner.post("/findings", {"title": "Role check"}); await viewer.get(f"/findings/{f['id']}")
    await viewer.post("/findings", {"title": "no"}, 403); await viewer.patch(f"/findings/{f['id']}", {"title": "no"}, 403); await viewer.post("/ai/chat", {"message": "hi"}, 403)
    await analyst.patch(f"/findings/{f['id']}", {"title": "yes"})
    for m, p, b in (("POST", "/invitations", {"email": "a@example.com"}), ("PATCH", f"/members/{viewer.id}", {"role": "admin"}), ("DELETE", f"/members/{viewer.id}", None), ("PUT", "/ai/policy", {"enabled": True, "monthly_budget_usd": 1000}), ("PUT", "/intel/feeds/nvd", {"enabled": True}), ("POST", "/demo", None)): await analyst.call(m, p, 403, json=b)
    await owner.call("PATCH", f"/members/{owner.id}", 409, json={"role": "viewer"}); await owner.delete(f"/members/{viewer.id}"); await viewer.get("/findings", 403)


async def test_invitation_is_single_use(app, owner):
    from .conftest import PASSWORD, User
    i = await owner.post("/invitations", {"email": "new-person@example.com", "role": "analyst"}); token = i["url"].split("#")[1]
    async with system_tx() as c: assert token not in json.dumps(await many(c, "select * from invitations"), default=str)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://api") as c:
        body = {"token": token, "password": PASSWORD, "name": "New Person"}
        assert (await c.post("/v1/public/invitations/accept", json={**body, "password": "short"})).status_code == 422
        codes = sorted(r.status_code for r in await asyncio.gather(*(c.post("/v1/public/invitations/accept", json=body) for _ in range(3)))); assert codes == [201, 410, 410]
    u = await User(app, "new-person@example.com").sign_in(); assert (await u.get("/me"))["role"] == "analyst"


async def test_audit_chain_detects_tampering(make_user):
    u = await make_user()
    for i in range(3): await u.post("/tasks", {"title": f"t{i}"})
    v = await u.get("/audit/verify"); assert v["intact"] and v["events"] >= 4
    with pytest.raises(psycopg.errors.RestrictViolation):
        async with system_tx() as c: await c.execute("update audit_events set action='x' where org_id=%s", [u.org])
    with psycopg.connect(os.environ["BF_DATABASE_URL"]) as c:  # a database superuser can still alter rows, which the chain exposes
        c.execute("alter table audit_events disable trigger append_only"); bad = c.execute("update audit_events set action='tampered' where id=(select id from audit_events where org_id=%s order by id desc limit 1) returning id", [u.org]).fetchone()[0]; c.execute("alter table audit_events enable trigger append_only")
    assert (await u.get("/audit/verify"))["first_bad_id"] == bad


async def test_audit_chain_survives_simultaneous_writes(make_user):
    import threading
    u = await make_user()

    def write() -> None:
        with psycopg.connect(os.environ["BF_DATABASE_URL"], autocommit=True) as c:
            for _ in range(40): c.execute("insert into audit_events (org_id, action, hash) values (%s,'load.test','')", [u.org])
    ts = [threading.Thread(target=write) for _ in range(6)]; [t.start() for t in ts]; [t.join() for t in ts]
    v = await u.get("/audit/verify"); assert v["intact"] and v["events"] >= 240


async def test_validation_errors_do_not_echo_input(owner, caplog):
    r = await owner.http.post("/v1/public/invitations/accept", json={"token": "hunter2-secret", "password": "hunter2", "name": "x"}); assert r.status_code == 422 and "hunter2" not in r.text and "hunter2" not in caplog.text
    r = await owner.http.get("/v1/search?q=hunter2"); assert "hunter2" not in caplog.text and r.headers["cache-control"] == "no-store" and "default-src 'none'" in r.headers["content-security-policy"]


async def test_limits(owner):
    from blackforge.main import Limiter
    lim = Limiter(size=3); assert [lim.allow("a", 2) for _ in range(3)] == [True, True, False]
    for k in "bcde": lim.allow(k, 1)
    assert len(lim.hits) <= 4
    r = await owner.http.post("/v1/tasks", content=b"x" * (5 * 1024 * 1024)); assert r.status_code == 413
    r = await owner.http.get("/v1/me", headers={"origin": "https://evil.example"}); assert "access-control-allow-origin" not in r.headers


async def test_export_and_account_deletion(make_user):
    u = await make_user(); await u.post("/findings", {"title": "Exported"}); await u.upload(b"bye", "a.txt"); c_ = await u.post("/cases", {"title": "C"}); f = await u.upload(b"evidence", "e.txt", "evidence"); await u.post("/evidence", {"title": "E", "file_id": f["id"], "case_id": c_["id"]})
    x = await u.get("/me/export"); assert x["findings"][0]["title"] == "Exported" and "storage_key" not in json.dumps(x)
    await u.post("/me/delete", {"confirm": "wrong"}, 422); await u.post("/me/delete", {"confirm": u.email}, 204); await u.get("/me", 401)
    async with system_tx() as c: assert not await one(c, "select 1 from organisations where id=%s", [u.org]) and not await many(c, "select 1 from files where org_id=%s", [u.org]) and not await one(c, "select 1 from profiles where id=%s", [u.id])
