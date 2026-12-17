"use server";

/**
 * Server actions for SLA policy, the business calendar, allocation rules, notifications and bulk approvals.
 * Same contract as src/app/actions.ts: authorise on the server (gate), validate, do the work, audit.
 */
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { basisOf, decideAction, executeAction } from "@/automation/engine";
import { getDb, schema } from "@/db/client";
import { parseHolidays } from "@/engine/calendar";
import { runSla } from "@/engine/slaRun";
import { enqueue } from "@/jobs/runner";
import { assertActionInScope, scopeFor } from "@/lib/scope";
import { requireUser, type Permission } from "@/lib/session";
import { audit, getSettings, saveSettings } from "@/lib/store";
import { acknowledge } from "@/modules/notifications";
import { settleWaitingRuns } from "@/modules/workflows/engine";

async function gate(p: Permission) { const user = await requireUser(p); return { user, actor: user.email || user.id, db: await getDb() }; }
const back = (path: string, notice: string): never => { revalidatePath("/", "layout"); redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice.slice(0, 300))}`); };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string) => str(fd, k) || undefined;
const slug = z.string().regex(/^[a-z0-9-]{1,40}$/, "Identifier: lowercase letters, digits and hyphens");
const fail = (e: unknown) => (e instanceof z.ZodError ? e.issues.map((i) => i.message).join("; ") : (e as Error).message).slice(0, 200);

/* ───────────── Notifications ───────────── */

export async function acknowledgeNotification(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const ids = fd.getAll("id").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
  const scope = await scopeFor(db, user);
  const allowed = new Set((ids.length ? await db.select({ id: schema.notifications.id, d: schema.notifications.department }).from(schema.notifications).where(inArray(schema.notifications.id, ids)) : []).filter((x) => scope === null || !x.d || scope.includes(x.d)).map((x) => x.id));
  let n = 0;
  for (const id of ids) if (allowed.has(id) && (await acknowledge(db, id, actor))) n++;
  back("/notifications", n ? `${n} alert${n > 1 ? "s" : ""} acknowledged. The same condition stays quiet during the cooldown.` : "Nothing to acknowledge.");
}

/* ───────────── SLA policy and business calendar ───────────── */

export async function saveWorkingHours(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db);
  try {
    const workDays = fd.getAll("workDays").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (!workDays.length) throw new Error("Choose at least one working day.");
    const start = str(fd, "start"), end = str(fd, "end");
    if (!(start < end)) throw new Error("The working day must end after it starts.");
    await saveSettings(db, { ...st, sla: { ...st.sla, enabled: fd.get("enabled") === "on", calendar: { ...st.sla.calendar, workDays, start, end } } }, actor);
  } catch (e) { return back("/sla", `Not saved: ${fail(e)}`); }
  await audit(db, actor, "sla.calendar_updated", null, { workDays: fd.getAll("workDays").map(Number), start: str(fd, "start"), end: str(fd, "end"), enabled: fd.get("enabled") === "on" });
  await runSla(db);
  back("/sla", "Working hours saved and SLA clocks recalculated.");
}

export async function saveBankHolidays(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db), mode = z.enum(["replace", "add"]).parse(str(fd, "mode") || "add");
  const { dates, rejected } = parseHolidays(String(fd.get("text") ?? "").slice(0, 200_000), str(fd, "division") || "england-and-wales");
  if (!dates.length && mode === "add") return back("/sla", `No dates were recognised${rejected.length ? ` (could not read: ${rejected.slice(0, 3).join(", ")})` : ""}. Nothing was changed.`);
  const holidays = [...new Set([...(mode === "add" ? st.sla.calendar.holidays : []), ...dates])].sort();
  await saveSettings(db, { ...st, sla: { ...st.sla, calendar: { ...st.sla.calendar, holidays } } }, actor);
  await audit(db, actor, "sla.holidays_updated", null, { mode, added: dates.length, total: holidays.length, rejected: rejected.length });
  await runSla(db);
  back("/sla", `${holidays.length} non-working date${holidays.length === 1 ? "" : "s"} on the calendar.${rejected.length ? ` ${rejected.length} line(s) could not be read and were ignored.` : ""}`);
}

export async function saveSlaPolicy(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db);
  try {
    const p = z.object({
      id: slug, name: z.string().min(1).max(80), department: z.string().max(80).optional(), originalSource: z.string().max(40).optional(), category: z.string().max(40).optional(),
      leadMinutes: z.coerce.number().int().min(1).max(100000), taskMinutes: z.coerce.number().int().min(1).max(100000), graceMinutes: z.coerce.number().int().min(0).max(10000),
      atRiskPercent: z.coerce.number().int().min(1).max(99), businessHours: z.boolean(), escalateAfterMinutes: z.coerce.number().int().min(0).max(100000),
    }).parse({ escalateAfterMinutes: str(fd, "escalateAfterMinutes") || "0", id: str(fd, "id"), name: str(fd, "name"), department: opt(fd, "department"), originalSource: opt(fd, "originalSource"), category: opt(fd, "category"), leadMinutes: str(fd, "leadMinutes"), taskMinutes: str(fd, "taskMinutes"), graceMinutes: str(fd, "graceMinutes") || "0", atRiskPercent: str(fd, "atRiskPercent") || "75", businessHours: fd.get("businessHours") === "on" });
    if (p.id === "default" && (p.department || p.originalSource || p.category)) throw new Error("The default policy applies to everything and cannot have conditions.");
    await saveSettings(db, { ...st, sla: { ...st.sla, policies: [...st.sla.policies.filter((x) => x.id !== p.id), p] } }, actor);
    await audit(db, actor, "sla.policy_saved", { type: "sla_policy", id: p.id }, p);
  } catch (e) { return back("/sla", `Not saved: ${fail(e)}`); }
  await runSla(db);
  back("/sla", "Policy saved. Clocks still running were recalculated; finished ones keep the result they had.");
}

export async function deleteSlaPolicy(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = slug.parse(str(fd, "id")), st = await getSettings(db);
  if (id === "default") return back("/sla", "The default policy cannot be removed; edit its targets instead.");
  await saveSettings(db, { ...st, sla: { ...st.sla, policies: st.sla.policies.filter((x) => x.id !== id) } }, actor);
  await audit(db, actor, "sla.policy_deleted", { type: "sla_policy", id }, {});
  back("/sla", "Policy removed.");
}

/* ───────────── Allocation (recommendations only) ───────────── */

export async function saveAllocationRule(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db);
  try {
    const r = z.object({
      id: slug, name: z.string().min(1).max(80), enabled: z.boolean(), department: z.string().max(80).optional(), originalSource: z.string().max(40).optional(),
      keywords: z.array(z.string().max(60)).max(30), ownerIds: z.array(z.string().max(80)).min(1, "Choose at least one owner").max(50), strategy: z.enum(["round_robin", "least_open_leads"]), maxOpenLeads: z.coerce.number().int().min(0).max(100000),
    }).parse({ maxOpenLeads: str(fd, "maxOpenLeads") || "0", id: str(fd, "id"), name: str(fd, "name"), enabled: fd.get("enabled") === "on", department: opt(fd, "department"), originalSource: opt(fd, "originalSource"),
      keywords: str(fd, "keywords").split(",").map((k) => k.trim()).filter(Boolean), ownerIds: fd.getAll("ownerIds").map(String).filter(Boolean), strategy: str(fd, "strategy") });
    const exists = st.allocation.rules.some((x) => x.id === r.id);
    await saveSettings(db, { ...st, allocation: { ...st.allocation, rules: exists ? st.allocation.rules.map((x) => (x.id === r.id ? r : x)) : [...st.allocation.rules, r] } }, actor);
    await audit(db, actor, "allocation.rule_saved", { type: "allocation_rule", id: r.id }, r);
  } catch (e) { return back("/allocation", `Not saved: ${fail(e)}`); }
  back("/allocation", "Rule saved. It affects future recommendations only; nothing in Dynamics changes.");
}

export async function deleteAllocationRule(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = slug.parse(str(fd, "id")), st = await getSettings(db);
  await saveSettings(db, { ...st, allocation: { ...st.allocation, rules: st.allocation.rules.filter((x) => x.id !== id) } }, actor);
  await audit(db, actor, "allocation.rule_deleted", { type: "allocation_rule", id }, {});
  back("/allocation", "Rule removed.");
}

export async function saveAllocationFallback(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db), fallbackOwnerId = str(fd, "fallbackOwnerId").slice(0, 80);
  await saveSettings(db, { ...st, allocation: { ...st.allocation, fallbackOwnerId } }, actor);
  await audit(db, actor, "allocation.fallback_saved", null, { fallbackOwnerId });
  back("/allocation", fallbackOwnerId ? "Fallback owner saved." : "Fallback owner cleared.");
}

export async function setOwnerUnavailable(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db);
  try {
    const u = z.object({ ownerId: z.string().min(1).max(80), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Give the last day away as a date").optional(), note: z.string().max(120).optional() })
      .parse({ ownerId: str(fd, "ownerId"), until: opt(fd, "until"), note: opt(fd, "note") });
    await saveSettings(db, { ...st, allocation: { ...st.allocation, unavailable: [...st.allocation.unavailable.filter((x) => x.ownerId !== u.ownerId), u] } }, actor);
    await audit(db, actor, "allocation.owner_unavailable", { type: "owner", id: u.ownerId }, { until: u.until ?? null });
  } catch (e) { return back("/allocation", `Not saved: ${fail(e)}`); }
  back("/allocation", "Marked as away. They will not be suggested until the day after the date given. Nothing in Dynamics changes.");
}

export async function clearOwnerUnavailable(fd: FormData) {
  const { db, actor } = await gate("automation");
  const st = await getSettings(db), ownerId = str(fd, "ownerId").slice(0, 80);
  await saveSettings(db, { ...st, allocation: { ...st.allocation, unavailable: st.allocation.unavailable.filter((x) => x.ownerId !== ownerId) } }, actor);
  await audit(db, actor, "allocation.owner_available", { type: "owner", id: ownerId }, {});
  back("/allocation", "Marked as available again.");
}

/* ───────────── Approvals ───────────── */

/** Decide several proposals at once. Each one goes through exactly the same checks, gates and audit entries as a single decision. */
export async function decideBulk(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const st = await getSettings(db), decision = z.enum(["approved", "rejected"]).parse(str(fd, "decision"));
  const ids = [...new Set(fd.getAll("actionId").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)))];
  if (!ids.length) return back("/review", "Tick the items to decide first.");
  if (ids.length > st.approvals.bulkLimit) return back("/review", `At most ${st.approvals.bulkLimit} items can be decided together. Nothing was changed.`);
  if (fd.get("confirm") !== "on") return back("/review", "Confirm that you have reviewed each selected item. Nothing was changed.");
  try { for (const id of ids) await assertActionInScope(db, user, id); } catch (e) { return back("/review", `${(e as Error).message} Nothing was changed.`); }
  const note = str(fd, "note") || `bulk decision of ${ids.length}`;
  const tally = { done: 0, stale: 0, skipped: 0, blocked: 0, failed: 0 };
  for (const id of ids) {
    const res = await decideAction(db, id, decision, actor, note);
    if (!res) { tally.skipped++; continue; }
    if (res.stale) { tally.stale++; continue; }
    if (decision === "rejected") { tally.done++; continue; }
    const out = await executeAction(db, id, actor);
    if (out.retryable) await enqueue(db, "execute_action", { actionId: id, actor }, { runAt: new Date(Date.now() + 60_000) });
    if (out.status === "blocked") tally.blocked++; else if (out.status === "failed") tally.failed++; else tally.done++;
  }
  await settleWaitingRuns(db);
  await audit(db, actor, "action.bulk_decision", null, { decision, requested: ids.length, ...tally });
  back("/review", `${decision === "approved" ? "Approved" : "Rejected"} ${tally.done} of ${ids.length}.${tally.stale ? ` ${tally.stale} had changed since they were proposed and need another look.` : ""}${tally.blocked ? ` ${tally.blocked} approved but waiting because Dynamics writes are blocked.` : ""}${tally.failed ? ` ${tally.failed} failed.` : ""}${tally.skipped ? ` ${tally.skipped} were already decided.` : ""}`);
}

/** Put an expired proposal back in the queue, fingerprinted against the enquiry as it is now. */
export async function reopenAction(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "actionId"));
  try { await assertActionInScope(db, user, id); } catch (e) { return back("/review?tab=expired", (e as Error).message); }
  const [a] = await db.select().from(schema.actions).where(and(eq(schema.actions.id, id), inArray(schema.actions.status, ["expired"])));
  if (!a) return back("/review?tab=expired", "That item is no longer expired.");
  const [e] = a.enquiryId ? await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, a.enquiryId)) : [];
  if (e?.resolvedAt) return back("/review?tab=expired", "The enquiry has since been closed, so this proposal is no longer needed.");
  await db.update(schema.actions).set({ status: "pending", createdAt: new Date(), error: null, basis: e ? basisOf(e) : null }).where(eq(schema.actions.id, id));
  await audit(db, actor, "action.reopened", { type: "action", id }, { type: a.type, enquiryId: a.enquiryId });
  back("/review", "Back in the queue for review.");
}
