"""Users, invitations and sessions, on top of Supabase Auth's admin API."""
import hashlib
import secrets
import time
from typing import Any

import httpx
import jwt
from fastapi import HTTPException

from .config import settings
from .db import one, system_tx


def _service_headers() -> dict[str, str]:
    s = settings()
    if s.service_role_key: key = s.service_role_key.get_secret_value()
    elif s.jwt_secret: key = jwt.encode({"role": "service_role", "iss": "blackforge-local", "exp": int(time.time()) + 60}, s.jwt_secret.get_secret_value(), "HS256")
    else: raise HTTPException(503, "BF_SERVICE_ROLE_KEY is not configured")
    return {"authorization": f"Bearer {key}", "apikey": key}


async def auth_admin(method: str, path: str, json: Any = None) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.request(method, settings().auth_url + path, json=json, headers=_service_headers())
    if r.status_code >= 400:
        body = r.json() if "json" in r.headers.get("content-type", "") else {}
        if body.get("error_code") in ("email_exists", "user_already_exists"): raise HTTPException(409, "An account with that email already exists")
        if body.get("error_code") == "weak_password": raise HTTPException(422, "Choose a stronger password of at least 12 characters")
        raise HTTPException(502, "The authentication service refused the request")
    return r.json() if r.content else {}


async def provision_user(email: str, password: str, name: str, *, organisation: str | None = None, org_id: str | None = None, role: str = "owner") -> str:
    user = await auth_admin("POST", "/admin/users", {"email": email, "password": password, "email_confirm": True})
    try:
        async with system_tx(user["id"]) as c:
            await c.execute("insert into profiles (id, display_name) values (%s,%s)", [user["id"], name[:120]])
            if organisation: org_id = (await one(c, "insert into organisations (name) values (%s) returning id::text", [organisation]))["id"]
            await c.execute("insert into memberships values (%s,%s,%s)", [org_id, user["id"], role])
            await c.execute("select app.audit(%s,'member.joined','user',%s)", [org_id, user["id"]])
            if organisation:
                from .automation import install_defaults
                await install_defaults(c, org_id)
    except BaseException:
        await auth_admin("DELETE", f"/admin/users/{user['id']}"); raise
    return user["id"]


def new_invite_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str: return hashlib.sha256(token.encode()).hexdigest()
