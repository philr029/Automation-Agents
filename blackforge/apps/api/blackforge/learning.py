"""Grading, XP, streaks, achievements and flashcard scheduling. Runs as the service role so nobody can award themselves progress."""
from datetime import date, timedelta
from typing import Any

from psycopg import AsyncConnection

from .db import many, one


def next_review(interval: int, ease: float, reps: int, grade: int) -> tuple[int, float, int]:
    """SM-2 style. grade: 0 again, 1 hard, 2 good, 3 easy."""
    if grade == 0: return 1, max(1.3, ease - .2), 0
    ease = min(3.0, max(1.3, ease + {1: -.15, 2: 0, 3: .15}[grade]))
    if reps == 0: days = 1 if grade < 3 else 3
    elif reps == 1: days = {1: 3, 2: 5, 3: 7}[grade]
    else: days = max(interval + 1, round(interval * (1.2 if grade == 1 else ease)))
    return min(days, 365), round(ease, 2), reps + 1


def streak(days: set[date], today: date) -> int:
    """Consecutive days ending today, or yesterday if today has no study yet."""
    d = today if today in days else today - timedelta(days=1); n = 0
    while d in days: n += 1; d -= timedelta(days=1)
    return n


def level(xp: int) -> dict[str, int]:
    n, need, floor = 1, 200, 0
    while xp >= floor + need: floor += need; n += 1; need += 100
    return {"level": n, "into": xp - floor, "needed": need}


def grade_lab(answers: dict[str, Any], responses: dict[str, Any]) -> tuple[int, int, dict[str, Any]]:
    total = top = 0; results: dict[str, Any] = {}
    for tid, a in answers.items():
        given = responses.get(tid); points = int(a["points"]); top += points; got = 0; detail: dict[str, Any] = {}
        if a["type"] in ("single", "multi"):
            chosen = {str(x) for x in given} if isinstance(given, list) else ({str(given)} if given else set())
            got = points if chosen == set(a["answer"]) else 0; detail["answer"] = a["answer"]
        elif a["type"] == "text":
            norm = lambda s: " ".join(str(s or "").lower().split()).strip(" .")  # noqa: E731
            got = points if norm(given) and norm(given) in {norm(x) for x in a["accept"]} else 0; detail["answer"] = a["accept"][:1]
        elif a["type"] == "report":
            text = str(given or "").lower()
            rows = [{"label": r["label"], "met": any(k.lower() in text for k in r["keywords"]), "points": r["points"]} for r in a["rubric"]]
            whole = sum(r["points"] for r in rows) or 1
            got = round(points * sum(r["points"] for r in rows if r["met"]) / whole); detail["rubric"] = rows
        total += got
        results[tid] = {"points": got, "max": points, "correct": got == points, "explanation": a.get("explanation", ""), **detail}
    return total, top, results


async def award(c: AsyncConnection, user: str, reason: str, ref: str, amount: int) -> int:
    row = await one(c, "insert into xp_events (user_id, reason, ref, amount) values (%s,%s,%s,%s) on conflict do nothing returning amount", [user, reason, ref, amount])
    return row["amount"] if row else 0


async def activity_days(c: AsyncConnection, user: str) -> set[date]:
    rows = await many(c, """select (x.created_at at time zone p.timezone)::date d from xp_events x join profiles p on p.id = x.user_id where x.user_id=%(u)s
        union select studied_on from study_sessions where user_id=%(u)s and not planned
        union select (f.updated_at at time zone p.timezone)::date from flashcard_reviews f join profiles p on p.id = f.user_id where f.user_id=%(u)s""", {"u": user})
    return {r["d"] for r in rows}


async def local_today(c: AsyncConnection, user: str) -> date:
    return (await one(c, "select (now() at time zone timezone)::date d from profiles where id=%s", [user]))["d"]


async def check_achievements(c: AsyncConnection, user: str) -> list[dict[str, Any]]:
    s = await one(c, """select (select count(*) from lesson_progress where user_id=%(u)s and status='complete') lessons, (select count(distinct lab_slug) from lab_attempts where user_id=%(u)s and passed) labs,
        (select count(*) from lab_attempts where user_id=%(u)s and score=max_score) perfect, (select coalesce(sum(amount),0) from xp_events where user_id=%(u)s) xp, (select coalesce(sum(reviews),0) from flashcard_reviews where user_id=%(u)s) cards,
        exists (select 1 from lessons l left join lesson_progress p on p.path_slug=l.path_slug and p.lesson_slug=l.slug and p.user_id=%(u)s and p.status='complete' group by l.path_slug having count(*)=count(p.id)) path""", {"u": user})
    run = streak(await activity_days(c, user), await local_today(c, user))
    won = [k for k, ok in {"first_lesson": s["lessons"] > 0, "first_lab": s["labs"] > 0, "path_complete": s["path"], "streak_7": run >= 7, "streak_30": run >= 30, "xp_1000": s["xp"] >= 1000,
                           "labs_5": s["labs"] >= 5, "perfect_lab": s["perfect"] > 0, "cards_100": s["cards"] >= 100}.items() if ok]
    new = await many(c, "insert into user_achievements (user_id, achievement_key) select %s, unnest(%s::text[]) on conflict do nothing returning achievement_key", [user, won])
    return await many(c, "select key, name, description from achievements where key = any(%s)", [[n["achievement_key"] for n in new]]) if new else []
