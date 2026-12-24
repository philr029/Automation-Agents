"use server";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { audit, dbFor, requireOrg } from "@/lib/auth";
import { asService } from "@/lib/db";
import { nextId } from "@/lib/ids";
import { rateLimit } from "@/lib/ratelimit";
import { isId, UserError } from "@/lib/records";
import { storeFile } from "@/lib/storage";
import { formFile } from "@/lib/uploads";
const priorities = ["low", "normal", "high", "urgent"];
export async function raiseTicket(f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg(), subject = str(f, "subject", 160), body = str(f, "body", 8000), type = ["support", "feature"].includes(str(f, "type")) ? str(f, "type") : "support", priority = priorities.includes(str(f, "priority")) ? str(f, "priority") : "normal", errors: Record<string, string> = {}; if (subject.length < 5) errors.subject = "Enter a short subject"; if (body.length < 10) errors.body = "Tell us a little more"; if (Object.keys(errors).length) return { errors }; await rateLimit(`ticket:${s.userId}`, 10, 3600);
    const [sla] = await asService((q) => q("select value from settings where key = 'sla'")), hours = Number(sla?.value?.[priority] ?? 24), up = await formFile({ userId: s.userId, orgId: s.org.id }, f), ref = await asService((q) => nextId(q, null, "TK")), id = await dbFor(s, async (q) => { const [t] = await q("insert into tickets (ref, org_id, requester_id, requester_email, type, subject, priority, first_response_due) values ($1,$2,$3,$4,$5,$6,$7, now() + make_interval(hours => $8)) returning id", [ref, s.org.id, s.userId, s.email, type, subject, priority, hours]); const file = up.file ? (await storeFile(q, s.org.id, s.userId, up.file)).id : null; await q("insert into ticket_messages (ticket_id, author_id, author_name, body, file_id) values ($1,$2,$3,$4,$5)", [t!.id, s.userId, s.name, body, file]); await audit(q, s, "tickets.raised", "tickets", t!.id); return t!.id; }); await up.done(); redirect(`/app/support/${id}`); });
}
export async function replyTicket(id: string, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(), body = str(f, "body", 8000); if (body.length < 2) return { errors: { body: "Write a message" } }; if (!isId(id)) throw new UserError("Not found."); await rateLimit(`reply:${s.userId}`, 30, 3600); await dbFor(s, (q) => q("insert into ticket_messages (ticket_id, author_id, author_name, body) values ($1,$2,$3,$4)", [id, s.userId, s.name, body])); await asService((q) => q("update tickets set status = 'open', updated_at = now() where id = $1 and org_id = $2", [id, s.org.id])); return { ok: "Sent.", reset: true }; }); }
