import { notFound } from "next/navigation";
import { Player } from "@/components/course-player";
import { Head, Md, Note, Sources } from "@/components/ui";
import { examQuestions } from "@/lib/academy";
import { dbFor, requireOrg } from "@/lib/auth";
import type { Course } from "@/lib/content-schema";
import { fmtDate } from "@/lib/format";
import { isId } from "@/lib/records";
export const metadata = { title: "Course" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, s = await requireOrg(); if (!isId(id)) notFound();
  const d = await dbFor(s, async (q) => { const [e] = await q("select e.*, c.title, c.content, c.pass_mark, c.max_attempts, x.code from enrolments e join people p on p.id = e.person_id join courses c on c.slug = e.course_slug left join certificates x on x.enrolment_id = e.id where e.id = $1 and p.user_id = $2 and e.archived_at is null", [id, s.userId]); return e ? { e, done: (await q("select lesson_slug from lesson_progress where enrolment_id = $1", [id])).map((x) => x.lesson_slug as string), used: (await q("select count(*) as n from attempts where enrolment_id = $1", [id]))[0]!.n as number } : null; });
  if (!d) notFound(); const c = d.e.content as Course;
  return <><Head crumbs={[{ href: "/app/training", label: "Training" }, { label: d.e.title }]} title={d.e.title} intro={c.summary} actions={d.e.code && <a className="btn btn-primary" href={`/api/certificates/${d.e.code}`}>Certificate</a>} />{d.e.status === "completed" && <div className="mb-6"><Note tone="good">You passed with {d.e.score}% on {fmtDate(d.e.completed_at)}. You can go back over any lesson.</Note></div>}
    <Player id={id} lessons={c.lessons} exam={examQuestions(c)} doneInit={d.done} passMark={d.e.pass_mark} attemptsLeft={d.e.max_attempts - d.used} passed={d.e.status === "completed"} />
    <div className="mt-12 grid gap-4">{c.resources.map((r) => <details key={r.slug} className="panel px-5 py-3"><summary className="min-h-6 font-display font-medium">Take away: {r.title}</summary><Md src={r.md} className="mt-4" level={3} /></details>)}<details className="panel px-5 py-3"><summary className="min-h-6 font-display font-medium">Objectives and sources</summary><ul className="mt-3 list-disc pl-5">{c.objectives.map((o) => <li key={o}>{o}</li>)}</ul><Sources items={c.sources} /></details></div></>;
}
