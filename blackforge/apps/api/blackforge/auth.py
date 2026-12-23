"""Request identity: verifies Supabase JWTs, then requires MFA and a live session."""
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any

import jwt
from fastapi import Depends, HTTPException, Request
from psycopg import AsyncConnection

from .config import settings
from .db import many, one, user_tx


@lru_cache
def _jwks() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{settings().auth_url}/.well-known/jwks.json", cache_keys=True, lifespan=600)


def decode(token: str) -> dict[str, Any]:
    s = settings()
    options = {"require": ["exp", "sub", "aud"]}
    if s.jwt_secret:
        return jwt.decode(token, s.jwt_secret.get_secret_value(), algorithms=["HS256"], audience="authenticated", options=options)
    return jwt.decode(token, _jwks().get_signing_key_from_jwt(token).key, algorithms=["ES256", "RS256"], audience="authenticated", options=options)


@dataclass
class Ctx:
    """One authenticated request: a transaction running under RLS, and who is asking."""
    conn: AsyncConnection
    user_id: str
    email: str
    org_id: str
    role: str
    permissions: frozenset[str]
    claims: dict[str, Any]

    def require(self, permission: str) -> None:
        if permission not in self.permissions:
            raise HTTPException(403, "Your role does not allow this")

    async def audit(self, action: str, entity_type: str | None = None, entity_id: Any = None, **detail: Any) -> None:
        import json
        await self.conn.execute("select app.audit(%s,%s,%s,%s,%s)",
                                [self.org_id, action, entity_type, str(entity_id) if entity_id else None, json.dumps(detail, default=str)])


def claims_from(request: Request) -> dict[str, Any]:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token: raise HTTPException(401, "Sign in to continue")
    try: claims = decode(token)
    except jwt.PyJWTError: raise HTTPException(401, "Your session has expired. Sign in again.") from None
    if claims.get("role") != "authenticated": raise HTTPException(401, "Sign in to continue")
    if claims.get("aal") != "aal2": raise HTTPException(403, "Multi-factor authentication is required")
    return claims


async def context(request: Request):
    claims = claims_from(request)
    async with user_tx(claims) as conn:
        if not (await one(conn, "select app.session_active() ok"))["ok"]:
            raise HTTPException(401, "This session has been revoked. Sign in again.")
        wanted = request.headers.get("x-bf-org")
        memberships = await many(conn, "select org_id::text, role from public.memberships where user_id = app.uid() order by created_at")
        member = next((m for m in memberships if m["org_id"] == wanted), None) if wanted else (memberships[0] if memberships else None)
        if not member: raise HTTPException(403, "You are not a member of this workspace")
        perms = await many(conn, "select permission from public.role_permissions where role = %s", [member["role"]])
        yield Ctx(conn, claims["sub"], claims.get("email", ""), member["org_id"], member["role"], frozenset(p["permission"] for p in perms), claims)


# scope="function" commits before the response is sent, so a client that immediately re-reads sees its write.
C = Annotated[Ctx, Depends(context, scope="function")]


def needs(permission: str):
    async def check(ctx: C) -> Ctx:
        ctx.require(permission)
        return ctx
    return Annotated[Ctx, Depends(check, scope="function")]


Reader, Writer, Admin = needs("records.read"), needs("records.write"), needs("org.admin")
EvidenceManager, Automator, AiUser = needs("evidence.manage"), needs("automation.manage"), needs("ai.use")
