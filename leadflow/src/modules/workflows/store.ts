/** Workflow records: drafts, immutable numbered versions, and the testing / production pointers. */
import { and, desc, eq, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { encryptJson, randomToken } from "@/lib/crypto";
import { audit } from "@/lib/store";
import type { Environment, WorkflowDefinition } from "./types";
import { validateWorkflow } from "./validate";

const { workflows, workflowVersions, agents, integrations } = schema;
export type Workflow = typeof workflows.$inferSelect;

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "workflow";
export const BLANK: WorkflowDefinition = { nodes: [{ id: "trigger", type: "trigger.manual", config: {}, position: { x: 80, y: 120 } }], edges: [] };

export async function known(db: Db) {
  return { agents: (await db.select({ key: agents.key }).from(agents)).map((a) => a.key), integrations: (await db.select({ key: integrations.key }).from(integrations)).map((i) => i.key) };
}

export async function createWorkflow(db: Db, input: { name: string; description?: string; definition?: WorkflowDefinition; module?: string; key?: string }, actor: string): Promise<Workflow> {
  const base = input.key ?? slug(input.name);
  let key = base;
  for (let i = 2; (await db.select({ id: workflows.id }).from(workflows).where(eq(workflows.key, key))).length; i++) key = `${base.slice(0, 44)}-${i}`;
  const [wf] = await db.insert(workflows).values({ key, name: input.name.trim().slice(0, 80) || "Untitled workflow", description: input.description?.slice(0, 500) ?? "", module: input.module ?? "lead", draft: input.definition ?? BLANK, draftUpdatedBy: actor, webhookSecretEnc: encryptJson({ secret: randomToken(32) }) }).returning();
  await audit(db, actor, "workflow.created", { type: "workflow", id: wf.id }, { key, name: wf.name });
  return wf;
}

/** Save the draft. Invalid drafts are saved too (work in progress); only publishing requires a valid definition. */
export async function saveDraft(db: Db, id: string, raw: unknown, actor: string, meta: { name?: string; description?: string } = {}) {
  const v = validateWorkflow(raw, await known(db));
  if (!v.definition) return { ok: false as const, issues: v.issues };
  await db.update(workflows).set({ draft: v.definition, draftUpdatedAt: new Date(), draftUpdatedBy: actor, ...(meta.name ? { name: meta.name.trim().slice(0, 80) } : {}), ...(meta.description != null ? { description: meta.description.slice(0, 500) } : {}) }).where(eq(workflows.id, id));
  await audit(db, actor, "workflow.draft_saved", { type: "workflow", id }, { steps: v.definition.nodes.length, valid: v.ok });
  return { ok: true as const, issues: v.issues, valid: v.ok };
}

/**
 * Promote one stage: draft → testing freezes the draft as a new numbered version;
 * testing → production points production at the version that was tested. Nothing skips testing.
 */
export async function promote(db: Db, id: string, to: Exclude<Environment, "draft">, actor: string, note?: string) {
  const [wf] = await db.select().from(workflows).where(eq(workflows.id, id));
  if (!wf) throw new Error("Unknown workflow");
  if (to === "testing") {
    const v = validateWorkflow(wf.draft, await known(db));
    if (!v.ok || !v.definition) throw new Error(`Fix the draft before publishing: ${v.issues.find((i) => i.level === "error")?.message}`);
    const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${workflowVersions.version}), 0)::int + 1` }).from(workflowVersions).where(eq(workflowVersions.workflowId, id));
    await db.insert(workflowVersions).values({ workflowId: id, version: next, definition: v.definition, note: note?.slice(0, 300), createdBy: actor });
    await db.update(workflows).set({ testingVersion: next }).where(eq(workflows.id, id));
    await audit(db, actor, "workflow.published_to_testing", { type: "workflow", id }, { version: next, note });
    return next;
  }
  if (wf.testingVersion == null) throw new Error("Publish the draft to testing first");
  await db.update(workflows).set({ productionVersion: wf.testingVersion, productionSince: new Date() }).where(eq(workflows.id, id));
  await audit(db, actor, "workflow.promoted_to_production", { type: "workflow", id }, { version: wf.testingVersion, previous: wf.productionVersion, note });
  return wf.testingVersion;
}

/** Point production back at an earlier version. Versions are never edited or deleted, so this is always possible. */
export async function rollback(db: Db, id: string, version: number, actor: string) {
  const [v] = await db.select().from(workflowVersions).where(and(eq(workflowVersions.workflowId, id), eq(workflowVersions.version, version)));
  if (!v) throw new Error("Unknown version");
  const [wf] = await db.select().from(workflows).where(eq(workflows.id, id));
  await db.update(workflows).set({ productionVersion: version, productionSince: new Date() }).where(eq(workflows.id, id));
  await audit(db, actor, "workflow.rolled_back", { type: "workflow", id }, { to: version, from: wf.productionVersion });
}

/** Copy a version back into the draft for further editing. */
export async function restoreDraft(db: Db, id: string, version: number, actor: string) {
  const [v] = await db.select().from(workflowVersions).where(and(eq(workflowVersions.workflowId, id), eq(workflowVersions.version, version)));
  if (!v) throw new Error("Unknown version");
  await db.update(workflows).set({ draft: v.definition, draftUpdatedAt: new Date(), draftUpdatedBy: actor }).where(eq(workflows.id, id));
  await audit(db, actor, "workflow.draft_restored", { type: "workflow", id }, { from: version });
}

export async function setEnabled(db: Db, id: string, enabled: boolean, actor: string) {
  await db.update(workflows).set({ enabled }).where(eq(workflows.id, id));
  await audit(db, actor, enabled ? "workflow.resumed" : "workflow.paused", { type: "workflow", id });
}

/** Set the webhook signing secret. Write-only: stored encrypted and never shown again. */
export async function setWebhookSecret(db: Db, id: string, secret: string, actor: string) {
  if (secret.length < 24) throw new Error("Use a signing secret of at least 24 characters");
  await db.update(workflows).set({ webhookSecretEnc: encryptJson({ secret }) }).where(eq(workflows.id, id));
  await audit(db, actor, "workflow.webhook_secret_set", { type: "workflow", id });
}

export const versionsOf = (db: Db, id: string) => db.select().from(workflowVersions).where(eq(workflowVersions.workflowId, id)).orderBy(desc(workflowVersions.version));
