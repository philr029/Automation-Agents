"""Operator commands: migrate, sync-content, create-owner, seed-demo, worker."""
import argparse
import asyncio
import hashlib
import json
import sys

import psycopg

from .config import settings


def migrate() -> None:
    with psycopg.connect(settings().database_url.get_secret_value(), autocommit=True) as conn:
        conn.execute("create schema if not exists app")
        conn.execute("create table if not exists app.schema_migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now())")
        conn.execute("select pg_advisory_lock(720720)")
        applied = dict(conn.execute("select name, sha256 from app.schema_migrations").fetchall())
        for path in sorted((settings().database_dir / "migrations").glob("*.sql")):
            body = path.read_text(); digest = hashlib.sha256(body.encode()).hexdigest()
            if path.name in applied:
                if applied[path.name] != digest: sys.exit(f"{path.name} changed after it was applied. Add a new migration instead.")
                continue
            with conn.transaction():
                conn.execute(body)
                conn.execute("insert into app.schema_migrations values (%s,%s)", [path.name, digest])
            print("applied", path.name)


def sync_content() -> None:
    """Upserts by slug, so learners keep their progress when wording changes."""
    root = settings().content_dir; J = json.dumps
    with psycopg.connect(settings().database_url.get_secret_value()) as c:
        paths = [json.loads(p.read_text()) for p in sorted((root / "paths").glob("*.json"))]
        for p in paths:
            c.execute("""insert into learning_paths values (%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict (slug) do update set title=excluded.title, summary=excluded.summary, domain=excluded.domain,
                level=excluded.level, position=excluded.position, certification=excluded.certification, disclaimer=excluded.disclaimer, prerequisites=excluded.prerequisites""",
                      [p["slug"], p["title"], p["summary"], p["domain"], p["level"], p["order"], p.get("certification"), p.get("disclaimer"), p.get("prerequisites", [])])
            for i, lesson in enumerate(p["lessons"]):
                key = f"{p['slug']}/{lesson['slug']}"
                c.execute("""insert into lessons values (%s,%s,%s,%s,%s,%s,%s,%s) on conflict (path_slug, slug) do update set position=excluded.position, title=excluded.title, minutes=excluded.minutes,
                    xp=excluded.xp, objectives=excluded.objectives, body=excluded.body""", [p["slug"], lesson["slug"], i, lesson["title"], lesson["minutes"], lesson["xp"], lesson["objectives"], lesson["body"]])
                for n, f in enumerate(lesson["flashcards"]):
                    c.execute("insert into flashcards values (%s,%s,%s,%s,%s) on conflict (id) do update set front=excluded.front, back=excluded.back", [f"{key}/{n}", p["slug"], lesson["slug"], f["front"], f["back"]])
                for n, q in enumerate(lesson["questions"]):
                    qid = f"{key}/{q['slug']}"
                    c.execute("insert into questions values (%s,%s,%s,%s,%s,%s,%s) on conflict (id) do update set position=excluded.position, kind=excluded.kind, prompt=excluded.prompt, options=excluded.options",
                              [qid, p["slug"], lesson["slug"], n, q["type"], q["prompt"], J(q["options"])])
                    c.execute("insert into question_answers values (%s,%s,%s) on conflict (question_id) do update set answer=excluded.answer, explanation=excluded.explanation", [qid, q["answer"], q["explanation"]])
        labs = [json.loads(p.read_text()) for p in sorted((root / "labs").glob("*.json"))]
        hidden = {"answer", "accept", "rubric", "explanation", "hint"}
        for lab in labs:
            tasks = [{k: v for k, v in t.items() if k not in hidden} | {"has_hint": bool(t.get("hint"))} for t in lab["tasks"]]
            public = {k: lab[k] for k in ("scenario", "objectives", "evidence", "further")} | {"tasks": tasks}
            c.execute("""insert into labs values (%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict (slug) do update set title=excluded.title, summary=excluded.summary, topic=excluded.topic, level=excluded.level,
                minutes=excluded.minutes, xp=excluded.xp, position=excluded.position, content=excluded.content""",
                      [lab["slug"], lab["title"], lab["summary"], lab["topic"], lab["level"], lab["minutes"], lab["xp"], lab["order"], J(public)])
            answers = {t["id"]: {k: t[k] for k in hidden if k in t} | {"points": t["points"], "type": t["type"]} for t in lab["tasks"]}
            c.execute("insert into lab_answers values (%s,%s,%s) on conflict (lab_slug) do update set answers=excluded.answers, feedback=excluded.feedback", [lab["slug"], J(answers), J(lab["feedback"])])
    print(f"synced {len(paths)} paths and {len(labs)} labs")


async def create_owner(email: str, organisation: str) -> None:
    import getpass
    import os

    from .accounts import provision_user
    from .db import close_pool, open_pool
    password = os.environ.get("BF_OWNER_PASSWORD") or getpass.getpass("Password (12+ characters): ")
    await open_pool()
    try:
        await provision_user(email, password, email.split("@")[0], organisation=organisation)
        print("Owner created. Sign in and enrol an authenticator app.")
    finally: await close_pool()


def main() -> None:
    p = argparse.ArgumentParser(prog="blackforge"); sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("migrate", "sync-content", "worker"): sub.add_parser(name)
    o = sub.add_parser("create-owner"); o.add_argument("email"); o.add_argument("--organisation", default="My workspace")
    d = sub.add_parser("seed-demo"); d.add_argument("email")
    a = p.parse_args()
    if a.cmd == "migrate": migrate()
    elif a.cmd == "sync-content": sync_content()
    elif a.cmd == "create-owner": asyncio.run(create_owner(a.email, a.organisation))
    elif a.cmd == "seed-demo":
        from .demo import seed_for_email
        asyncio.run(seed_for_email(a.email))
    elif a.cmd == "worker":
        from .worker import main as work
        asyncio.run(work())


if __name__ == "__main__": main()
