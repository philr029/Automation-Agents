"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { linkTarget } from "@/lib/app-data";
import { audit, dbFor, requireOrg } from "@/lib/auth";
import type { Query } from "@/lib/db";
import { moduleByKey, type Module } from "@/lib/modules";
import { checkRules, getRecord, isId, parseForm, saveRecord, setArchived, UserError } from "@/lib/records";
import { managers } from "@/lib/roles";
import { storeFile } from "@/lib/storage";
import { formFile } from "@/lib/uploads";
import { emit } from "@/lib/workflows";

const mod = (key: string): Module => { const m = moduleByKey("org", key); if (!m) throw new UserError("Unknown register."); return m; };
const emits = (k: string) => (["findings", "risks", "incidents"].includes(k) ? (k as "findings" | "risks" | "incidents") : null);
export async function save(key: string, id: string | null, f: FormData): Promise<FormState> {
  return run(async () => {
    const m = mod(key), s = await requireOrg(); if (!m.write.includes(s.org.role)) throw new UserError("You do not have permission to change this.");
    const employee = s.org.role === "employee"; if (employee && id) throw new UserError("Ask your compliance team to update this report.");
    // Employees report what happened. Triage fields are for the people handling it.
    const view = employee ? { ...m, owner: false, fields: m.fields.map((x) => (x.group || x.name === "regulator_assessed" ? { ...x, type: "text" as const, required: false } : x)) } : m;
    if (employee) for (const x of m.fields) if (x.group || x.name === "regulator_assessed") f.delete(x.name);
    const { values, errors } = parseForm(view, f); if (employee) { delete values.regulator_assessed; values.status = "reported"; } if (Object.keys(errors).length) return { errors };
    const up = key === "evidence" ? await formFile({ userId: s.userId, orgId: s.org.id }, f) : null;
    const out = await dbFor(s, async (q) => {
      const before = id ? await getRecord(q, m, id) : null; if (id && !before) throw new UserError("That record was not found.");
      const seen = Number(f.get("_seen")); if (before && seen && new Date(before.updated_at).getTime() !== seen) throw new UserError("Someone else changed this while you were editing. Copy anything you need, then refresh the page.");
      const bad = checkRules(m, { ...before, ...values }, before); if (Object.keys(bad).length) return { errors: bad };
      if (key === "findings" && values.status === "closed" && before?.status !== "closed") Object.assign(values, { closed_by: s.userId, closed_at: new Date() });
      if (key === "actions" && values.status === "verified" && before?.status !== "verified") { const [me] = await q("select id from people where user_id = $1", [s.userId]); if (values.owner_id && me?.id === values.owner_id) return { errors: { status: "Someone other than the owner should verify this" } }; values.verified_by = s.userId; }
      if (key === "incidents" && values.status === "closed") values.closed_at = before?.closed_at ?? new Date();
      if (up?.file) values.file_id = (await storeFile(q, s.org.id, s.userId, up.file)).id;
      if (key === "findings" && !id) { const a = str(f, "audit_id"); if (isId(a)) values.audit_id = a; }
      const r = await saveRecord(q, m, s.org.id, s.userId, values, id ?? undefined); await audit(q, s, `${key}.${id ? "updated" : "created"}`, key, r.id, { ref: r.ref }); return { id: r.id };
    });
    if ("errors" in out) return { errors: out.errors }; await up?.done(); const k = emits(key); if (k) await emit(k, out.id); redirect(`/app/${key}/${out.id}?saved=1`);
  });
}
export async function archive(key: string, id: string, on: boolean, _f: FormData): Promise<FormState> { return run(async () => { const m = mod(key), s = await requireOrg(m.write.filter((r) => r !== "employee")); await dbFor(s, async (q) => { await setArchived(q, m, id, on); await audit(q, s, `${key}.${on ? "archived" : "restored"}`, key, id); }); return { ok: on ? "Archived. You can restore it at any time." : "Restored." }; }); }
export async function addLink(type: string, id: string, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(); await dbFor(s, async (q) => { const t = await linkTarget(q, str(f, "to")), self = await linkTarget(q, `${type}:${id}`); if (!t || !self) return void bad("Choose a record to link."); await q("insert into record_links (org_id, a_type, a_id, b_type, b_id, created_by) select $1,$2,$3,$4,$5,$6 where not exists (select 1 from record_links where a_type = $4 and a_id = $5 and b_type = $2 and b_id = $3) on conflict do nothing", [s.org.id, type, id, t.type, t.id, s.userId]); await audit(q, s, "link.added", type, id, t); }); return { ok: "Linked." }; }); }
const bad = (m: string): never => { throw new UserError(m); };
export async function removeLink(type: string, id: string, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(), [bt, bid] = str(f, "to").split(":"); await dbFor(s, async (q) => { await q("delete from record_links where (a_type = $1 and a_id = $2 and b_type = $3 and b_id = $4) or (a_type = $3 and a_id = $4 and b_type = $1 and b_id = $2)", [type, id, bt, bid]); await audit(q, s, "link.removed", type, id); }); return { ok: "Link removed." }; }); }
export async function completeAction(id: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(); await dbFor(s, async (q) => { if (!(await q("update actions set status = 'done', completed_at = now() where id = $1 and archived_at is null returning id", [id])).length) bad("You cannot change this action."); await audit(q, s, "actions.completed", "actions", id); }); return { ok: "Marked as done." }; }); }
export async function acceptRisk(id: string, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers), note = str(f, "note", 2000); if (note.length < 20) return { errors: { note: "Explain why living with this risk is reasonable, in a sentence or two" } }; await dbFor(s, async (q) => { if (!(await q("update risks set status = 'accepted', acceptance_note = $2, accepted_by = $3, accepted_at = now() where id = $1 and archived_at is null returning id", [id, note, s.userId])).length) bad("That risk was not found."); await audit(q, s, "risks.accepted", "risks", id, { note }); }); return { ok: "Acceptance recorded." }; }); }

// Audits
export async function saveItem(auditId: string, itemId: string | null, f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(), question = str(f, "question", 1000), result = str(f, "result") || "not_tested"; if (question.length < 5) return { errors: { question: "Enter the question" } };
    await dbFor(s, async (q) => { await openAudit(q, auditId); const v = [question, str(f, "reference") || null, result, str(f, "notes", 5000) || null, str(f, "evidence_note", 2000) || null, str(f, "interviewee") || null]; if (itemId) { if (!(await q("update audit_items set question=$2, reference=$3, result=$4, notes=$5, evidence_note=$6, interviewee=$7, updated_at=now() where id=$1 returning id", [itemId, ...v])).length) bad("That checklist item was not found."); } else await q("insert into audit_items (org_id, audit_id, position, question, reference, result, notes, evidence_note, interviewee) values ($1,$2,(select coalesce(max(position),0)+1 from audit_items where audit_id=$2),$3,$4,$5,$6,$7,$8)", [s.org.id, auditId, ...v]); await audit(q, s, "audit.item_saved", "audits", auditId); });
    return { ok: "Saved.", reset: !itemId }; });
}
async function openAudit(q: Query, id: string) { const [a] = await q("select * from audits where id = $1 and archived_at is null", [id]); if (!a) bad("That audit was not found."); if (a!.status === "closed") bad("This audit is closed and cannot be changed."); return a!; }
export async function removeItem(auditId: string, itemId: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(); await dbFor(s, async (q) => { await openAudit(q, auditId); await q("delete from audit_items where id = $1 and audit_id = $2", [itemId, auditId]); }); return { ok: "Removed." }; }); }
export async function addChecklist(auditId: string, code: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(), { framework } = await import("@/lib/content"), fw = framework(code); if (!fw) return bad("Choose a framework on the audit first."); await dbFor(s, async (q) => { await openAudit(q, auditId); for (const [i, x] of fw.questions.entries()) await q("insert into audit_items (org_id, audit_id, position, question, reference) select $1,$2,$3,$4,$5 where not exists (select 1 from audit_items where audit_id=$2 and question=$4)", [s.org.id, auditId, 100 + i, x.text, x.reference]); }); return { ok: `Added ${fw.questions.length} questions from ${fw.shortName}.` }; }); }
export async function closeAudit(auditId: string, f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(), conclusion = str(f, "conclusion", 5000); if (conclusion.length < 20) return { errors: { conclusion: "Write a short conclusion before closing" } };
    await dbFor(s, async (q) => { const a = await openAudit(q, auditId); if (!a.independence_confirmed && !a.conflict_note) bad("Confirm the auditor's independence, or record how the conflict is handled, before closing."); const [n] = await q("select count(*) filter (where result = 'not_tested') as untested, count(*) as total from audit_items where audit_id = $1", [auditId]); if (!n!.total) bad("Add at least one checklist question before closing."); if (n!.untested) bad(`${n!.untested} checklist questions have no result. Record one, or remove them.`); const [o] = await q("select count(*) as n from findings where audit_id = $1 and archived_at is null and type in ('major','minor') and status = 'open'", [auditId]); if (o!.n) bad(`${o!.n} nonconformities have no planned action yet. Agree the action for each before closing.`); await q("update audits set status = 'closed', conclusion = $2, closed_by = $3, closed_at = now() where id = $1", [auditId, conclusion, s.userId]); await audit(q, s, "audits.closed", "audits", auditId); });
    return { ok: "Audit closed. Findings stay open until each one is fixed and checked." }; });
}
export async function readAll(_f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(); await dbFor(s, (q) => q("update notifications set read_at = now() where read_at is null")); return { ok: "All marked as read." }; }); }
