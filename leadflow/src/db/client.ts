import { isDemo } from "@/lib/setup";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

type Holder = { db?: Promise<Db> };
const holder = globalThis as unknown as { __leadflowDb?: Holder };

const migrationsFolder = () => path.join(process.cwd(), "drizzle");

/**
 * DATABASE_URL set  -> PostgreSQL (Azure Database for PostgreSQL in production).
 * LEADFLOW_ENV=demo -> embedded PGlite in memory, whatever DATABASE_URL says.
 * otherwise         -> embedded PGlite (same SQL dialect) for local development and tests.
 */
export async function createDb(opts: { url?: string; pgliteDir?: string } = {}): Promise<Db> {
  // Demo mode never connects to a real database: synthetic records stay in memory and vanish on restart.
  const demo = isDemo() && !opts.url && !opts.pgliteDir;
  const url = demo ? undefined : opts.url ?? process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: url, max: 10, ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: true } });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: migrationsFolder() });
    return db as unknown as Db;
  }
  if (process.env.LEADFLOW_ENV === "production") throw new Error("DATABASE_URL is required when LEADFLOW_ENV=production");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = demo ? "memory" : opts.pgliteDir ?? process.env.LEADFLOW_PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (dir !== "memory") (await import("node:fs")).mkdirSync(path.dirname(dir), { recursive: true });
  const client = dir === "memory" ? new PGlite() : new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: migrationsFolder() });
  return db as unknown as Db;
}

/** Process-wide database handle (survives dev hot reloads). */
export function getDb(): Promise<Db> {
  const h = (holder.__leadflowDb ??= {});
  return (h.db ??= createDb().catch((e) => { h.db = undefined; throw e; }));
}
