"use server";

/**
 * Server actions for the Lead Assistant, validation rules, task templates, saved views, enrichment, sessions,
 * data erasure and alert delivery. Same contract as src/app/actions.ts: authorise on the server (gate), validate,
 * do the work, audit. Nothing here writes to Dynamics.
 */
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { enrichEnquiry } from "@/engine/enrichment";
import { ruleProblem } from "@/engine/validationRules";
import { drain, enqueue } from "@/jobs/runner";
import { eraseEnquiry } from "@/lib/erase";
import { rateLimit } from "@/lib/ratelimit";
import { OutOfScopeError, assertEnquiryInScope } from "@/lib/scope";
import { requireUser, revokeSession, type Permission } from "@/lib/session";
import { audit, getSettings, saveSettings } from "@/lib/store";
import { ask, proposeFollowUp } from "@/modules/assistant";
import { notify } from "@/modules/notifications";

async function gate(p: Permission) { const user = await requireUser(p); return { user, actor: user.email || user.id, db: await getDb() }; }
const back = (path: string, notice: string): never => { revalidatePath("/", "layout"); redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice.slice(0, 300))}`); };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string) => str(fd, k) || undefined;
const slug = z.string().regex(/^[a-z0-9-]{1,40}$/, "Identifier: lowercase letters, digits and hyphens");
const uuid = z.string().uuid();
const fail = (e: unknown) => (e instanceof z.ZodError ? e.issues.map((i) => i.message).join("; ") : (e as Error).message).slice(0, 200);

/* ───────────── Lead Assistant ───────────── */

export async function askAssistant(fd: FormData) {
  const { db, user } = await gate("view");
  const question = str(fd, "question").slice(0, 500);
  if (question.length < 2) return back("/assistant", "Type a question first.");
  const rl = rateLimit(`assistant:${user.id}`, 20, 60_000);
  if (!rl.ok) return back("/assistant", `Too many questions at once. Try again in ${rl.retryAfterSec} seconds.`);
  try { await ask(db, user, question); } catch (e) { return back("/assistant", `The assistant could not answer: ${fail(e)}`); }
  revalidatePath("/assistant");
  redirect("/assistant#latest");
}

export async function assistantPropose(fd: FormData) {
  const { db, user } = await gate("review");
  const ref = Number(str(fd, "ref"));
  if (!Number.isInteger(ref) || ref < 1) return back("/assistant", "That enquiry reference is not valid.");
  let message: string;
  try { message = await proposeFollowUp(db, user, ref); } catch (e) { return back("/assistant", e instanceof OutOfScopeError ? "That enquiry is outside your department." : `Not proposed: ${fail(e)}`); }
  back("/assistant", message);
}

/* ───────────── Validation rules ───────────── */

export async function saveValidationRule(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db);
  try {
    const r = z.object({
      id: slug, name: z.string().min(1).max(80), enabled: z.boolean(),
      field: z.enum(["contactName", "email", "phone", "company", "description", "productService", "website", "formName"]),
      check: z.enum(["required", "matches", "not_matches", "min_length", "max_length", "domain_blocked"]),
      value: z.string().max(300), severity: z.enum(["info", "warning", "error"]), message: z.string().min(1, "Say what is wrong in plain words").max(200), action: z.string().max(200),
      department: z.string().max(80).optional(), originalSource: z.string().max(40).optional(),
    }).parse({ id: str(fd, "id"), name: str(fd, "name"), enabled: fd.get("enabled") === "on", field: str(fd, "field"), check: str(fd, "check"), value: str(fd, "value"), severity: str(fd, "severity") || "warning",
      message: str(fd, "message"), action: str(fd, "action"), department: opt(fd, "department"), originalSource: opt(fd, "originalSource") });
    const problem = ruleProblem(r);
    if (problem) throw new Error(problem);
    const exists = st.validation.rules.some((x) => x.id === r.id);
    if (!exists && st.validation.rules.length >= 100) throw new Error("There is a limit of 100 validation rules.");
    await saveSettings(db, { ...st, validation: { rules: exists ? st.validation.rules.map((x) => (x.id === r.id ? r : x)) : [...st.validation.rules, r] } }, actor);
    await audit(db, actor, "validation.rule_saved", { type: "validation_rule", id: r.id }, r);
  } catch (e) { return back("/validation?view=rules", `Not saved: ${fail(e)}`); }
  await enqueue(db, "reconcile_open", {});
  await drain(db, 3);
  back("/validation?view=rules", "Rule saved and open enquiries re-checked. A failing rule adds a finding and a flag; it does not change an enquiry’s status.");
}

export async function deleteValidationRule(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = slug.parse(str(fd, "id")), st = await getSettings(db);
  await saveSettings(db, { ...st, validation: { rules: st.validation.rules.filter((x) => x.id !== id) } }, actor);
  await audit(db, actor, "validation.rule_deleted", { type: "validation_rule", id }, {});
  await enqueue(db, "reconcile_open", {});
  await drain(db, 3);
  back("/validation?view=rules", "Rule removed and open enquiries re-checked.");
}

/* ───────────── Task templates ───────────── */

export async function saveTaskTemplate(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db);
  try {
    const t = z.object({
      id: slug, name: z.string().min(1).max(80), enabled: z.boolean(), department: z.string().max(80).optional(), category: z.string().max(40).optional(),
      subject: z.string().min(1).max(200), description: z.string().max(2000), dueWorkingMinutes: z.coerce.number().int().min(1).max(100000), priority: z.coerce.number().int().min(0).max(2),
    }).parse({ id: str(fd, "id"), name: str(fd, "name"), enabled: fd.get("enabled") === "on", department: opt(fd, "department"), category: opt(fd, "category"), subject: str(fd, "subject"),
      description: str(fd, "description") || "{{description}}", dueWorkingMinutes: str(fd, "dueWorkingMinutes") || "240", priority: str(fd, "priority") || "1" });
    const exists = st.tasks.templates.some((x) => x.id === t.id);
    if (!exists && st.tasks.templates.length >= 50) throw new Error("There is a limit of 50 task templates.");
    await saveSettings(db, { ...st, tasks: { ...st.tasks, templates: exists ? st.tasks.templates.map((x) => (x.id === t.id ? t : x)) : [...st.tasks.templates, t] } }, actor);
    await audit(db, actor, "tasks.template_saved", { type: "task_template", id: t.id }, { name: t.name, department: t.department ?? null, category: t.category ?? null, dueWorkingMinutes: t.dueWorkingMinutes });
  } catch (e) { return back("/tasks", `Not saved: ${fail(e)}`); }
  back("/tasks", "Template saved. It shapes future task proposals; a person still approves each one before anything is created in Dynamics.");
}

export async function deleteTaskTemplate(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = slug.parse(str(fd, "id")), st = await getSettings(db);
  await saveSettings(db, { ...st, tasks: { ...st.tasks, templates: st.tasks.templates.filter((x) => x.id !== id) } }, actor);
  await audit(db, actor, "tasks.template_deleted", { type: "task_template", id }, {});
  back("/tasks", "Template removed.");
}

/* ───────────── Saved views ───────────── */

const VIEW_KEYS = ["q", "days", "source", "department", "status", "from", "to"];

export async function saveView(fd: FormData) {
  const { db, user } = await gate("view");
  const name = str(fd, "name").slice(0, 60), src = new URLSearchParams(str(fd, "query").slice(0, 600)), q = new URLSearchParams();
  for (const k of VIEW_KEYS) { const v = src.get(k); if (v) q.set(k, v.slice(0, 120)); }
  if (!name) return back(`/search?${q}`, "Give the view a name.");
  const mine = await db.select({ id: schema.savedViews.id }).from(schema.savedViews).where(eq(schema.savedViews.userId, user.id));
  if (mine.length >= 30) return back(`/search?${q}`, "You have 30 saved views already. Remove one first.");
  await db.insert(schema.savedViews).values({ userId: user.id, name, query: q.toString() });
  back(`/search?${q}`, `Saved as “${name}”. Only you can see it.`);
}

export async function deleteView(fd: FormData) {
  const { db, user } = await gate("view");
  const id = uuid.parse(str(fd, "id"));
  await db.delete(schema.savedViews).where(and(eq(schema.savedViews.id, id), eq(schema.savedViews.userId, user.id)));
  back("/search", "Saved view removed.");
}

/* ───────────── Enrichment ───────────── */

export async function enrichAction(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const id = uuid.parse(str(fd, "id"));
  try { await assertEnquiryInScope(db, user, id); } catch { return back("/enquiries", "That enquiry is outside your department."); }
  const rl = rateLimit(`enrich:${user.id}`, 30, 60_000);
  if (!rl.ok) return back(`/enquiries/${id}`, `Too many checks at once. Try again in ${rl.retryAfterSec} seconds.`);
  const st = await getSettings(db);
  if (!st.enrichment.enabled) return back(`/enquiries/${id}`, "Enrichment is switched off in Administration.");
  try { await enrichEnquiry(db, id, actor); } catch (e) { return back(`/enquiries/${id}`, `Could not check: ${fail(e)}`); }
  back(`/enquiries/${id}`, "Checked. The result is shown under “Enrichment”. It is a hint, not verification, and nothing on the enquiry or in Dynamics was changed.");
}

/* ───────────── Sessions ───────────── */

export async function revokeSessionAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const sid = uuid.parse(str(fd, "sid"));
  await revokeSession(db, sid, actor);
  await audit(db, actor, "session.revoked", { type: "session", id: sid }, {});
  back("/admin", "Session ended. That browser is signed out at its next request.");
}

/* ───────────── Erasure ───────────── */

export async function eraseEnquiryAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = uuid.parse(str(fd, "id")), reason = str(fd, "reason").slice(0, 200), confirm = str(fd, "confirm");
  const [e] = await db.select({ ref: schema.enquiries.ref }).from(schema.enquiries).where(eq(schema.enquiries.id, id));
  if (!e) return back("/enquiries", "That enquiry no longer exists.");
  if (confirm !== `ERASE ENQ-${e.ref}`) return back(`/enquiries/${id}`, `Nothing was erased. Type ERASE ENQ-${e.ref} exactly to confirm.`);
  if (reason.length < 5) return back(`/enquiries/${id}`, "Nothing was erased. Give the reason (for example the reference of the erasure request).");
  const out = await eraseEnquiry(db, id, actor, reason);
  back("/enquiries", out ? `ENQ-${out.ref} was erased from LeadFlow (${out.events} source event${out.events === 1 ? "" : "s"} reduced to identifiers). Dynamics 365, the mailbox and the original source were not touched and must be dealt with there.` : "That enquiry no longer exists.");
}

/* ───────────── Alert delivery ───────────── */

export async function saveAlertDelivery(fd: FormData) {
  const { db, actor } = await gate("admin");
  const st = await getSettings(db);
  try {
    const recipients = str(fd, "escalationRecipients").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    const teams = { enabled: fd.get("teamsEnabled") === "on", integrationKey: str(fd, "teamsIntegrationKey").slice(0, 60), minSeverity: z.enum(["warning", "critical"]).parse(str(fd, "teamsMinSeverity") || "critical") };
    if (teams.enabled && !teams.integrationKey) throw new Error("Choose the Teams workflow connection before switching Teams delivery on.");
    await saveSettings(db, { ...st, notifications: { ...st.notifications, escalationRecipients: z.array(z.string().email("Escalation recipients must be email addresses")).max(20).parse(recipients), teams } }, actor);
    await audit(db, actor, "notifications.delivery_saved", null, { teams: { enabled: teams.enabled, integrationKey: teams.integrationKey, minSeverity: teams.minSeverity }, escalationRecipients: recipients.length });
  } catch (e) { return back("/notifications", `Not saved: ${fail(e)}`); }
  back("/notifications", "Delivery settings saved.");
}

export async function sendTestAlert() {
  const { db, actor } = await gate("admin");
  const out = await notify(db, { kind: "test", severity: "critical", title: "Test alert from LeadFlow", body: "Sent by an administrator to check alert delivery. No action is needed.", link: "/notifications", dedupeKey: `test:${Date.now()}` });
  await audit(db, actor, "notifications.test_sent", null, { outcome: out });
  back("/notifications", "Test alert raised. Its delivery line below shows what each channel reported; “delivered” means the channel accepted it, not that anyone has read it.");
}
