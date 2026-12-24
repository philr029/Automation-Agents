import { desc, eq, sql } from "drizzle-orm";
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
/** Stable JSON: the database (jsonb) does not preserve key order, so hashing must not depend on it. */
const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x);

export async function audit(db: Db, actor: string, action: string, entity?: { type: string; id: string } | null, detail: Record<string, unknown> = {}) {
  await db.transaction(async (tx) => {
    // Serialise writers: without this two concurrent entries could both chain from the same predecessor.
    await tx.execute(sql`select pg_advisory_xact_lock(727274001)`);
    const [last] = await tx.select({ hash: schema.auditLog.hash }).from(schema.auditLog).orderBy(desc(schema.auditLog.seq)).limit(1);
    const prevHash = last?.hash ?? "genesis";
    const at = new Date();
    detail = JSON.parse(JSON.stringify(detail)); // exactly what the database will hold (no undefined, dates as strings)
    const hash = sha256([prevHash, at.toISOString(), actor, action, entity?.type ?? "", entity?.id ?? "", canonical(detail)].join("|"));
    await tx.insert(schema.auditLog).values({ at, actor, action, entityType: entity?.type, entityId: entity?.id, detail, prevHash, hash });
  });
}

export async function verifyAuditChain(db: Db): Promise<{ ok: boolean; rows: number; brokenAtSeq?: number; anchoredAfterSeq?: number; removed?: number }> {
  // After retention removed older rows the chain continues from the recorded anchor (the hash of the last removed row).
  const [anchor] = await db.select().from(schema.auditAnchors).orderBy(desc(schema.auditAnchors.uptoSeq)).limit(1);
  const rows = await db.select().from(schema.auditLog).orderBy(schema.auditLog.seq);
  const removed = anchor ? (await db.select({ n: sql<number>`coalesce(sum(${schema.auditAnchors.rowsRemoved}),0)::int` }).from(schema.auditAnchors))[0].n : 0;
  const extra = anchor ? { anchoredAfterSeq: anchor.uptoSeq, removed } : {};
  let prev = anchor?.hash ?? "genesis";
  for (const r of rows) {
    if (anchor && r.seq <= anchor.uptoSeq) return { ok: false, rows: rows.length, brokenAtSeq: r.seq, ...extra }; // a row that retention removed has reappeared
    const expect = sha256([prev, r.at.toISOString(), r.actor, r.action, r.entityType ?? "", r.entityId ?? "", canonical(r.detail)].join("|"));
    if (r.prevHash !== prev || r.hash !== expect) return { ok: false, rows: rows.length, brokenAtSeq: r.seq, ...extra };
    prev = r.hash;
  }
  return { ok: true, rows: rows.length, ...extra };
}

/**
 * Remove audit entries older than `days` and record where the chain now starts. Off unless retention.auditDays > 0.
 * The chain is verified first: a log that already fails verification is never pruned (that would destroy the evidence).
 */
export async function pruneAudit(db: Db, days: number, now = new Date()): Promise<{ removed: number; skipped?: string }> {
  if (!(days > 0)) return { removed: 0 };
  if (!(await verifyAuditChain(db)).ok) return { removed: 0, skipped: "the audit chain does not verify, so nothing was removed" };
  const cutoff = new Date(now.getTime() - days * 86400_000);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727274001)`);
    const [last] = await tx.select({ seq: schema.auditLog.seq, hash: schema.auditLog.hash }).from(schema.auditLog).where(sql`${schema.auditLog.at} < ${cutoff}`).orderBy(desc(schema.auditLog.seq)).limit(1);
    if (!last) return { removed: 0 };
    // Only a prefix may go: stop at the first row that is not older than the cutoff, so the remaining rows stay contiguous.
    const [firstKept] = await tx.select({ seq: schema.auditLog.seq }).from(schema.auditLog).where(sql`${schema.auditLog.at} >= ${cutoff}`).orderBy(schema.auditLog.seq).limit(1);
    const upto = firstKept ? Math.min(last.seq, firstKept.seq - 1) : last.seq;
    const [edge] = await tx.select({ seq: schema.auditLog.seq, hash: schema.auditLog.hash }).from(schema.auditLog).where(sql`${schema.auditLog.seq} <= ${upto}`).orderBy(desc(schema.auditLog.seq)).limit(1);
    if (!edge) return { removed: 0 };
    const gone = await tx.delete(schema.auditLog).where(sql`${schema.auditLog.seq} <= ${edge.seq}`).returning({ seq: schema.auditLog.seq });
    await tx.insert(schema.auditAnchors).values({ uptoSeq: edge.seq, hash: edge.hash, rowsRemoved: gone.length, at: now });
    return { removed: gone.length };
  });
}
