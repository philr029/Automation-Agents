"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { cacheResult, loadAssessment, saveVersion, startAssessment } from "@/lib/assessments";
import { audit, dbFor, requireOrg, type OrgSession } from "@/lib/auth";
import { planLimits, isPlan } from "@/lib/billing";
import { framework } from "@/lib/content";
import type { Query } from "@/lib/db";
import { asService } from "@/lib/db";
import { nextId } from "@/lib/ids";
import { isId, UserError } from "@/lib/records";
import { auditors, contributors, managers } from "@/lib/roles";
import type { AnswerValue, Result } from "@/lib/scoring";
import { emit } from "@/lib/workflows";
const bad = (m: string): never => { throw new UserError(m); };
const iso = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : null);

export async function addFramework(code: string, _f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(managers), fw = framework(code) ?? bad("Unknown framework."); await dbFor(s, async (q) => { const [n] = await q("select count(*) as n from org_frameworks where code <> $1", [code]), lim = planLimits[isPlan(s.org.plan) ? s.org.plan : "starter"].frameworks; if (n!.n >= lim) bad(`Your plan covers ${lim} ${lim === 1 ? "framework" : "frameworks"}. Change plan under Billing to add more.`); await q("insert into org_frameworks (org_id, code) values ($1,$2) on conflict do nothing", [s.org.id, code]); await audit(q, s, "framework.added", "frameworks", code, { name: fw.shortName }); }); redirect(`/app/frameworks/${code}`); });
}
export async function saveFramework(code: string, f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(managers), owner = str(f, "owner_id"); await dbFor(s, async (q) => { await q("update org_frameworks set scope=$2, scope_exclusions=$3, owner_id=$4, target_date=$5, renewal_date=$6, certification_body=$7, status=$8 where code=$1", [code, str(f, "scope", 4000) || null, str(f, "scope_exclusions", 4000) || null, isId(owner) ? owner : null, iso(str(f, "target_date")), iso(str(f, "renewal_date")), str(f, "certification_body") || null, ["preparing", "ready", "certified", "paused"].includes(str(f, "status")) ? str(f, "status") : "preparing"]); await audit(q, s, "framework.updated", "frameworks", code); }); return { ok: "Saved." }; });
}
export async function removeFramework(code: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { await q("delete from org_frameworks where code = $1", [code]); await audit(q, s, "framework.removed", "frameworks", code); }); redirect("/app/frameworks"); }); }
export async function newAssessment(f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(managers), code = str(f, "framework"), copy = str(f, "copy"), fw = framework(code) ?? bad("Choose a framework."); const id = await dbFor(s, async (q) => { if (!(await q("select 1 from org_frameworks where code = $1", [code])).length) bad("Add this framework first."); if (copy && (!isId(copy) || !(await q("select 1 from assessments where id = $1 and framework = $2", [copy, code])).length)) bad("The assessment to copy was not found."); const [w] = await q("select scope from org_frameworks where code = $1", [code]); const id = await startAssessment(q, s.org.id, s.userId, code, str(f, "title") || `${fw.shortName} assessment`, str(f, "scope", 4000) || w?.scope || null, copy || undefined); await audit(q, s, "assessments.started", "assessments", id); return id; }); redirect(`/app/assessments/${id}`); });
}
async function open(q: Query, id: string) { const l = isId(id) ? await loadAssessment(q, id) : null; if (!l || l.assessment.archived_at) return bad("That assessment was not found."); return l; }
export async function answer(id: string, question: string, v: { answer?: AnswerValue | null; note?: string; comment?: string; verified?: boolean }): Promise<{ result?: Result; error?: string }> {
  const r = await run(async () => {
    const s = await requireOrg(contributors); return { data: await dbFor(s, async (q) => {
      const l = await open(q, id), x = l.framework.questions.find((y) => y.id === question) ?? bad("That question was not found."), assessor = auditors.includes(s.org.role), content = v.answer !== undefined || v.note !== undefined;
      if (content && !["draft", "returned"].includes(l.assessment.status)) bad("This assessment is locked for review."); if (l.assessment.status === "approved") bad("This assessment is approved and cannot be changed. Start a repeat instead.");
      if ((v.comment !== undefined || v.verified !== undefined) && !assessor) bad("Only an assessor can do that."); if (v.answer && !["yes", "partial", "no", "unknown", "na"].includes(v.answer)) bad("Choose one of the answers."); if (v.answer === "na" && !x.allowNa) bad("This requirement always applies.");
      const old = l.rows[question]; if (v.verified && !["yes", "partial"].includes(old?.answer ?? "")) bad("Only an answer of in place or partly in place can be verified.");
      const next = { answer: v.answer !== undefined ? v.answer : old?.answer ?? null, note: v.note !== undefined ? v.note.trim().slice(0, 4000) || null : old?.note ?? null, comment: v.comment !== undefined ? v.comment.trim().slice(0, 4000) || null : old?.assessor_comment ?? null, verified: v.verified !== undefined ? v.verified : v.answer !== undefined && v.answer !== old?.answer ? false : old?.verified ?? false };
      await q("insert into assessment_answers (assessment_id, org_id, question_id, answer, note, assessor_comment, verified, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (assessment_id, question_id) do update set answer=excluded.answer, note=excluded.note, assessor_comment=excluded.assessor_comment, verified=excluded.verified, updated_by=excluded.updated_by, updated_at=now()", [id, s.org.id, question, next.answer, next.note, next.comment, next.verified, s.userId]);
      const n = (await loadAssessment(q, id))!; return n.result;
    }) };
  });
  if (r && r.data) { const res = r.data as Result; await asService((q) => cacheResult(q, id, res)); return { result: res }; } return { error: (r && r.error) || "That was not saved." };
}
const snapshot = (q: Query, s: OrgSession, code: string, id: string, r: Result) => audit(q, s, "assessment.snapshot", code, id, { score: r.score, blockers: r.blockers.length });
export async function saveCopy(id: string, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { await open(q, id); await saveVersion(q, s.org.id, s.userId, id, str(f, "reason") || "Saved by hand"); }); return { ok: "Version saved.", reset: true }; }); }
export async function submitAssessment(id: string, _f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { const l = await open(q, id); if (!["draft", "returned"].includes(l.assessment.status)) bad("This assessment has already been submitted."); if (l.result.counts.open) bad(`${l.result.counts.open} questions still need an answer. Use "Not sure" where you do not know.`); await saveVersion(q, s.org.id, s.userId, id, "Submitted for review"); await q("update assessments set status='submitted', submitted_by=$2, submitted_at=now() where id=$1", [id, s.userId]); await audit(q, s, "assessments.submitted", "assessments", id); }); await emit("assessments", id); return { ok: "Submitted for review. Answers are locked until it comes back." }; });
}
export async function decideAssessment(id: string, f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(managers), ok = f.get("decision") === "approve", comment = str(f, "comment", 4000); if (!ok && comment.length < 5) return { errors: { comment: "Say what needs to change" } };
    await dbFor(s, async (q) => { const l = await open(q, id); if (l.assessment.status !== "submitted") bad("This assessment is not waiting for review."); if (l.assessment.submitted_by === s.userId) bad("Someone other than the person who submitted it must review it."); await q("update assessments set status=$2, reviewer_comment=$3, approved_by=$4, approved_at=$5 where id=$1", [id, ok ? "approved" : "returned", comment || null, ok ? s.userId : null, ok ? new Date() : null]); if (ok) { await saveVersion(q, s.org.id, s.userId, id, "Approved"); await snapshot(q, s, l.framework.code, id, l.result); } await audit(q, s, `assessments.${ok ? "approved" : "returned"}`, "assessments", id); });
    return { ok: ok ? "Approved. This confirms the review, not certification." : "Returned with your comments." }; });
}
export async function archiveAssessment(id: string, on: boolean, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { await q("update assessments set archived_at = case when $2 then now() end where id = $1", [id, on]); await audit(q, s, `assessments.${on ? "archived" : "restored"}`, "assessments", id); }); return { ok: on ? "Archived." : "Restored." }; }); }
export async function gapsToActions(id: string, f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(contributors), pick = f.getAll("gap").map(String); if (!pick.length) return { error: "Choose at least one gap." }; let n = 0;
    await dbFor(s, async (q) => { const l = await open(q, id); for (const r of l.result.recommendations.filter((x) => pick.includes(x.id))) { if ((await q("select 1 from actions where source_id = $1 and title = $2 and archived_at is null and status not in ('done','verified')", [id, r.title])).length) continue; const due = new Date(Date.now() + (r.blocker ? 30 : r.priority === "high" ? 60 : 90) * 864e5).toISOString().slice(0, 10); await q("insert into actions (org_id, ref, title, detail, priority, due_date, source_type, source_id, created_by) values ($1,$2,$3,$4,$5,$6,'assessments',$7,$8)", [s.org.id, await nextId(q, s.org.id, "A"), r.title, `${r.detail}\n\nRequirement ${r.id}. Estimated effort: ${r.effortDays} days.`, r.priority, due, id, s.userId]); n++; } await audit(q, s, "actions.planned", "assessments", id, { count: n }); });
    return { ok: n ? `Added ${n} to your actions. Give each one an owner.` : "Those are already in your actions." }; });
}
