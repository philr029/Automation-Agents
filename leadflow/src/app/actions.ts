"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { decideAction, executeAction } from "@/automation/engine";
import { csvToEvents, rowsToEvents } from "@/connectors/simple";
import { parseXlsx } from "@/connectors/xlsx";
import { liveConnector } from "@/connectors/registry";
import { CATEGORIES, ACTION_TYPES, ENQUIRY_STATUSES, ROLES, ROLE_LABELS, SOURCE_KINDS, type Role, type SessionUser } from "@/domain/types";
import { ingestEvents } from "@/engine/ingest";
import { reconcile } from "@/engine/reconcile";
import { syncSource } from "@/engine/sync";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { env } from "@/lib/env";
import { assertActionInScope, assertEnquiryInScope } from "@/lib/scope";
import { requireUser, setSession, type Permission } from "@/lib/session";
import { audit, getSettings, saveSettings } from "@/lib/store";
import { drain, enqueue, reconcileAndPropose } from "@/jobs/runner";
import { runDailyReport } from "@/reports/daily";

/** Every action: authenticate + authorise on the server, validate input, do the work, audit it. */
async function gate(p: Permission) { const user = await requireUser(p); return { user, actor: user.email || user.id, db: await getDb() }; }
const back = (path: string, notice: string): never => { revalidatePath("/", "layout"); redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice.slice(0, 300))}`); };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
/** Records named by the browser must belong to a department the person may see. */
async function guardEnquiry(db: Awaited<ReturnType<typeof getDb>>, user: SessionUser, enquiryId: string | null | undefined, path = "/") {
  try { await assertEnquiryInScope(db, user, enquiryId); } catch (e) { back(path, (e as Error).message); }
}
async function guardAction(db: Awaited<ReturnType<typeof getDb>>, user: SessionUser, actionId: string, path = "/review") {
  try { await assertActionInScope(db, user, actionId); } catch (e) { back(path, (e as Error).message); }
}
const returnTo = (fd: FormData, fallback: string) => { const r = str(fd, "returnTo"); return /^\/[a-z0-9/_-]*$/i.test(r) ? r : fallback; };

export async function devSignIn(fd: FormData) {
  if (env.authMode !== "dev") throw new Error("Development sign-in is disabled");
  const role = z.enum(ROLES).parse(str(fd, "role")) as Role;
  const department = str(fd, "department").slice(0, 80);
  await setSession({ id: `dev-${role}`, name: `Dev ${ROLE_LABELS[role].toLowerCase()}`, email: `${role}@dev.local`, roles: [role], departments: department ? [department] : [] });
  await audit(await getDb(), `${role}@dev.local`, "auth.signed_in", null, { mode: "dev", roles: [role], departments: department ? [department] : [] });
  redirect("/");
}

export async function syncNow(fd: FormData) {
  const { db, actor } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "sourceId"));
  const r = await syncSource(db, id, { trigger: `manual:${actor}` });
  if (r.ok) await reconcileAndPropose(db, { actor });
  await audit(db, actor, "source.sync_requested", { type: "source", id }, { ok: r.ok, retrieved: r.retrieved, error: r.error });
  back(returnTo(fd, "/monitoring"), r.ok ? `Synchronised: ${r.retrieved} retrieved, ${r.created} new, ${r.duplicates} already held.` : `Synchronisation failed: ${r.error}`);
}

export async function reconcileNow(fd: FormData) {
  const { db, actor } = await gate("review");
  const s = await reconcileAndPropose(db, { actor });
  await audit(db, actor, "reconcile.manual", null, s);
  back(returnTo(fd, "/reconciliation"), s.crmAvailable ? `Reconciled ${s.examined} open enquiries; ${s.changed} changed status; ${s.proposed} new recommendation(s).` : `Dynamics is unavailable: ${s.examined} enquiries could not be verified and are marked “Source unavailable”.`);
}

export async function reconcileHistorical(fd: FormData) {
  const { db, actor } = await gate("review");
  const d = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse({ from: str(fd, "from"), to: str(fd, "to") });
  const from = new Date(`${d.from}T00:00:00Z`), to = new Date(new Date(`${d.to}T00:00:00Z`).getTime() + 86400_000);
  if (!(from < to) || to.getTime() - from.getTime() > 400 * 86400_000) back("/reconciliation", "Choose a range of up to 400 days with the start before the end.");
  await enqueue(db, "reconcile_range", { from: from.toISOString(), to: to.toISOString(), actor }, { maxAttempts: 2 });
  await audit(db, actor, "reconcile.historical_requested", null, d);
  await drain(db, 3);
  back("/reconciliation", `Historical reconciliation for ${d.from} to ${d.to} has been queued; progress appears under Monitoring → Jobs.`);
}

export async function decide(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "actionId")), decision = z.enum(["approved", "rejected"]).parse(str(fd, "decision"));
  await guardAction(db, user, id);
  const res = await decideAction(db, id, decision, actor, str(fd, "note"));
  if (!res) back(returnTo(fd, "/review"), "That item has already been decided.");
  if (res?.stale) back(returnTo(fd, "/review"), `Not approved. ${res.stale}`);
  const { settleWaitingRuns } = await import("@/modules/workflows/engine");
  if (decision === "rejected") { await settleWaitingRuns(db); back(returnTo(fd, "/review"), "Rejected. Nothing was changed."); }
  const out = await executeAction(db, id, actor);
  await settleWaitingRuns(db); // a workflow run waiting on this decision is put back on the queue
  if (out.retryable) await enqueue(db, "execute_action", { actionId: id, actor }, { runAt: new Date(Date.now() + 60_000) });
  back(returnTo(fd, "/review"), out.retryable ? `Approved. First attempt failed (${out.message}); it will be retried automatically.` : out.message);
}

export async function retryAction(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "actionId"));
  await guardAction(db, user, id);
  const [a] = await db.select().from(schema.actions).where(eq(schema.actions.id, id));
  // "executing" means the outcome of a previous attempt is unknown; a person must confirm in Dynamics before re-sending.
  if (a?.status === "failed" || (a?.status === "executing" && str(fd, "confirm") === "verified")) {
    await db.update(schema.actions).set({ status: "approved" }).where(eq(schema.actions.id, id));
    await audit(db, actor, "action.retry_requested", { type: "action", id }, { previous: a.status });
  }
  const out = await executeAction(db, id, actor);
  back(returnTo(fd, "/review"), out.message);
}

export async function resolveEnquiry(fd: FormData) {
  const { db, actor, user } = await gate("review");
  await guardEnquiry(db, user, str(fd, "id"));
  const d = z.object({ id: z.string().uuid(), resolution: z.enum(["resolved_in_dynamics", "not_actionable", "duplicate", "accepted_as_is"]), note: z.string().max(1000) }).parse({ id: str(fd, "id"), resolution: str(fd, "resolution"), note: str(fd, "note") });
  await db.update(schema.enquiries).set({ resolvedAt: new Date(), resolvedBy: actor, resolution: d.resolution }).where(eq(schema.enquiries.id, d.id));
  await db.update(schema.actions).set({ status: "superseded" }).where(eq(schema.actions.enquiryId, d.id)).returning().then(() => undefined);
  await audit(db, actor, "enquiry.resolved", { type: "enquiry", id: d.id }, { resolution: d.resolution, note: d.note });
  back(`/enquiries/${d.id}`, "Marked as resolved. It will no longer appear in exception queues.");
}

export async function reopenEnquiry(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "id"));
  await guardEnquiry(db, user, id);
  await db.update(schema.enquiries).set({ resolvedAt: null, resolvedBy: null, resolution: null }).where(eq(schema.enquiries.id, id));
  await audit(db, actor, "enquiry.reopened", { type: "enquiry", id }, {});
  await reconcile(db, { ids: [id], actor });
  back(`/enquiries/${id}`, "Reopened and reconciled again.");
}

export async function reclassify(fd: FormData) {
  const { db, actor, user } = await gate("review");
  await guardEnquiry(db, user, str(fd, "id"));
  const id = z.string().uuid().parse(str(fd, "id")), category = z.enum(Object.keys(CATEGORIES) as [string, ...string[]]).parse(str(fd, "category"));
  const [prev] = await db.select({ c: schema.enquiries.category }).from(schema.enquiries).where(eq(schema.enquiries.id, id));
  await db.update(schema.enquiries).set({ category, categoryConfidence: 1 }).where(eq(schema.enquiries.id, id));
  await audit(db, actor, "enquiry.reclassified", { type: "enquiry", id }, { from: prev?.c, to: category });
  await reconcileAndPropose(db, { ids: [id], actor });
  back(`/enquiries/${id}`, `Classified as “${CATEGORIES[category as keyof typeof CATEGORIES]}” and reconciled again.`);
}

const sourceSchema = z.object({
  id: z.string().uuid().optional(), key: z.string().regex(/^[a-z0-9-]{2,64}$/, "Key: lowercase letters, digits and hyphens"), name: z.string().min(2).max(120),
  kind: z.enum(Object.keys(SOURCE_KINDS) as [string, ...string[]]), mode: z.enum(["live", "mock"]), pollMinutes: z.coerce.number().int().min(1).max(1440), department: z.string().max(80),
});
export async function saveSource(fd: FormData) {
  const { db, actor } = await gate("admin");
  const parsed = sourceSchema.safeParse({ id: str(fd, "id") || undefined, key: str(fd, "key"), name: str(fd, "name"), kind: str(fd, "kind"), mode: str(fd, "mode"), pollMinutes: str(fd, "pollMinutes") || 15, department: str(fd, "department") });
  if (!parsed.success) return back("/sources", parsed.error.issues[0].message);
  const d = parsed.data;
  if (d.mode === "mock" && env.isProd) back("/sources", "Mock sources cannot be created in production.");
  const spec = d.kind === "dataverse" ? { config: [{ key: "environmentUrl" }], secrets: [] as { key: string }[] } : liveConnector(d.kind)?.describe();
  const [existing] = d.id ? await db.select().from(schema.sources).where(eq(schema.sources.id, d.id)) : [];
  const config: Record<string, unknown> = { ...(existing?.config ?? {}) };
  for (const c of spec?.config ?? []) { const v = str(fd, `config.${c.key}`); if (v) config[c.key] = v.slice(0, 500); else delete config[c.key]; }
  if (d.mode === "mock") { config.mockBase ??= new Date().toISOString(); const f = str(fd, "mockFailure"); if (["auth_expired", "outage", "throttled"].includes(f)) config.mockFailure = f; else delete config.mockFailure; }
  // Secrets: write-only. Blank keeps the stored value; values are encrypted before they reach the database.
  const secrets = decryptJson(existing?.secretsEnc);
  const changed: string[] = [];
  for (const s of spec?.secrets ?? []) { const v = String(fd.get(`secret.${s.key}`) ?? ""); if (v) { secrets[s.key] = v; changed.push(s.key); } }
  const values = { key: d.key, name: d.name, kind: d.kind, mode: d.mode, pollMinutes: d.pollMinutes, department: d.department || null, config, secretsEnc: Object.keys(secrets).length ? encryptJson(secrets) : null };
  try {
    if (existing) await db.update(schema.sources).set({ ...values, kind: existing.kind }).where(eq(schema.sources.id, existing.id));
    else await db.insert(schema.sources).values(values);
  } catch { return back("/sources", "Could not save: the key is already in use."); }
  await audit(db, actor, existing ? "source.updated" : "source.created", { type: "source", id: existing?.id ?? d.key }, { key: d.key, kind: d.kind, mode: d.mode, pollMinutes: d.pollMinutes, configKeys: Object.keys(config), secretsChanged: changed });
  back("/sources", `Saved “${d.name}”.`);
}

export async function toggleSource(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = z.string().uuid().parse(str(fd, "sourceId")), enabled = str(fd, "enabled") === "true";
  await db.update(schema.sources).set({ enabled, status: enabled ? "unknown" : "disabled" }).where(eq(schema.sources.id, id));
  await audit(db, actor, enabled ? "source.enabled" : "source.disabled", { type: "source", id }, {});
  back("/sources", enabled ? "Source enabled." : "Source disabled.");
}

export async function importCsv(fd: FormData) {
  const { db, actor } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "sourceId")), file = fd.get("file");
  if (!(file instanceof File) || !file.size) return back("/sources", "Choose a CSV or Excel (.xlsx) file.");
  if (file.size > 3 * 1024 * 1024) return back("/sources", "The file is larger than 3 MB.");
  const [source] = await db.select().from(schema.sources).where(eq(schema.sources.id, id));
  if (!source || source.kind !== "csv") return back("/sources", "That source does not accept CSV imports.");
  let events;
  // The content decides, not the file name: every .xlsx is a ZIP archive and starts with "PK".
  const bytes = Buffer.from(await file.arrayBuffer()), excel = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!excel && /\.xlsx?$/i.test(file.name)) return back("/sources", "That file is not an .xlsx workbook. Older .xls files must be saved as .xlsx or CSV first.");
  try { events = excel ? rowsToEvents(parseXlsx(bytes), { source, now: new Date() }) : csvToEvents(bytes.toString("utf8"), { source, now: new Date() }); } catch (e) { return back("/sources", `Could not read the file: ${(e as Error).message}`); }
  const res = await ingestEvents(db, source, events, await getSettings(db));
  await db.update(schema.sources).set({ lastSuccessAt: new Date(), lastAttemptAt: new Date(), status: "healthy", recordsRetrieved: source.recordsRetrieved + res.retrieved, recordsProcessed: source.recordsProcessed + res.created }).where(eq(schema.sources.id, id));
  await audit(db, actor, "csv.imported", { type: "source", id }, { format: excel ? "xlsx" : "csv", fileName: file.name.slice(0, 120), rows: res.retrieved, created: res.created, duplicates: res.duplicates });
  await reconcileAndPropose(db, { ids: res.enquiryIds, actor });
  back("/sources", `Imported ${res.retrieved} rows: ${res.created} new events, ${res.duplicates} already held, ${res.newEnquiries} new enquiries.`);
}

const ruleSchema = z.object({
  id: z.string().uuid().optional(), name: z.string().min(3).max(120), description: z.string().max(500),
  trigger: z.enum(["any", "sla_at_risk", "sla_breached", ...Object.keys(ENQUIRY_STATUSES)] as [string, ...string[]]), action: z.enum(Object.keys(ACTION_TYPES).filter((a) => a !== "merge_enquiries") as [string, ...string[]]),
  department: z.string().max(80), minAgeMinutes: z.coerce.number().int().min(0).max(100000), params: z.string().max(4000), sortOrder: z.coerce.number().int().min(0).max(10000),
});
export async function saveRule(fd: FormData) {
  const { db, actor } = await gate("automation");
  const p = ruleSchema.safeParse({ id: str(fd, "id") || undefined, name: str(fd, "name"), description: str(fd, "description"), trigger: str(fd, "trigger"), action: str(fd, "action"), department: str(fd, "department"), minAgeMinutes: str(fd, "minAgeMinutes") || 0, params: str(fd, "params") || "{}", sortOrder: str(fd, "sortOrder") || 100 });
  if (!p.success) return back("/automation", p.error.issues[0].message);
  let params: Record<string, unknown>;
  try { params = z.record(z.string(), z.unknown()).parse(JSON.parse(p.data.params)); } catch { return back("/automation", "Parameters must be a JSON object."); }
  const d = p.data;
  // New and edited rules always start as approval-required dry runs; loosening is a separate, audited step.
  const values = { name: d.name, description: d.description || null, trigger: d.trigger, action: d.action, params, sortOrder: d.sortOrder, conditions: { ...(d.department ? { department: d.department } : {}), ...(d.minAgeMinutes ? { minAgeMinutes: d.minAgeMinutes } : {}) } };
  if (d.id) await db.update(schema.automationRules).set(values).where(eq(schema.automationRules.id, d.id));
  else await db.insert(schema.automationRules).values({ ...values, dryRun: true, requiresApproval: true, enabled: false });
  await audit(db, actor, d.id ? "rule.updated" : "rule.created", { type: "rule", id: d.id ?? d.name }, values);
  back("/automation", d.id ? "Rule saved." : "Rule created — disabled, dry-run and approval-required until you change it.");
}

export async function setRuleFlag(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = z.string().uuid().parse(str(fd, "id")), flag = z.enum(["enabled", "dryRun", "requiresApproval"]).parse(str(fd, "flag")), value = str(fd, "value") === "true";
  const [rule] = await db.select().from(schema.automationRules).where(eq(schema.automationRules.id, id));
  if (!rule) return back("/automation", "Unknown rule.");
  // Unattended Dynamics writes are not available from this screen: CRM writes always need a person's approval.
  if (flag === "requiresApproval" && !value && ["create_lead", "create_task"].includes(rule.action)) return back("/automation", "Rules that create Dynamics records always require approval.");
  await db.update(schema.automationRules).set({ [flag]: value }).where(eq(schema.automationRules.id, id));
  await audit(db, actor, "rule.flag_changed", { type: "rule", id }, { name: rule.name, flag, value });
  back("/automation", `“${rule.name}”: ${flag} is now ${value ? "on" : "off"}.`);
}

export async function deleteRule(fd: FormData) {
  const { db, actor } = await gate("automation");
  const id = z.string().uuid().parse(str(fd, "id"));
  const [r] = await db.delete(schema.automationRules).where(eq(schema.automationRules.id, id)).returning();
  if (r) await audit(db, actor, "rule.deleted", { type: "rule", id }, { name: r.name });
  back("/automation", "Rule deleted.");
}

export async function setAutomationSwitch(fd: FormData) {
  const which = z.enum(["killSwitch", "writesEnabled"]).parse(str(fd, "which")), value = str(fd, "value") === "true";
  // Stopping automation is always safe, so automation administrators may do it; restarting it or enabling Dynamics writes needs a system administrator.
  const { db, actor } = await gate(which === "killSwitch" && value ? "automation" : "admin");
  const st = await getSettings(db);
  await saveSettings(db, { ...st, automation: { ...st.automation, [which]: value } }, actor);
  await audit(db, actor, which === "killSwitch" ? (value ? "automation.emergency_stop_engaged" : "automation.emergency_stop_released") : value ? "automation.writes_enabled" : "automation.writes_disabled", null, {});
  back(returnTo(fd, "/automation"), which === "killSwitch" ? (value ? "Emergency stop engaged: no rule will propose or execute anything." : "Emergency stop released.") : value ? "Dynamics writes switched on (approved actions only; the environment gate still applies)." : "Dynamics writes switched off.");
}

export async function saveSettingsJson(fd: FormData) {
  const { db, actor } = await gate("admin");
  const current = await getSettings(db);
  let next: unknown;
  try { next = JSON.parse(str(fd, "json")); } catch { return back("/admin", "Settings were not saved: that is not valid JSON."); }
  try {
    // Write gates are changed only through their own audited switches, never through bulk edits.
    const saved = await saveSettings(db, { ...(next as object), automation: current.automation }, actor);
    for (const t of saved.emailTemplates) for (const p of [...Object.values(t.fields), t.match.from, t.match.subject, t.match.body]) if (p) new RegExp(p.replace(/^subject:/, ""));
    await audit(db, actor, "settings.updated", null, { sections: Object.keys(next as object) });
  } catch (e) { await saveSettings(db, current, actor); return back("/admin", `Settings were not saved: ${(e as Error).message.slice(0, 200)}`); }
  back("/admin", "Settings saved.");
}

export async function generateReport(fd: FormData) {
  const { db, actor } = await gate("review");
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(str(fd, "date"));
  try { const r = await runDailyReport(db, date, { actor, send: str(fd, "send") === "true" }); back(`/reports/${r.id}`, `Report generated. ${r.deliveryDetail ?? ""}`); }
  catch (e) { if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e; back("/reports", (e as Error).message); }
}

/** Reviewer-requested AI suggestion. Advisory only: it is shown and audited, and changes nothing by itself. */
export async function aiSuggest(fd: FormData) {
  const { db, actor, user } = await gate("review");
  const id = z.string().uuid().parse(str(fd, "id"));
  await guardEnquiry(db, user, id);
  const st = await getSettings(db);
  const { aiConfigured, suggest } = await import("@/ai/assist");
  if (!st.ai.enabled || !aiConfigured()) return back(`/enquiries/${id}`, "AI assistance is switched off for this deployment.");
  const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, id));
  if (!e?.description) return back(`/enquiries/${id}`, "There is no enquiry text to analyse.");
  let message: string;
  try {
    const sug = await suggest({ subject: e.formName ?? undefined, body: e.description });
    await audit(db, actor, "ai.suggestion", { type: "enquiry", id }, { category: sug.category, confidence: sug.confidence, discardedFields: sug.discarded });
    message = `AI suggestion (not applied): ${CATEGORIES[sug.category]}, ${Math.round(sug.confidence * 100)}% — ${sug.rationale}${sug.discarded.length ? ` Unverifiable values were discarded: ${sug.discarded.join(", ")}.` : ""} Use Reclassify if you agree.`;
  } catch (err) { message = `No AI suggestion: ${(err as Error).message.slice(0, 160)}`; }
  back(`/enquiries/${id}`, message);
}

/** Colour theme preference. A display setting only: no permission beyond being able to load the page. */
export async function setTheme(fd: FormData) {
  const { brand } = await import("@/lib/brand");
  const { cookies } = await import("next/headers");
  const choice = str(fd, "theme"), jar = await cookies();
  if (choice === "light" || choice === "dark") jar.set(brand.themeCookie, choice, { path: "/", maxAge: 31536000, sameSite: "lax", secure: env.isProd, httpOnly: true });
  else jar.delete(brand.themeCookie);
  revalidatePath("/", "layout");
}
