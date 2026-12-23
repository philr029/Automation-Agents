"""API tests run against real Postgres and real Supabase Auth, in their own throwaway instance."""
import asyncio
import base64
import hashlib
import hmac
import os
import secrets
import struct
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[3]
PASSWORD = "correct-horse-battery-9"


def totp(secret: str, at: float | None = None) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8)); mac = hmac.new(key, struct.pack(">Q", int(at or time.time()) // 30), hashlib.sha1).digest(); o = mac[-1] & 15
    return f"{(struct.unpack('>I', mac[o:o + 4])[0] & 0x7fffffff) % 10**6:06d}"


@pytest.fixture(scope="session")
def stack(tmp_path_factory):
    home = ROOT / ".local"; local = ROOT / ".local" / "test"; local.mkdir(parents=True, exist_ok=True)
    for name in ("supabase-auth", "auth-migrations"):  # reuse the binary built for development
        if (home / name).exists() and not (local / name).exists(): (local / name).symlink_to(home / name)
    env = {**os.environ, "BF_LOCAL_DIR": str(local), "BF_PG_PORT": "54339", "BF_AUTH_PORT": "54340"}
    script = str(ROOT / "scripts" / "local-services.sh")
    subprocess.run(["bash", script, "reset"], env=env, check=True, stdout=subprocess.DEVNULL)
    os.environ.update(BF_DATABASE_URL="postgresql://postgres@127.0.0.1:54339/postgres", BF_SUPABASE_URL="http://127.0.0.1:54340", BF_AUTH_PATH="", BF_JWT_SECRET=(local / "jwt-secret").read_text(), BF_SIGNING_KEY="test-signing-key",
                      BF_STORAGE_DIR=str(tmp_path_factory.mktemp("storage")), BF_WEB_ORIGIN="http://localhost:3000")
    for k in ("BF_ANTHROPIC_API_KEY", "BF_OPENAI_API_KEY"): os.environ.pop(k, None)
    from blackforge.config import settings
    settings.cache_clear()
    for cmd in ("migrate", "sync-content"): subprocess.run([sys.executable, "-m", "blackforge.cli", cmd], check=True, cwd=ROOT / "apps" / "api", stdout=subprocess.DEVNULL)
    yield
    subprocess.run(["bash", script, "stop"], env=env, check=False)


@pytest.fixture(scope="session")
async def app(stack):
    from blackforge import main
    main.limiter.allow = lambda *a, **k: True  # exercised on its own in test_limits
    async with main.lifespan(main.app): yield main.app


class User:
    """A signed-in person, enrolled in MFA through the real auth service."""
    def __init__(self, app, email: str): self.app, self.email = app, email
    async def sign_in(self, mfa: bool = True):
        auth = os.environ["BF_SUPABASE_URL"]
        async with httpx.AsyncClient(base_url=auth) as c:
            r = (await c.post("/token?grant_type=password", json={"email": self.email, "password": PASSWORD})).raise_for_status().json(); self.aal1 = r["access_token"]; h = {"authorization": f"Bearer {self.aal1}"}
            if mfa:
                f = (await c.post("/factors", json={"factor_type": "totp", "friendly_name": secrets.token_hex(3)}, headers=h)).raise_for_status().json()
                ch = (await c.post(f"/factors/{f['id']}/challenge", headers=h)).raise_for_status().json()
                r = (await c.post(f"/factors/{f['id']}/verify", json={"challenge_id": ch["id"], "code": totp(f["totp"]["secret"])}, headers=h)).raise_for_status().json()
        self.token, self.id = r["access_token"], r["user"]["id"]
        self.http = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://api", headers={"authorization": f"Bearer {self.token}"})
        return self
    async def call(self, method: str, path: str, expect: int = 200, **kw):
        r = await self.http.request(method, f"/v1{path}", **kw)
        assert r.status_code == expect, f"{method} {path}: {r.status_code} {r.text[:600]}"
        return r.json() if r.content and "json" in r.headers.get("content-type", "") else r
    async def get(self, p, expect=200, **kw): return await self.call("GET", p, expect, **kw)
    async def post(self, p, json=None, expect=201): return await self.call("POST", p, expect, json=json)
    async def patch(self, p, json, expect=200): return await self.call("PATCH", p, expect, json=json)
    async def delete(self, p, expect=204): return await self.call("DELETE", p, expect)
    async def upload(self, data: bytes, name: str, purpose: str = "attachment", expect: int = 201):
        t = await self.post("/files/tickets", {"name": name, "size": len(data), "purpose": purpose})
        r = await self.http.put("/v1/files/upload", content=data, headers={"x-upload-ticket": t["token"], "authorization": ""})
        assert r.status_code == expect, r.text
        return r.json() | {"ticket": t["token"]}


@pytest.fixture(scope="session")
async def make_user(app):
    from blackforge.accounts import provision_user
    async def make(role: str = "owner", org_id: str | None = None, mfa: bool = True) -> User:
        email = f"{role}-{secrets.token_hex(4)}@example.com"
        await provision_user(email, PASSWORD, f"{role.title()} Tester", **({"org_id": org_id, "role": role} if org_id else {"organisation": f"Org {secrets.token_hex(2)}"}))
        u = await User(app, email).sign_in(mfa)
        if mfa: u.org = (await u.get("/me"))["organisation"]["id"]
        return u
    return make


@pytest.fixture(scope="session")
async def owner(make_user): return await make_user()
@pytest.fixture(scope="session")
async def stranger(make_user): return await make_user()


@pytest.fixture(scope="session")
def drain(app):
    """Runs queued jobs the way the worker does, ignoring retry delays."""
    from blackforge.db import system_tx
    from blackforge.worker import run_once
    async def go() -> None:
        for _ in range(60):
            async with system_tx() as c: await c.execute("update jobs set run_at=now() where status='queued'")
            if not await run_once(): return
            await asyncio.sleep(0)
        raise AssertionError("jobs never settled")
    return go
