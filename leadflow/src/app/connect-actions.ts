"use server";

/**
 * Server actions for PR AI — Connect: connector switches, Dataverse schema discovery and mapping,
 * WordPress sites and the dead-letter queue. Same contract as the other action files: authorise on
 * the server (gate), validate, do the work, audit. Nothing here writes to Dynamics or to a website.
 */
import { env } from "@/lib/env";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { encryptJson } from "@/lib/crypto";
import { rateLimit } from "@/lib/ratelimit";
import { requireUser, type Permission } from "@/lib/session";
import { audit } from "@/lib/store";
import { discardJob, replayJob } from "@/modules/connect/deadLetters";
import { discoverTables, inspectTable, saveMapping } from "@/modules/connect/discovery";
import { createSite, rotateSiteSecret, setSiteEnabled } from "@/modules/connect/sites";
import { ENTITIES } from "@/modules/connect/types";
import { connectorCatalog } from "@/sdk/catalog";

async function gate(p: Permission) { const user = await requireUser(p); return { user, actor: user.email || user.id, db: await getDb() }; }
const back = (path: string, notice: string): never => { revalidatePath("/", "layout"); redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice.slice(0, 300))}`); };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const uuid = z.string().uuid();
const fail = (e: unknown) => (e instanceof z.ZodError ? e.issues.map((i) => i.message).join("; ") : (e as Error).message).slice(0, 240);
const ONCE_COOKIE = "prai_site_secret";

/* ───────────── Marketplace ───────────── */

export async function setConnectorEnabled(fd: FormData) {
  const { db, actor } = await gate("admin");
  const key = str(fd, "key"), enabled = str(fd, "enabled") === "true";
  const m = connectorCatalog().find((c) => c.key === key);
  if (!m) return back("/marketplace", "Unknown connector.");
  if (m.status === "planned") return back("/marketplace", `${m.name} is not built yet, so there is nothing to switch on.`);
  await db.insert(schema.connectorStates).values({ key, enabled, updatedBy: actor }).onConflictDoUpdate({ target: schema.connectorStates.key, set: { enabled, updatedAt: new Date(), updatedBy: actor } });
  await audit(db, actor, enabled ? "connector.enabled" : "connector.disabled", { type: "connector", id: key }, { name: m.name });
  return back("/marketplace", `${m.name} ${enabled ? "enabled" : "disabled"}. This records the decision; existing connections are switched on their own pages.`);
}

/* ───────────── Dynamics 365: discovery and mapping ───────────── */

export async function discoverSchemaAction(fd: FormData) {
  const { db, actor, user } = await gate("admin");
  const id = uuid.safeParse(str(fd, "sourceId"));
  if (!id.success) return back("/dynamics", "Choose an environment.");
  if (!rateLimit(`discover:${user.id}`, 6, 60_000).ok) return back(`/dynamics?env=${id.data}`, "Discovery was run several times in the last minute. Wait a moment.");
  let r: Awaited<ReturnType<typeof discoverTables>>;
  try { r = await discoverTables(db, id.data, actor); }
  catch (e) { return back(`/dynamics?env=${id.data}`, `Discovery failed: ${fail(e)}`); }
  return back(`/dynamics?env=${id.data}`, `Discovery found ${r.tables} tables (${r.custom} custom)${r.removed.length ? `; ${r.removed.length} no longer exist` : ""}.`);
}

export async function inspectTableAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = uuid.safeParse(str(fd, "sourceId")), table = str(fd, "table"), entity = str(fd, "entity");
  if (!id.success) return back("/dynamics", "Choose an environment.");
  const q = `/dynamics?env=${id.data}&table=${encodeURIComponent(table)}${entity ? `&entity=${encodeURIComponent(entity)}` : ""}`;
  let d: Awaited<ReturnType<typeof inspectTable>>;
  try { d = await inspectTable(db, id.data, table, actor); }
  catch (e) { return back(q, `Could not read the table: ${fail(e)}`); }
  return back(q, `Read ${d.columns.length} columns, ${d.choices.length} choice columns and ${d.relations.length} relationships.`);
}

export async function saveMappingAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = uuid.safeParse(str(fd, "sourceId")), entity = str(fd, "entity"), table = str(fd, "table");
  if (!id.success || !ENTITIES[entity]) return back("/dynamics", "Choose an environment and an entity.");
  const columns = Object.fromEntries(ENTITIES[entity].fields.map((f) => [f.key, str(fd, `col.${f.key}`)]));
  const q = `/dynamics?env=${id.data}&table=${encodeURIComponent(table)}&entity=${entity}`;
  try { await saveMapping(db, { sourceId: id.data, entity, tableName: table, columns, mode: str(fd, "mode") }, actor); }
  catch (e) { return back(q, `Not saved: ${fail(e)}`); }
  return back(`/dynamics?env=${id.data}`, `${ENTITIES[entity].label} is mapped to ${table}.`);
}

export async function deleteMappingAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return back("/dynamics", "Unknown mapping.");
  const [row] = await db.delete(schema.entityMappings).where(eq(schema.entityMappings.id, id.data)).returning();
  if (row) await audit(db, actor, "mapping.deleted", { type: "source", id: row.sourceId }, { entity: row.entity, table: row.tableName });
  return back(`/dynamics${row ? `?env=${row.sourceId}` : ""}`, row ? "Mapping removed." : "Unknown mapping.");
}

/* ───────────── WordPress sites ───────────── */

/** The secret is shown once: it travels to the next page in a short-lived, encrypted, http-only cookie, never in the address. */
async function showOnce(v: { keyId: string; secret: string; name: string }) {
  (await cookies()).set(ONCE_COOKIE, encryptJson(v), { httpOnly: true, sameSite: "strict", secure: env.baseUrl.startsWith("https://"), path: "/wordpress", maxAge: 300 });
}

export async function createSiteAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  try { const r = await createSite(db, { name: str(fd, "name"), url: str(fd, "url"), environment: str(fd, "environment") || "sandbox" }, actor); await showOnce({ keyId: r.keyId, secret: r.secret, name: r.site.name }); }
  catch (e) { return back("/wordpress", `Not added: ${fail(e)}`); }
  return back("/wordpress", "Site added. Copy the key and secret below into the plugin now: the secret is not shown again.");
}

export async function rotateSiteSecretAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  if (str(fd, "confirm") !== "ROTATE") return back("/wordpress", "Type ROTATE to confirm. The site stops connecting until the new secret is entered in the plugin.");
  try { const r = await rotateSiteSecret(db, uuid.parse(str(fd, "id")), actor); await showOnce({ keyId: r.keyId, secret: r.secret, name: r.site.name }); }
  catch (e) { return back("/wordpress", `Not rotated: ${fail(e)}`); }
  return back("/wordpress", "New secret issued. Enter it in the plugin now: it is not shown again.");
}

export async function toggleSiteAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  try { await setSiteEnabled(db, uuid.parse(str(fd, "id")), str(fd, "enabled") === "true", actor); } catch (e) { return back("/wordpress", fail(e)); }
  return back("/wordpress", str(fd, "enabled") === "true" ? "Site enabled." : "Site disabled. Its requests are refused until it is enabled again.");
}

export async function dismissSecretAction() {
  await gate("admin");
  (await cookies()).delete({ name: ONCE_COOKIE, path: "/wordpress" });
  redirect("/wordpress");
}

/* ───────────── Error management (dead-letter queue) ───────────── */

export async function replayJobAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  let j: Awaited<ReturnType<typeof replayJob>>;
  try { j = await replayJob(db, uuid.parse(str(fd, "id")), actor); }
  catch (e) { return back("/errors", fail(e)); }
  return back("/errors", `“${j.type.replaceAll("_", " ")}” is queued to run again.`);
}

export async function discardJobAction(fd: FormData) {
  const { db, actor } = await gate("automation");
  const reason = str(fd, "reason");
  if (reason.length < 5) return back("/errors", "Give a short reason for setting the job aside.");
  try { await discardJob(db, uuid.parse(str(fd, "id")), actor, reason); }
  catch (e) { return back("/errors", fail(e)); }
  return back("/errors", "Job set aside. It stays in the history for 30 days.");
}
