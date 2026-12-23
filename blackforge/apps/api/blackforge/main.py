"""BLACKFORGE Cloud API."""
import asyncio
import logging
import time
from collections import OrderedDict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import settings
from .db import close_pool, one, open_pool, pool
from .resources import routers
from .routes import assistant, investigate, knowledge, operate, platform, study

log = logging.getLogger("blackforge.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await open_pool(); task, stop = None, asyncio.Event()
    if settings().run_worker_in_api:
        from .worker import loop
        task = asyncio.create_task(loop(stop))
    try: yield
    finally:
        stop.set()
        if task: await task
        await close_pool()


dev = settings().environment != "production"
app = FastAPI(title="BLACKFORGE Cloud API", version="0.1.0", lifespan=lifespan, docs_url="/docs" if dev else None, redoc_url=None, openapi_url="/openapi.json" if dev else None)


class Limiter:
    """Sliding window held in memory. One API instance is the documented deployment; see docs/SECURITY.md before scaling out."""
    def __init__(self, size: int = 20_000) -> None: self.hits: OrderedDict[str, deque[float]] = OrderedDict(); self.size = size
    def allow(self, key: str, limit: int, window: float = 60) -> bool:
        now = time.monotonic(); q = self.hits.setdefault(key, deque()); self.hits.move_to_end(key)
        while q and q[0] <= now - window: q.popleft()
        while len(self.hits) > self.size: self.hits.popitem(last=False)
        if len(q) >= limit: return False
        q.append(now); return True


limiter = Limiter()
STRICT = {"/v1/public/invitations/accept": 10, "/v1/ai/chat": 20, "/v1/me/export": 5, "/v1/me/delete": 5}
SECURITY = {"x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "cache-control": "no-store", "cross-origin-resource-policy": "same-site", "strict-transport-security": "max-age=63072000; includeSubDomains"}
MAX_JSON = 4 * 1024 * 1024


@app.middleware("http")
async def guard(request: Request, call_next):
    """Limits, safe logging and response headers. Query strings, bodies and tokens are never logged."""
    started = time.monotonic(); path = request.url.path
    auth = request.headers.get("authorization", ""); who = str(hash(auth)) if auth else (request.client.host if request.client else "?")
    if path != "/healthz" and not (limiter.allow(who, 600) and limiter.allow(f"{who}{path}", STRICT.get(path, 600))):
        response = JSONResponse({"detail": "Too many requests. Wait a minute and try again."}, 429, {"retry-after": "60"})
    elif path != "/v1/files/upload" and request.method in ("POST", "PUT", "PATCH") and (not (request.headers.get("content-length") or "0").isdigit() or int(request.headers.get("content-length") or 0) > MAX_JSON or "chunked" in request.headers.get("transfer-encoding", "")):
        response = JSONResponse({"detail": "That request is too large"}, 413)
    else: response = await call_next(request)
    for k, v in SECURITY.items(): response.headers.setdefault(k, v)
    if not (dev and path == "/docs"): response.headers.setdefault("content-security-policy", "default-src 'none'; frame-ancestors 'none'")
    if path != "/healthz":
        route = request.scope.get("route"); log.info("%s %s %s %dms", request.method, getattr(route, "path", "(unmatched)"), response.status_code, (time.monotonic() - started) * 1000)
    return response


# Outermost, so refusals above also carry CORS headers.
app.add_middleware(CORSMiddleware, allow_origins=[settings().web_origin], allow_methods=["PUT", "GET"], allow_headers=["x-upload-ticket", "content-type"], max_age=600)


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, e: StarletteHTTPException): return JSONResponse({"detail": e.detail}, e.status_code, getattr(e, "headers", None))
@app.exception_handler(RequestValidationError)
async def invalid(_: Request, e: RequestValidationError):
    # Never echo the submitted value back or into logs.
    fields = [{"field": ".".join(str(x) for x in d["loc"] if x not in ("body", "query", "path")), "message": d["msg"].removeprefix("Value error, ")} for d in e.errors()]
    return JSONResponse({"detail": "; ".join(f"{f['field']}: {f['message']}" if f["field"] else f["message"] for f in fields), "fields": fields}, 422)
@app.exception_handler(Exception)
async def crash(_: Request, e: Exception): return JSONResponse({"detail": "Something went wrong on our side. Nothing was saved."}, 500)


@app.get("/healthz", tags=["health"])
async def healthz():
    try:
        async with pool().connection(timeout=3) as c: await one(c, "select 1 ok")
    except Exception: raise HTTPException(503, "Database unavailable") from None
    return {"status": "ok"}


# Specific paths first: generic resource routes include /{id}.
for r in (platform.router, investigate.router, knowledge.router, study.router, assistant.router, operate.router, *routers): app.include_router(r, prefix="/v1")
