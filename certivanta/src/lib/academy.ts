import "server-only";
import { randomInt } from "node:crypto";
import QRCode from "qrcode";
import { appUrl } from "./brand";
import type { Course } from "./content-schema";
import { asService, type Query } from "./db";
import { addMonths, today } from "./format";
import { UserError } from "./records";
import { certificatePdf } from "./reports/pdf";

/** The assessment without its answers. This is the only version that may reach a browser before marking. */
export const examQuestions = (c: Course) => c.assessment.map((q) => ({ question: q.question, options: q.options }));
export type Marked = { score: number; passed: boolean; passMark: number; attemptsLeft: number; certificate: string | null; results: { question: string; options: string[]; chosen: number; correct: number; explanation: string }[] };
export const grade = (key: { answer: number }[], answers: number[]) => Math.floor((key.filter((q, i) => q.answer === answers[i]).length / key.length) * 100 + 1e-9);
const alphabet = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const certificateCode = () => "CV-" + Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("")).join("-");

/** Marking runs with the owner role because learners have no write access to scores or certificates. */
export async function markAttempt(ctx: { userId: string; orgId: string }, enrolmentId: string, answers: number[]): Promise<Marked> {
  return asService(async (q) => {
    const [e] = await q("select e.*, p.name as person_name, c.title, c.content, c.pass_mark, c.max_attempts, c.refresher_months from enrolments e join people p on p.id = e.person_id join courses c on c.slug = e.course_slug where e.id = $1 and e.org_id = $2 and p.user_id = $3 and e.archived_at is null for update of e", [enrolmentId, ctx.orgId, ctx.userId]);
    if (!e) throw new UserError("That course is not assigned to you.");
    if (e.status === "completed") throw new UserError("You have already passed this course.");
    const c = e.content as Course;
    if (answers.length !== c.assessment.length || answers.some((a, i) => !Number.isInteger(a) || a < 0 || a >= c.assessment[i]!.options.length)) throw new UserError("Answer every question before submitting.");
    const [{ n: lessons }] = (await q("select count(*) as n from lesson_progress where enrolment_id = $1 and lesson_slug = any($2)", [enrolmentId, c.lessons.map((l) => l.slug)])) as [{ n: number }];
    if (lessons < c.lessons.length) throw new UserError("Finish every lesson before taking the assessment.");
    const [{ n: used }] = (await q("select count(*) as n from attempts where enrolment_id = $1", [enrolmentId])) as [{ n: number }];
    if (used >= e.max_attempts) throw new UserError("You have used all your attempts. Ask your manager to reassign the course.");
    const score = grade(c.assessment, answers), passed = score >= e.pass_mark;
    await q("insert into attempts (org_id, enrolment_id, answers, score, passed) values ($1,$2,$3,$4,$5)", [ctx.orgId, enrolmentId, JSON.stringify(answers), score, passed]);
    let code: string | null = null;
    if (passed) {
      const due = e.refresher_months ? addMonths(today(), e.refresher_months) : null;
      await q("update enrolments set status = 'completed', score = $2, completed_at = now(), refresher_due = $3 where id = $1", [enrolmentId, score, due]);
      code = certificateCode();
      await q("insert into certificates (code, org_id, enrolment_id, person_name, course_title, score, expires_on) values ($1,$2,$3,$4,$5,$6,$7)", [code, ctx.orgId, enrolmentId, e.person_name, e.title, score, due]);
    } else await q("update enrolments set status = 'in_progress', score = greatest(coalesce(score,0), $2) where id = $1", [enrolmentId, score]);
    const attemptsLeft = Math.max(0, e.max_attempts - used - 1);
    // Correct answers are shown once passed or out of attempts, so a retake still tests knowledge.
    return { score, passed, passMark: e.pass_mark, attemptsLeft, certificate: code, results: c.assessment.map((x, i) => ({ question: x.question, options: x.options, chosen: answers[i]!, correct: passed || !attemptsLeft || answers[i] === x.answer ? x.answer : -1, explanation: passed || !attemptsLeft || answers[i] === x.answer ? x.explanation : "Not quite. Go back over the lesson and try again." })) };
  });
}
/** Public check. Shows initials and the course, never the full name, employer or score. */
export async function verifyCertificate(code: string) {
  if (!/^CV-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code)) return null;
  const [c] = await asService((q) => q("select c.code, c.person_name, c.course_title, c.issued_on, c.expires_on, c.revoked_at, o.is_demo from certificates c join organisations o on o.id = c.org_id where c.code = $1", [code]));
  if (!c) return null;
  return { code: c.code as string, initials: (c.person_name as string).split(/\s+/).map((x) => x[0]!.toUpperCase() + ".").join(" "), course: c.course_title as string, issued: c.issued_on as string, expires: c.expires_on as string | null, status: c.revoked_at ? ("withdrawn" as const) : c.expires_on && c.expires_on < today() ? ("refresher due" as const) : ("valid" as const), demo: c.is_demo as boolean };
}
export async function renderCertificate(q: Query, code: string) {
  const [c] = await q("select c.*, o.name as org, o.is_demo from certificates c join organisations o on o.id = c.org_id where c.code = $1", [code]);
  if (!c) return null;
  const url = `${appUrl()}/verify/${c.code}`;
  return certificatePdf({ name: c.person_name, course: c.course_title, score: c.score, issued: c.issued_on, expires: c.expires_on, code: c.code, url: url.replace(/^https?:\/\//, ""), qr: await QRCode.toBuffer(url, { margin: 0, width: 300, color: { dark: "#081426", light: "#F8FAFC" } }), org: c.org, demo: c.is_demo });
}
/** Seats: an organisation can hold as many open and completed enrolments on a course as seats bought. A null course means an all-courses seat. */
export async function seatsFor(q: Query, orgId: string) {
  const [r] = await q("select coalesce(sum(quantity),0) as total from training_seats where org_id = $1", [orgId]);
  const [u] = await q("select count(distinct person_id) as used from enrolments where org_id = $1 and archived_at is null", [orgId]);
  return { total: Number(r!.total), used: Number(u!.used) };
}
