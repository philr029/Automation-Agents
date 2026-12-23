"""Academy and labs. Reads run as the user; grading and progress are written by the service role."""
from datetime import timedelta
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field

from ..auth import C
from ..db import many, one, system_tx
from ..learning import activity_days, award, check_achievements, grade_lab, level, local_today, next_review, streak
from ..resources import In

router = APIRouter(prefix="/learn", tags=["learn"])


@router.get("/paths")
async def paths(ctx: C):
    return {"items": await many(ctx.conn, """select p.*, count(l.slug) lessons, coalesce(sum(l.minutes),0) minutes, coalesce(sum(l.xp),0) xp, count(g.id) filter (where g.status='complete') done, max(g.updated_at) last_at
        from learning_paths p left join lessons l on l.path_slug=p.slug left join lesson_progress g on g.path_slug=l.path_slug and g.lesson_slug=l.slug group by p.slug order by p.position""")}


@router.get("/paths/{slug}")
async def path(ctx: C, slug: str):
    p = await one(ctx.conn, "select * from learning_paths where slug=%s", [slug])
    if not p: raise HTTPException(404, "Path not found")
    p["lessons"] = await many(ctx.conn, "select l.slug, l.title, l.minutes, l.xp, l.objectives, g.status from lessons l left join lesson_progress g on g.path_slug=l.path_slug and g.lesson_slug=l.slug where l.path_slug=%s order by l.position", [slug])
    return p


@router.get("/paths/{path}/lessons/{slug}")
async def lesson(ctx: C, path: str, slug: str):
    row = await one(ctx.conn, "select l.*, p.title path_title, p.disclaimer, g.status, n.body notes from lessons l join learning_paths p on p.slug=l.path_slug left join lesson_progress g on g.path_slug=l.path_slug and g.lesson_slug=l.slug left join lesson_notes n on n.path_slug=l.path_slug and n.lesson_slug=l.slug where l.path_slug=%s and l.slug=%s", [path, slug])
    if not row: raise HTTPException(404, "Lesson not found")
    row["questions"] = await many(ctx.conn, "select id, kind, prompt, options from questions where path_slug=%s and lesson_slug=%s order by position", [path, slug])
    row["flashcards"] = await many(ctx.conn, "select id, front, back from flashcards where path_slug=%s and lesson_slug=%s order by id", [path, slug])
    row["next"] = await one(ctx.conn, "select slug, title from lessons where path_slug=%s and position>%s order by position limit 1", [path, row["position"]])
    row["previous"] = await one(ctx.conn, "select slug, title from lessons where path_slug=%s and position<%s order by position desc limit 1", [path, row["position"]])
    async with system_tx(ctx.user_id) as c: await c.execute("insert into lesson_progress (user_id, path_slug, lesson_slug) values (%s,%s,%s) on conflict do nothing", [ctx.user_id, path, slug])
    return row


class NotesIn(In): body: Annotated[str, Field(max_length=50_000)]
@router.put("/paths/{path}/lessons/{slug}/notes", status_code=204)
async def notes(ctx: C, path: str, slug: str, body: NotesIn):
    await ctx.conn.execute("insert into lesson_notes (path_slug, lesson_slug, body) values (%s,%s,%s) on conflict (user_id, path_slug, lesson_slug) do update set body=excluded.body", [path, slug, body.body])


class AnswerIn(In): chosen: Annotated[list[Annotated[str, Field(max_length=20)]], Field(min_length=1, max_length=10)]
@router.post("/questions/{id:path}/answer")
async def answer(ctx: C, id: str, body: AnswerIn):
    async with system_tx(ctx.user_id) as c:
        a = await one(c, "select answer, explanation from question_answers where question_id=%s", [id])
        if not a: raise HTTPException(404, "Question not found")
        ok = set(body.chosen) == set(a["answer"])
        await c.execute("insert into question_attempts (user_id, question_id, chosen, correct) values (%s,%s,%s,%s)", [ctx.user_id, id, body.chosen, ok])
        xp = await award(c, ctx.user_id, "question", id, 5) if ok else 0
    return {"correct": ok, "answer": a["answer"], "explanation": a["explanation"], "xp": xp}


@router.post("/paths/{path}/lessons/{slug}/complete")
async def complete(ctx: C, path: str, slug: str):
    async with system_tx(ctx.user_id) as c:
        row = await one(c, "select xp, (select count(*) from questions q where q.path_slug=l.path_slug and q.lesson_slug=l.slug) total, (select count(distinct a.question_id) from question_attempts a join questions q on q.id=a.question_id where q.path_slug=l.path_slug and q.lesson_slug=l.slug and a.user_id=%s) tried from lessons l where path_slug=%s and slug=%s", [ctx.user_id, path, slug])
        if not row: raise HTTPException(404, "Lesson not found")
        if row["tried"] < row["total"]: raise HTTPException(409, f"Answer every question first. {row['total'] - row['tried']} left.")
        await c.execute("insert into lesson_progress (user_id, path_slug, lesson_slug, status, completed_at) values (%s,%s,%s,'complete',now()) on conflict (user_id, path_slug, lesson_slug) do update set status='complete', completed_at=coalesce(lesson_progress.completed_at, now())", [ctx.user_id, path, slug])
        xp = await award(c, ctx.user_id, "lesson", f"{path}/{slug}", row["xp"])
        return {"xp": xp, "achievements": await check_achievements(c, ctx.user_id)}


@router.get("/flashcards/due")
async def due(ctx: C, path: str | None = None):
    today = await local_today(ctx.conn, ctx.user_id)
    rows = await many(ctx.conn, """select f.id, f.front, f.back, f.path_slug, f.lesson_slug, p.title path_title, r.due_on, r.repetitions from flashcards f join learning_paths p on p.slug=f.path_slug left join flashcard_reviews r on r.flashcard_id=f.id
        where (%(p)s::text is null or f.path_slug=%(p)s) and ((r.id is not null and r.due_on <= %(d)s) or (r.id is null and exists (select 1 from lesson_progress g where g.path_slug=f.path_slug and g.lesson_slug=f.lesson_slug and g.status='complete'))) order by r.due_on nulls last, f.id limit 60""", {"p": path, "d": today})
    return {"items": rows}


class ReviewIn(In): grade: Annotated[int, Field(ge=0, le=3)]
@router.post("/flashcards/{id:path}/review")
async def review(ctx: C, id: str, body: ReviewIn):
    if not await one(ctx.conn, "select 1 from flashcards where id=%s", [id]): raise HTTPException(404, "Card not found")
    r = await one(ctx.conn, "select * from flashcard_reviews where flashcard_id=%s", [id]) or {"interval_days": 0, "ease": 2.5, "repetitions": 0}
    days, ease, reps = next_review(r["interval_days"], float(r["ease"]), r["repetitions"], body.grade); due_on = await local_today(ctx.conn, ctx.user_id) + timedelta(days=days)
    await ctx.conn.execute("insert into flashcard_reviews (flashcard_id, interval_days, ease, repetitions, due_on, reviews) values (%s,%s,%s,%s,%s,1) on conflict (user_id, flashcard_id) do update set interval_days=excluded.interval_days, ease=excluded.ease, repetitions=excluded.repetitions, due_on=excluded.due_on, reviews=flashcard_reviews.reviews+1", [id, days, ease, reps, due_on])
    return {"due_on": due_on, "interval_days": days}


@router.get("/summary")
async def summary(ctx: C):
    c, u = ctx.conn, ctx.user_id; today = await local_today(c, u); days = await activity_days(c, u)
    xp = (await one(c, "select coalesce(sum(amount),0)::int n from xp_events"))["n"]
    return {"xp": xp, **level(xp), "streak": streak(days, today), "today": today, "studied_today": today in days,
            "days": await many(c, """select d::date as day, coalesce((select sum(minutes) from study_sessions s where s.studied_on=d::date and not planned),0)::int minutes, coalesce((select sum(amount) from xp_events x join profiles p on p.id=x.user_id where (x.created_at at time zone p.timezone)::date=d::date),0)::int xp
                from generate_series(%s::date-83, %s::date, '1 day') d order by 1""", [today, today]),
            "totals": await one(c, "select (select count(*) from lesson_progress where status='complete') lessons, (select count(distinct lab_slug) from lab_attempts where passed) labs, (select coalesce(sum(minutes),0) from study_sessions where not planned)::int minutes, (select count(*) from flashcards f left join flashcard_reviews r on r.flashcard_id=f.id where r.due_on <= %s or (r.id is null and exists (select 1 from lesson_progress g where g.path_slug=f.path_slug and g.lesson_slug=f.lesson_slug and g.status='complete'))) cards_due, (select count(*) from question_attempts) answered, (select count(*) from question_attempts where correct) correct", [today]),
            "achievements": await many(c, "select a.key, a.name, a.description, u.created_at earned_at from achievements a left join user_achievements u on u.achievement_key=a.key order by a.position"),
            "continue": await one(c, "select g.path_slug, g.lesson_slug, l.title, p.title path_title from lesson_progress g join lessons l on l.path_slug=g.path_slug and l.slug=g.lesson_slug join learning_paths p on p.slug=g.path_slug where g.status='started' order by g.updated_at desc limit 1")}


# --- Labs ---
@router.get("/labs")
async def labs(ctx: C):
    return {"items": await many(ctx.conn, "select l.slug, l.title, l.summary, l.topic, l.level, l.minutes, l.xp, max(a.score) best, max(a.max_score) max_score, bool_or(a.passed) passed, count(a.id) attempts from labs l left join lab_attempts a on a.lab_slug=l.slug group by l.slug order by l.position")}


@router.get("/labs/{slug}")
async def lab(ctx: C, slug: str):
    row = await one(ctx.conn, "select * from labs where slug=%s", [slug])
    if not row: raise HTTPException(404, "Lab not found")
    row["attempts"] = await many(ctx.conn, "select id, score, max_score, passed, created_at from lab_attempts where lab_slug=%s order by created_at desc limit 20", [slug])
    return row


@router.get("/labs/{slug}/hints/{task}")
async def hint(ctx: C, slug: str, task: str):
    async with system_tx() as c: a = await one(c, "select answers->%s->>'hint' h from lab_answers where lab_slug=%s", [task, slug])
    if not a or not a["h"]: raise HTTPException(404, "No hint for this task")
    return {"hint": a["h"]}


class SubmitIn(In): responses: Annotated[dict[str, Annotated[str, Field(max_length=20_000)] | list[str]], Field(max_length=50)]
@router.post("/labs/{slug}/submit")
async def submit(ctx: C, slug: str, body: SubmitIn):
    import json
    async with system_tx(ctx.user_id) as c:
        a = await one(c, "select a.*, l.xp from lab_answers a join labs l on l.slug=a.lab_slug where lab_slug=%s", [slug])
        if not a: raise HTTPException(404, "Lab not found")
        score, top, results = grade_lab(a["answers"], body.responses); passed = score >= top * .7
        row: dict[str, Any] = await one(c, "insert into lab_attempts (user_id, lab_slug, score, max_score, passed, responses, results) values (%s,%s,%s,%s,%s,%s,%s) returning id, created_at", [ctx.user_id, slug, score, top, passed, json.dumps(body.responses), json.dumps(results)])
        xp = await award(c, ctx.user_id, "lab", slug, a["xp"]) if passed else 0
        return row | {"score": score, "max_score": top, "passed": passed, "results": results, "feedback": a["feedback"]["pass" if passed else "retry"], "xp": xp, "achievements": await check_achievements(c, ctx.user_id)}


@router.get("/lab-attempts/{id}")
async def attempt(ctx: C, id: UUID):
    row = await one(ctx.conn, "select * from lab_attempts where id=%s", [id])
    if not row: raise HTTPException(404, "Attempt not found")
    return row
