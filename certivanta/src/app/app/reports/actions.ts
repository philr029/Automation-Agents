"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { audit, dbFor, requireOrg } from "@/lib/auth";
import { isId, UserError } from "@/lib/records";
import { buildReport, reportTypes, saveReport, type ReportType } from "@/lib/reports/data";
import { contributors, managers } from "@/lib/roles";
export async function createReport(f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(contributors), type = str(f, "type"), a = str(f, "assessment"), u = str(f, "audit"); if (!(type in reportTypes)) return { errors: { type: "Choose a report" } }; const id = await dbFor(s, async (q) => { const r = await saveReport(q, s.org.id, s.userId, await buildReport(q, s.org.id, type as ReportType, { assessmentId: isId(a) ? a : undefined, auditId: isId(u) ? u : undefined })); await audit(q, s, "reports.created", "reports", r.id, { type }); return r.id; }); redirect(`/app/reports/${id}`); }); }
export async function approveReport(id: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { if (!(await q("update reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1 and status = 'draft' returning id", [id, s.userId])).length) throw new UserError("That report was already approved."); await audit(q, s, "reports.approved", "reports", id); }); return { ok: "Approved." }; }); }
export async function archiveReport(id: string, _f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(managers); await dbFor(s, async (q) => { await q("update reports set archived_at = now() where id = $1", [id]); await audit(q, s, "reports.archived", "reports", id); }); redirect("/app/reports"); }); }
