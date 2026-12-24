"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { draftPolicy } from "@/lib/assistant";
import { audit, dbFor, requireOrg } from "@/lib/auth";
import { policyTemplates } from "@/lib/content";
import type { Query } from "@/lib/db";
import { asService } from "@/lib/db";
import { addMonths, fillTemplate, fmtDate, today } from "@/lib/format";
import { nextId } from "@/lib/ids";
import { isId, UserError } from "@/lib/records";
import { managers } from "@/lib/roles";
const bad = (m: string): never => { throw new UserError(m); };
const get = async (q: Query, id: string) => (isId(id) && (await q("select * from policies where id = $1 and archived_at is null", [id]))[0]) || bad("That policy was not found.");
export async function createPolicy(f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg(managers), how = str(f, "how"), title = str(f, "title", 160), t = policyTemplates().find((x) => x.slug === str(f, "template"));
    if (how === "template" && !t) return { errors: { template: "Choose a template" } }; if (how !== "template" && title.length < 4) return { errors: { title: "Enter a title" } };
    const due = addMonths(today(), t?.reviewMonths ?? 12), draft = how === "template" ? { body: fillTemplate(t!.body, { organisation: s.org.name, owner: "[Owner]", approver: "[Approver]", effective_date: fmtDate(today()), review_date: fmtDate(due) }), ai: false, note: "" } : how === "draft" ? await draftPolicy(s, title, str(f, "notes", 3000)) : { body: "## Purpose\n\n## Scope\n\n## Rules\n\n## Responsibilities\n", ai: false, note: "" };
    const id = await dbFor(s, async (q) => { const [p] = await q("insert into policies (org_id, ref, title, category, template, body, review_date, requires_ack, ai_assisted, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id", [s.org.id, await nextId(q, s.org.id, "PO"), title || t!.title, t?.category ?? null, how === "template" ? t!.slug : null, draft.body, due, t?.requiresAcknowledgement ?? true, draft.ai, s.userId]); await audit(q, s, "policies.created", "policies", p!.id, { ai: draft.ai }); return p!.id; });
    redirect(`/app/policies/${id}/edit${draft.note ? `?note=${encodeURIComponent(draft.note)}` : ""}`);
  });
}
export async function savePolicy(id: string, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg(managers), title = str(f, "title", 160), body = str(f, "body", 100_000), owner = str(f, "owner_id"), review = str(f, "review_date"); if (title.length < 4) return { errors: { title: "Enter a title" } }; if (body.length < 50) return { errors: { body: "Write the policy before saving" } };
    await dbFor(s, async (q) => { const p = await get(q, id); if (!["draft", "in_review"].includes(p.status)) bad("Start a new version to change this policy."); if (new Date(p.updated_at).getTime() !== Number(f.get("_seen"))) bad("Someone else changed this while you were editing. Copy your text, then refresh the page."); await q("update policies set title=$2, body=$3, owner_id=$4, review_date=$5, requires_ack=$6, category=$7, status='draft' where id=$1", [id, title, body, isId(owner) ? owner : null, /^\d{4}-\d\d-\d\d$/.test(review) ? review : null, !!f.get("requires_ack"), str(f, "category") || null]); await audit(q, s, "policies.updated", "policies", id); });
    redirect(`/app/policies/${id}?saved=1`);
  });
}
export async function movePolicy(id: string, to: "in_review" | "draft" | "approved" | "published" | "revise", f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg(managers);
    const title = await dbFor(s, async (q) => {
      const p = await get(q, id);
      if (to === "in_review") { if (p.status !== "draft") bad("Only a draft can be sent for review."); if (/\[(Owner|Approver|Decide)/i.test(p.body) || /\[(Say|First rule|Role)/.test(p.body)) bad("Fill in the parts in square brackets first, such as [Owner]."); await q("update policies set status='in_review' where id=$1", [id]); }
      if (to === "draft") { if (p.status !== "in_review") bad("This policy is not in review."); await q("update policies set status='draft' where id=$1", [id]); }
      if (to === "approved") { if (p.status !== "in_review") bad("Send the policy for review first."); if (!f.get("read")) bad("Confirm that you have read the whole policy."); await q("update policies set status='approved', approved_by=$2, approved_at=now() where id=$1", [id, s.userId]); await q("insert into policy_versions (org_id, policy_id, version, title, body, change_note, approved_by, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)", [s.org.id, id, p.version, p.title, p.body, str(f, "note", 500) || null, s.userId, p.created_by]); }
      if (to === "published") { if (p.status !== "approved") bad("Approve the policy first."); await q("update policies set status='published', published_at=now() where id=$1", [id]); }
      if (to === "revise") { if (!["approved", "published"].includes(p.status)) bad("This version is still being written."); await q("update policies set status='draft', version=version+1, approved_by=null, approved_at=null, published_at=null where id=$1", [id]); }
      await audit(q, s, `policies.${to}`, "policies", id, { version: p.version }); return p;
    });
    if (to === "published" && title.requires_ack) await asService((q) => q("insert into notifications (org_id, user_id, title, body, href) select $1, user_id, $2, 'Please read it and confirm.', $3 from people where org_id = $1 and user_id is not null and archived_at is null and status = 'active'", [s.org.id, `Read: ${title.title}`, `/app/policies/${id}`]));
    return { ok: { in_review: "Sent for review.", draft: "Back in draft.", approved: "Approved. Publish it when you are ready.", published: "Published. Everyone who needs to read it has been told.", revise: "New version started." }[to] };
  });
}
export async function acknowledge(id: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(); await dbFor(s, async (q) => { const p = await get(q, id), [me] = await q("select id from people where user_id = $1", [s.userId]); if (!me) bad("Your login is not linked to a person record. Ask your administrator."); await q("insert into policy_acks (org_id, policy_id, version, person_id, user_id) values ($1,$2,$3,$4,$5) on conflict do nothing", [s.org.id, id, p.version, me!.id, s.userId]); await audit(q, s, "policies.acknowledged", "policies", id, { version: p.version }); }); return { ok: "Thank you. Your confirmation is recorded." }; }); }
export async function remind(id: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, (q) => get(q, id)); const r = await asService((q) => q("insert into notifications (org_id, user_id, title, body, href) select p.org_id, x.user_id, 'Reminder: ' || p.title, 'This policy is waiting for you to read and confirm.', '/app/policies/' || p.id from policies p join people x on x.org_id = p.org_id and x.user_id is not null and x.archived_at is null and x.status = 'active' where p.id = $1 and p.org_id = $2 and p.status = 'published' and not exists (select 1 from policy_acks a where a.policy_id = p.id and a.version = p.version and a.person_id = x.id) returning id", [id, s.org.id])); return { ok: r.length ? `Reminded ${r.length} ${r.length === 1 ? "person" : "people"}.` : "Everyone with a login has confirmed." }; }); }
export async function archivePolicy(id: string, on: boolean, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { await q("update policies set archived_at = case when $2 then now() end where id = $1", [id, on]); await audit(q, s, on ? "policies.archived" : "policies.restored", "policies", id); }); return { ok: on ? "Archived." : "Restored." }; }); }
