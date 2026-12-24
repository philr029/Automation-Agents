"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/client";
import { markAttempt, seatsFor } from "@/lib/academy";
import { run, str } from "@/lib/action";
import { audit, dbFor, requireOrg } from "@/lib/auth";
import { asService } from "@/lib/db";
import { rateLimit } from "@/lib/ratelimit";
import { isId, UserError } from "@/lib/records";
import { managers, type OrgRole } from "@/lib/roles";
const assigners: OrgRole[] = [...managers, "department_manager"];
export async function finishLesson(id: string, lesson: string): Promise<FormState> { return run(async () => { const s = await requireOrg(); await dbFor(s, async (q) => { const [e] = await q("select c.content from enrolments e join courses c on c.slug = e.course_slug where e.id = $1 and e.archived_at is null", [id]); if (!e?.content.lessons.some((l: { slug: string }) => l.slug === lesson)) throw new UserError("That lesson was not found."); await q("insert into lesson_progress (org_id, enrolment_id, lesson_slug) values ($1,$2,$3) on conflict do nothing", [s.org.id, id, lesson]); }); await asService((q) => q("update enrolments set status = 'in_progress', started_at = coalesce(started_at, now()) where id = $1 and org_id = $2 and status = 'assigned'", [id, s.org.id])); return { ok: "Lesson complete." }; }); }
export async function submitExam(id: string, answers: number[]): Promise<FormState> { return run(async () => { const s = await requireOrg(); await rateLimit(`exam:${s.userId}`, 20, 3600); return { ok: "Marked.", data: await markAttempt({ userId: s.userId, orgId: s.org.id }, id, answers) }; }); }
export async function assign(f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg(assigners), course = str(f, "course"), who = str(f, "who"), due = str(f, "due"), errors: Record<string, string> = {}; if (!course) errors.course = "Choose a course"; if (!who) errors.who = "Choose who should take it"; if (due && !/^\d{4}-\d\d-\d\d$/.test(due)) errors.due = "Enter a date"; if (Object.keys(errors).length) return { errors };
    const n = await dbFor(s, async (q) => {
      const people = who === "all" ? await q("select id from people where archived_at is null and status = 'active'") : who.startsWith("d:") ? await q("select id from people where archived_at is null and status = 'active' and department = $1", [who.slice(2)]) : isId(who) ? await q("select id from people where id = $1", [who]) : [];
      if (!people.length) throw new UserError("Nobody matches that choice."); await q("select pg_advisory_xact_lock(hashtext($1))", [s.org.id]);
      const seats = await seatsFor(q, s.org.id), [fresh] = await q("select count(*) as n from unnest($1::uuid[]) x where not exists (select 1 from enrolments e where e.person_id = x and e.archived_at is null)", [people.map((p) => p.id)]);
      if (seats.used + fresh!.n > seats.total) throw new UserError(`That needs ${fresh!.n} more learner seats and you have ${Math.max(0, seats.total - seats.used)} free. Contact us to add seats.`);
      const r = await q("insert into enrolments (org_id, person_id, course_slug, mandatory, due_date, assigned_by) select $1, x, $2, $3, $4, $5 from unnest($6::uuid[]) x on conflict do nothing returning person_id", [s.org.id, course, !!f.get("mandatory"), due || null, s.userId, people.map((p) => p.id)]);
      await audit(q, s, "training.assigned", "courses", course, { people: r.length }); return r;
    });
    if (n.length) await asService((q) => q("insert into notifications (org_id, user_id, title, body, href) select p.org_id, p.user_id, 'New course: ' || c.title, $3, '/app/training' from people p, courses c where p.id = any($1) and p.user_id is not null and c.slug = $2", [n.map((x) => x.person_id), course, due ? `Please finish it by ${due}.` : "Take it when you are ready."]));
    return { ok: n.length ? `Assigned to ${n.length} ${n.length === 1 ? "person" : "people"}. Anyone already taking it was left as they were.` : "Everyone you chose is already taking it." };
  });
}
export async function selfEnrol(slug: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(assigners); const id = await dbFor(s, async (q) => { const [me] = await q("select id from people where user_id = $1", [s.userId]); if (!me) throw new UserError("Your login is not linked to a person record."); const [had] = await q("select id from enrolments where person_id = $1 and course_slug = $2 and status <> 'completed' and archived_at is null", [me.id, slug]); if (had) return had.id; const seats = await seatsFor(q, s.org.id), [mine] = await q("select 1 from enrolments where person_id = $1 and archived_at is null limit 1", [me.id]); if (!mine && seats.used >= seats.total) throw new UserError("You have no learner seats free."); return (await q("insert into enrolments (org_id, person_id, course_slug, assigned_by) values ($1,$2,$3,$4) returning id", [s.org.id, me.id, slug, s.userId]))[0]!.id; }); redirect(`/app/training/${id}`); }); }
export async function withdraw(f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(assigners), id = str(f, "id"); await dbFor(s, async (q) => { await q("update enrolments set archived_at = now() where id = $1 and status <> 'completed'", [id]); await audit(q, s, "training.withdrawn", "enrolments", id); }); return { ok: "Withdrawn." }; }); }
