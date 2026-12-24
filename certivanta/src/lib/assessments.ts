import "server-only";
import type { Query } from "./db";
import { framework } from "./content";
import { today } from "./format";
import { score, type Answers, type AnswerValue, type Result } from "./scoring";
import { UserError } from "./records";

export type AnswerRow = { question_id: string; answer: AnswerValue | null; note: string | null; assessor_comment: string | null; verified: boolean };
export type EvidenceRef = { id: string; ref: string; title: string; question_ids: string[]; expires_on: string | null; status: string; file_id: string | null };
export async function loadAssessment(q: Query, id: string) {
  const [a] = await q("select a.*, u.name as approver, s.name as submitter from assessments a left join users u on u.id = a.approved_by left join users s on s.id = a.submitted_by where a.id = $1", [id]);
  if (!a) return null;
  const fw = framework(a.framework);
  if (!fw) throw new Error(`Unknown framework ${a.framework}`);
  const rows = await q<AnswerRow>("select question_id, answer, note, assessor_comment, verified from assessment_answers where assessment_id = $1", [id]);
  const evidence = await q<EvidenceRef>("select id, ref, title, question_ids, expires_on, status, file_id from evidence where org_id = $2 and archived_at is null and question_ids && $1", [fw.questions.map((x) => x.id), a.org_id]);
  // Expired or superseded evidence no longer supports an answer.
  const backed = new Set(evidence.filter((e) => e.status === "current" && (!e.expires_on || e.expires_on >= today())).flatMap((e) => e.question_ids));
  const answers: Answers = Object.fromEntries(rows.map((r) => [r.question_id, { answer: r.answer, verified: r.verified, hasEvidence: backed.has(r.question_id) }]));
  return { assessment: a, framework: fw, rows: Object.fromEntries(rows.map((r) => [r.question_id, r])) as Record<string, AnswerRow>, evidence, answers, result: score(fw.questions, answers) };
}
export const cacheResult = (q: Query, id: string, r: Result) => q("update assessments set score = $2, completeness = $3, confidence = $4, blockers = $5, updated_at = now() where id = $1", [id, r.score, r.completeness, r.confidence, r.blockers.length]);
export async function saveVersion(q: Query, orgId: string, userId: string, id: string, reason: string) {
  const l = (await loadAssessment(q, id))!;
  await q("insert into assessment_versions (org_id, assessment_id, version, reason, answers, result, created_by) values ($1,$2,(select coalesce(max(version),0)+1 from assessment_versions where assessment_id = $2),$3,$4,$5,$6)", [orgId, id, reason, JSON.stringify({ rows: l.rows, answers: l.answers }), JSON.stringify(l.result), userId]);
}
export async function startAssessment(q: Query, orgId: string, userId: string, code: string, title: string, scope: string | null, copyFrom?: string) {
  const fw = framework(code);
  if (!fw) throw new UserError("Choose a framework.");
  const [{ ref }] = (await q("select next_ref($1,'RA') as ref", [orgId])) as [{ ref: string }];
  const [a] = await q("insert into assessments (org_id, ref, framework, framework_version, title, scope, previous_id, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id", [orgId, ref, code, fw.version, title, scope, copyFrom ?? null, userId]);
  // A repeat starts from last time's answers, but nothing stays verified.
  if (copyFrom) await q("insert into assessment_answers (assessment_id, org_id, question_id, answer, note, updated_by) select $1, org_id, question_id, answer, note, $3 from assessment_answers where assessment_id = $2", [a!.id, copyFrom, userId]);
  await cacheResult(q, a!.id, (await loadAssessment(q, a!.id))!.result);
  return a!.id as string;
}
/** Every query names the organisation, because jobs run these with the owner role, where RLS does not apply.
 * Latest assessment per framework, scored live. */
type Loaded = NonNullable<Awaited<ReturnType<typeof loadAssessment>>>;
export async function latestAssessments(q: Query, orgId: string) {
  const ids = await q<{ id: string }>("select distinct on (framework) id from assessments where org_id = $1 and archived_at is null order by framework, created_at desc", [orgId]);
  const out: Loaded[] = [];
  for (const r of ids) { const l = await loadAssessment(q, r.id); if (l) out.push(l); } // One at a time: a transaction shares one connection.
  return out;
}
