"""Forge AI conversations. Source material is redacted, wrapped as untrusted and shown to the user before it is sent."""
import json
import logging
from collections.abc import AsyncIterator
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from psycopg import sql
from pydantic import Field

from ..ai import ProviderError, Usage, offline_answer, providers, redact, wrap_source
from ..auth import Admin, AiUser, C
from ..db import many, one, system_tx
from ..resources import In

router = APIRouter(prefix="/ai", tags=["ai"])
log = logging.getLogger("blackforge.ai")
DEFAULT_BUDGET = 10.0
MAX_SOURCE = 40_000

# What can be attached, and exactly which columns leave the system.
SOURCES: dict[str, tuple[str, str, str]] = {
    "finding": ("findings", "title", "select title, severity, status, cvss_vector, cvss_score, description, impact, recommendation from findings"),
    "incident": ("incidents", "title", "select title, category, severity, status, description, resolution, review_what_happened from incidents"),
    "alert": ("alerts", "title", "select title, rule_id, severity, confidence, confidence_reason, summary, evidence, entities from alerts"),
    "capture": ("captures", "name", "select name, summary from captures"),
    "log_import": ("log_imports", "name", "select name, format, event_count, stats, warnings from log_imports"),
    "article": ("kb_articles", "title", "select title, body from kb_articles"),
    "engagement": ("engagements", "name", "select name, kind, status, objectives, executive_summary from engagements"),
    "advisory": ("advisories", "title", "select external_id, title, summary, severity, cvss_score, vendor, products, known_exploited, remediation, url from advisories"),
}


async def policy(ctx: C) -> dict[str, Any]:
    row = await one(ctx.conn, "select value from app_settings where org_id=%s and key='ai'", [ctx.org_id])
    return {"monthly_budget_usd": DEFAULT_BUDGET, "enabled": True, "provider": None, **(row["value"] if row else {})}


async def spent(c, org: str) -> float: return float((await one(c, "select coalesce(sum(estimated_cost_usd),0) n from ai_usage where org_id=%s and created_at >= date_trunc('month', now())", [org]))["n"])


@router.get("/status")
async def status(ctx: C):
    p = await policy(ctx); have = providers(); use = p["provider"] if p["provider"] in have else next(iter(have), None)
    return {**p, "available": {k: v.model for k, v in have.items()}, "active": use if p["enabled"] else None, "model": have[use].model if use else None, "spent_usd": await spent(ctx.conn, ctx.org_id),
            "daily": await many(ctx.conn, "select created_at::date as day, sum(estimated_cost_usd)::float cost, sum(input_tokens+output_tokens)::int tokens from ai_usage where org_id=%s and created_at > now()-interval '30 days' group by 1 order by 1", [ctx.org_id])}


class PolicyIn(In): enabled: bool; monthly_budget_usd: Annotated[float, Field(ge=0, le=1000)]; provider: Annotated[str, Field(pattern="^(anthropic|openai)$")] | None = None
@router.put("/policy")
async def set_policy(ctx: Admin, body: PolicyIn):
    async with system_tx(ctx.user_id) as c: await c.execute("insert into app_settings (org_id, key, value) values (%s,'ai',%s) on conflict (org_id, key) do update set value=excluded.value, updated_at=now()", [ctx.org_id, body.model_dump_json()])
    await ctx.audit("ai.policy_changed", **body.model_dump()); return body


@router.get("/conversations")
async def conversations(ctx: AiUser): return {"items": await many(ctx.conn, "select id, title, updated_at from ai_conversations where org_id=%s order by updated_at desc limit 100", [ctx.org_id])}
@router.get("/conversations/{id}")
async def conversation(ctx: AiUser, id: UUID):
    c = await one(ctx.conn, "select id, title, updated_at from ai_conversations where id=%s", [id])
    if not c: raise HTTPException(404, "Conversation not found")
    c["messages"] = await many(ctx.conn, "select id, role, content, provider, model, sources, redactions, stop_reason, created_at from ai_messages where conversation_id=%s order by created_at", [id]); return c
@router.delete("/conversations/{id}", status_code=204)
async def forget(ctx: AiUser, id: UUID): await ctx.conn.execute("delete from ai_conversations where id=%s", [id])


class SourceRef(In): kind: str; id: UUID
class ChatIn(In):
    message: Annotated[str, Field(min_length=1, max_length=20_000)]; conversation_id: UUID | None = None; sources: Annotated[list[SourceRef], Field(max_length=6)] = []
    paste: Annotated[str, Field(max_length=MAX_SOURCE)] | None = None; redact: bool = True; keep_ips: bool = False


async def gather(ctx: C, body: ChatIn) -> tuple[str, list[dict[str, Any]], dict[str, int]]:
    """Builds exactly what would be sent. The preview endpoint returns the same text."""
    seen: dict[str, str] = {}; counts: dict[str, int] = {}; blocks, refs = [], []
    def clean(t: str) -> str:
        if not body.redact: return t
        out, n = redact(t, seen, keep_ips=body.keep_ips)
        for k, v in n.items(): counts[k] = counts.get(k, 0) + v
        return out
    for i, s in enumerate(body.sources, 1):
        if s.kind not in SOURCES: raise HTTPException(422, "That record type cannot be attached")
        table, title, query = SOURCES[s.kind]
        row = await one(ctx.conn, sql.SQL(query + (" where id=%s" if table == "advisories" else " where id=%s and org_id=%s")), [s.id] if table == "advisories" else [s.id, ctx.org_id])
        if not row: raise HTTPException(404, "An attached record no longer exists")
        text = "\n".join(f"{k}: {v if isinstance(v, str) else json.dumps(v, default=str)}" for k, v in row.items() if v not in (None, "", [], {}))[:MAX_SOURCE]
        blocks.append(wrap_source(f"S{i}", clean(f"{s.kind}: {row[title]}"), clean(text))); refs.append({"label": f"S{i}", "kind": s.kind, "id": str(s.id), "title": row[title]})
    if body.paste: blocks.append(wrap_source(f"S{len(refs) + 1}", "pasted text", clean(body.paste))); refs.append({"label": f"S{len(refs) + 1}", "kind": "paste", "id": None, "title": "Pasted text"})
    return "\n\n".join([*blocks, clean(body.message)]), refs, counts


@router.post("/preview")
async def preview(ctx: AiUser, body: ChatIn):
    text, refs, counts = await gather(ctx, body); return {"text": text, "sources": refs, "redactions": counts, "characters": len(text)}


def sse(event: str, data: Any) -> str: return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/chat")
async def chat(ctx: AiUser, body: ChatIn):
    prompt, refs, counts = await gather(ctx, body); p = await policy(ctx); have = providers(); provider = None
    if p["enabled"] and have: provider = have[p["provider"] if p["provider"] in have else next(iter(have))]
    if provider and await spent(ctx.conn, ctx.org_id) >= p["monthly_budget_usd"]: raise HTTPException(402, f"This month’s AI budget of ${p['monthly_budget_usd']:.2f} is used up. An administrator can raise it in Settings.")
    cid = body.conversation_id
    if cid:
        if not await one(ctx.conn, "update ai_conversations set updated_at=now() where id=%s and org_id=%s returning id", [cid, ctx.org_id]): raise HTTPException(404, "Conversation not found")
    else: cid = (await one(ctx.conn, "insert into ai_conversations (org_id, title) values (%s,%s) returning id", [ctx.org_id, " ".join((redact(body.message)[0] if body.redact else body.message).split())[:80]]))["id"]
    history = await many(ctx.conn, "select role, content from (select role, content, created_at from ai_messages where conversation_id=%s order by created_at desc limit 30) x order by created_at", [cid])
    # What is stored is what was sent, so redaction also applies to the saved conversation.
    await ctx.conn.execute("insert into ai_messages (conversation_id, role, content, sources, redactions) values (%s,'user',%s,%s,%s)", [cid, prompt, json.dumps(refs), json.dumps(counts)])
    org, user = ctx.org_id, ctx.user_id
    offline = None if provider else offline_answer(body.message, *await library(ctx, body.message))
    messages = [{"role": m["role"], "content": m["content"]} for m in history if m["content"]] + [{"role": "user", "content": prompt}]

    async def run() -> AsyncIterator[str]:
        yield sse("start", {"conversation_id": cid, "provider": provider.name if provider else None, "sources": refs, "redactions": counts})
        text, usage, stop, served, error = "", None, None, None, None
        try:
            if offline is not None: text = offline; yield sse("text", offline)
            else:
                async for ch in provider.stream(messages):
                    if ch.text: text += ch.text; yield sse("text", ch.text)
                    if ch.usage: usage, stop, served = ch.usage, ch.stop, ch.model
        except ProviderError as e: error = str(e)
        except Exception as e:
            log.exception("chat failed"); error = f"The reply was interrupted ({type(e).__name__})."
        finally:
            # A closed tab still costs money, so estimate from length when the provider sent no usage.
            if provider and usage is None and text: usage = Usage(input=sum(len(m["content"]) for m in messages) // 3, output=len(text) // 3)
            async with system_tx(user) as c:
                if text: await c.execute("insert into ai_messages (conversation_id, role, content, provider, model, stop_reason) select %s,'assistant',%s,%s,%s,%s where exists (select 1 from ai_conversations where id=%s)", [cid, text, provider.name if provider else None, served or (provider.model if provider else None), stop, cid])
                if usage: await c.execute("insert into ai_usage (org_id, user_id, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, estimated_cost_usd) values (%s,%s,%s,%s,%s,%s,%s,%s,%s)", [org, user, provider.name, served or provider.model, usage.input, usage.output, usage.cache_read, usage.cache_write, provider.cost(usage, served)])
        if error: yield sse("error", error)
        yield sse("done", {"stop_reason": stop, "model": served, "cost_usd": provider.cost(usage, served) if provider and usage else 0})
    return StreamingResponse(run(), media_type="text/event-stream", headers={"cache-control": "no-store", "x-accel-buffering": "no"})


async def library(ctx: C, q: str) -> tuple[list, list, list]:
    words = " or ".join(w for w in "".join(ch if ch.isalnum() else " " for ch in q).split() if len(w) > 2)[:300]
    arts = await many(ctx.conn, "select id, title from kb_articles where org_id=%s and kind<>'glossary' and search @@ websearch_to_tsquery('english',%s) order by ts_rank(search, websearch_to_tsquery('english',%s)) desc limit 5", [ctx.org_id, words, words])
    gloss = await many(ctx.conn, "select title, left(body,300) excerpt from kb_articles where org_id=%s and kind='glossary' and strpos(lower(%s), lower(title))>0 limit 3", [ctx.org_id, q])
    less = await many(ctx.conn, "select path_slug, slug, title from lessons where to_tsvector('english', title||' '||array_to_string(objectives,' ')) @@ websearch_to_tsquery('english',%s) order by ts_rank(to_tsvector('english', title||' '||array_to_string(objectives,' ')), websearch_to_tsquery('english',%s)) desc limit 5", [words, words])
    return arts, less, gloss
