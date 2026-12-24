"use server";
import type { FormState } from "@/components/client";
import { run } from "@/lib/action";
import { ask, planActions } from "@/lib/assistant";
import { audit, dbFor, requireOrg } from "@/lib/auth";
import { nextId } from "@/lib/ids";
import { rateLimit } from "@/lib/ratelimit";
import { isId, UserError } from "@/lib/records";
import { contributors } from "@/lib/roles";
export async function askAssistant(question: string): Promise<FormState> { return run(async () => { const s = await requireOrg(); await rateLimit(`ai:${s.userId}`, 20, 60); const r = await ask(s, String(question)); return { ok: "Answered", data: { ...r, plan: r.proposal && contributors.includes(s.org.role) ? await dbFor(s, (q) => planActions(q, s, r.proposal!)) : null } }; }); }
export async function addPlan(id: string, titles: string[]): Promise<FormState> { return run(async () => { const s = await requireOrg(contributors); if (!isId(id) || !titles.length) throw new UserError("Choose at least one action."); let n = 0; await dbFor(s, async (q) => { for (const p of (await planActions(q, s, id)).filter((x) => titles.includes(x.title))) { if ((await q("select 1 from actions where source_id = $1 and title = $2 and archived_at is null and status not in ('done','verified')", [id, p.title])).length) continue; await q("insert into actions (org_id, ref, title, detail, priority, due_date, source_type, source_id, created_by) values ($1,$2,$3,$4,$5,$6,'assessments',$7,$8)", [s.org.id, await nextId(q, s.org.id, "A"), p.title, p.detail, p.priority, p.due, id, s.userId]); n++; } await audit(q, s, "assistant.plan_added", "assessments", id, { count: n }); }); return { ok: n ? `Added ${n} actions. Give each one an owner.` : "Those are already in your actions." }; }); }
