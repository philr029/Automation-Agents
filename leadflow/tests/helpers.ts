import { eq } from "drizzle-orm";
import { createDb, schema, type Db } from "@/db/client";
import { seedMock } from "@/mock/seed";
import { syncSource } from "@/engine/sync";
import { reconcileAndPropose } from "@/jobs/runner";

process.env.LEADFLOW_ENV = "test";
export const BASE = new Date("2026-11-18T10:00:00Z");
export const at = (min: number) => new Date(BASE.getTime() + min * 60_000);

export async function freshDb(): Promise<Db> {
  const db = await createDb({ pgliteDir: "memory" });
  await seedMock(db, BASE);
  return db;
}
export const sourceByKey = async (db: Db, key: string) => (await db.select().from(schema.sources).where(eq(schema.sources.key, key)))[0];

/** One full polling cycle at a given time: every source, then reconcile + rules. */
export async function cycle(db: Db, now: Date) {
  const all = await db.select().from(schema.sources);
  const outcomes = new Map<string, Awaited<ReturnType<typeof syncSource>>>();
  for (const s of all.sort((a) => (a.kind === "dataverse" ? 1 : -1))) outcomes.set(s.key, await syncSource(db, s.id, { now }));
  const summary = await reconcileAndPropose(db, { now });
  return { outcomes, summary };
}
export async function enquiryFor(db: Db, emailStart: string) {
  const rows = await db.select().from(schema.enquiries);
  return rows.filter((r) => r.email?.startsWith(emailStart)).sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
}
export const eventsOf = (db: Db, enquiryId: string) => db.select().from(schema.sourceEvents).where(eq(schema.sourceEvents.enquiryId, enquiryId));
