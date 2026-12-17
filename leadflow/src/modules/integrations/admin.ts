/** Create and edit integrations. Secrets are write-only: stored encrypted, never read back to a page, a prompt or the audit log. */
import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { env } from "@/lib/env";
import { assertSafeUrl } from "@/lib/http";
import { audit } from "@/lib/store";
import { INTEGRATION_KINDS } from "./kinds";

const { integrations } = schema;
const URL_FIELDS = ["environmentUrl", "tokenUrl", "baseUrl", "url", "endpoint"];

export type IntegrationInput = { id?: string; key?: string; name: string; kind: string; config: Record<string, string>; secrets: Record<string, string> };

export async function saveIntegration(db: Db, input: IntegrationInput, actor: string) {
  const [existing] = input.id ? await db.select().from(integrations).where(eq(integrations.id, input.id)) : [];
  const kind = existing?.kind ?? input.kind, spec = INTEGRATION_KINDS[kind];
  if (!spec) throw new Error("Unknown integration type");
  if (kind === "mock_llm" && env.isProd) throw new Error("The mock model cannot be configured in production");
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Error("A name is required");
  // Only the fields this kind declares are kept; anything else in the form is ignored.
  const config: Record<string, string> = {};
  for (const f of spec.config) { const v = (input.config[f.key] ?? "").trim().slice(0, 500); if (v) config[f.key] = v; }
  for (const f of URL_FIELDS) if (config[f]) assertSafeUrl(config[f]);
  // A blank secret field means "keep what is stored".
  const secrets = existing ? decryptJson(existing.secretsEnc) : {}, changed: string[] = [];
  for (const f of spec.secrets) { const v = input.secrets[f.key] ?? ""; if (v) { secrets[f.key] = v.slice(0, 4000); changed.push(f.key); } }
  if (kind === "teams_workflow" && secrets.url) assertSafeUrl(secrets.url);
  const secretsEnc = Object.keys(secrets).length ? encryptJson(secrets) : null;
  if (existing) {
    await db.update(integrations).set({ name, config, secretsEnc, status: "unknown", lastError: null }).where(eq(integrations.id, existing.id));
    await audit(db, actor, "integration.updated", { type: "integration", id: existing.id }, { kind, configKeys: Object.keys(config), secretsReplaced: changed });
    return existing.id;
  }
  const key = (input.key ?? name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  if (!key) throw new Error("A key is required");
  if ((await db.select({ id: integrations.id }).from(integrations).where(eq(integrations.key, key))).length) throw new Error(`An integration with the key “${key}” already exists`);
  const [row] = await db.insert(integrations).values({ key, name, kind, config, secretsEnc }).returning({ id: integrations.id });
  await audit(db, actor, "integration.created", { type: "integration", id: row.id }, { key, kind, configKeys: Object.keys(config), secretsSet: changed });
  return row.id;
}

export async function setIntegrationEnabled(db: Db, id: string, enabled: boolean, actor: string) {
  await db.update(integrations).set({ enabled }).where(eq(integrations.id, id));
  await audit(db, actor, enabled ? "integration.enabled" : "integration.disabled", { type: "integration", id });
}

/** What a page may show: configuration and which secrets are set, never their values. */
export function publicView(i: typeof integrations.$inferSelect) {
  const spec = INTEGRATION_KINDS[i.kind], stored = Object.keys(decryptJson(i.secretsEnc));
  return { id: i.id, key: i.key, name: i.name, kind: i.kind, kindLabel: spec?.label ?? i.kind, group: spec?.group ?? "API", llm: !!spec?.llm, config: i.config, enabled: i.enabled, status: i.status, lastCheckedAt: i.lastCheckedAt, lastError: i.lastError, lastLatencyMs: i.lastLatencyMs, secretsSet: (spec?.secrets ?? []).map((s) => ({ ...s, set: stored.includes(s.key) })) };
}
