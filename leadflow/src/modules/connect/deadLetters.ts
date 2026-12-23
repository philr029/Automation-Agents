import { and, desc, eq, inArray } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { audit } from "@/lib/store";

const { jobs } = schema;
/**
 * Dead-letter queue: background jobs that failed every attempt. They are kept (30 days) so a person
 * can see what failed and why, replay it once the cause is fixed, or set it aside. Nothing is replayed
 * automatically, and replaying an approval-gated job re-checks every write gate when it runs.
 */
export const deadLetters = (db: Db, limit = 100) => db.select().from(jobs).where(inArray(jobs.status, ["dead", "discarded"])).orderBy(desc(jobs.finishedAt)).limit(limit);

export async function replayJob(db: Db, id: string, actor: string, now = new Date()) {
  const [row] = await db.update(jobs).set({ status: "queued", attempts: 0, runAt: now, lockedAt: null, lockedBy: null, finishedAt: null }).where(and(eq(jobs.id, id), eq(jobs.status, "dead"))).returning();
  if (!row) throw new Error("That job is not in the dead-letter queue.");
  await audit(db, actor, "job.replayed", { type: "job", id }, { type: row.type, previousError: row.lastError });
  return row;
}

export async function discardJob(db: Db, id: string, actor: string, reason: string) {
  const [row] = await db.update(jobs).set({ status: "discarded" }).where(and(eq(jobs.id, id), eq(jobs.status, "dead"))).returning();
  if (!row) throw new Error("That job is not in the dead-letter queue.");
  await audit(db, actor, "job.discarded", { type: "job", id }, { type: row.type, reason: reason.slice(0, 200), error: row.lastError });
  return row;
}

export async function queueDepth(db: Db) {
  const rows = await db.select({ status: jobs.status, type: jobs.type }).from(jobs).where(inArray(jobs.status, ["queued", "running", "dead"]));
  const by = (s: string) => rows.filter((r) => r.status === s).length;
  return { queued: by("queued"), running: by("running"), dead: by("dead") };
}
