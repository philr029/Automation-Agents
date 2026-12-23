"""Database access.

`user_tx` runs as Postgres role `authenticated` with the caller's JWT claims, so
row-level security is enforced by the database whatever the endpoint does.
`system_tx` runs as `service_role` and is reserved for workers and grading.
"""
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from psycopg import AsyncConnection, sql
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .config import settings

_pool: AsyncConnectionPool | None = None


async def open_pool() -> None:
    global _pool
    # prepare_threshold=None keeps this compatible with Supabase's transaction pooler.
    _pool = AsyncConnectionPool(settings().database_url.get_secret_value(), min_size=1, max_size=8, open=False,
                                kwargs={"row_factory": dict_row, "prepare_threshold": None})
    await _pool.open(wait=True, timeout=15)


async def close_pool() -> None:
    global _pool
    if _pool: await _pool.close()
    _pool = None


def pool() -> AsyncConnectionPool:
    if _pool is None: raise RuntimeError("Database pool is not open")
    return _pool


@asynccontextmanager
async def _tx(role: str, claims: dict[str, Any]) -> AsyncIterator[AsyncConnection]:
    async with pool().connection() as conn, conn.transaction():
        await conn.execute("select set_config('request.jwt.claims', %s, true), set_config('statement_timeout', '20000', true)", [json.dumps(claims)])
        await conn.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
        yield conn


def user_tx(claims: dict[str, Any]):
    return _tx("authenticated", claims)


def system_tx(actor: str | None = None):
    return _tx("service_role", {"sub": actor, "role": "service_role"} if actor else {"role": "service_role"})


async def one(conn: AsyncConnection, query, params=None) -> dict[str, Any] | None:
    return await (await conn.execute(query, params)).fetchone()


async def many(conn: AsyncConnection, query, params=None) -> list[dict[str, Any]]:
    return await (await conn.execute(query, params)).fetchall()


def insert_sql(table: str, values: dict[str, Any]) -> sql.Composed:
    return sql.SQL("insert into public.{} ({}) values ({}) returning *").format(
        sql.Identifier(table), sql.SQL(",").join(map(sql.Identifier, values)), sql.SQL(",").join(sql.Placeholder(k) for k in values))


def update_sql(table: str, values: dict[str, Any]) -> sql.Composed:
    return sql.SQL("update public.{} set {} where id = %(__id)s returning *").format(
        sql.Identifier(table), sql.SQL(",").join(sql.SQL("{} = {}").format(sql.Identifier(k), sql.Placeholder(k)) for k in values))
