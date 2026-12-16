import { desc, eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { parseSettings, type Settings } from "@/domain/settings";
import { sha256 } from "./crypto";

const SETTINGS_KEY = "app";

export async function getSettings(db: Db): Promise<Settings> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, SETTINGS_KEY));
  return parseSettings(row?.value);
}

export async function saveSettings(db: Db, next: unknown, actor: string): Promise<Settings> {
  const parsed = parseSettings(next);
  await db.insert(schema.settings).values({ key: SETTINGS_KEY, value: parsed, updatedBy: actor })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: parsed, updatedAt: new Date(), updatedBy: actor } });
  return parsed;
}

/**
 * Append to the hash-chained audit log. Each row commits to the previous row's hash, so any
 * later edit or deletion is detectable with verifyAuditChain(). Detail must never contain secrets.
 */
export async function audit(db: Db, actor: string, action: string, entity?: { type: string; id: string } | null, detail: Record<string, unknown> = {}) {
  await db.transaction(async (tx) => {
    const [last] = await tx.select({ hash: schema.auditLog.hash }).from(schema.auditLog).orderBy(desc(schema.auditLog.seq)).limit(1).for("update");
    const prevHash = last?.hash ?? "genesis";
    const at = new Date();
    const hash = sha256([prevHash, at.toISOString(), actor, action, entity?.type ?? "", entity?.id ?? "", JSON.stringify(detail)].join("|"));
    await tx.insert(schema.auditLog).values({ at, actor, action, entityType: entity?.type, entityId: entity?.id, detail, prevHash, hash });
  });
}

export async function verifyAuditChain(db: Db): Promise<{ ok: boolean; rows: number; brokenAtSeq?: number }> {
  const rows = await db.select().from(schema.auditLog).orderBy(schema.auditLog.seq);
  let prev = "genesis";
  for (const r of rows) {
    const expect = sha256([prev, r.at.toISOString(), r.actor, r.action, r.entityType ?? "", r.entityId ?? "", JSON.stringify(r.detail)].join("|"));
    if (r.prevHash !== prev || r.hash !== expect) return { ok: false, rows: rows.length, brokenAtSeq: r.seq };
    prev = r.hash;
  }
  return { ok: true, rows: rows.length };
}
