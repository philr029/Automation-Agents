import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { loadEnv } from "./env";
export async function migrate(url: string) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("select pg_advisory_lock(727002)");
    await c.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const done = new Set((await c.query("select name from schema_migrations")).rows.map((r) => r.name));
    for (const f of readdirSync("db/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(f)) continue;
      await c.query("begin");
      try {
        await c.query(readFileSync(`db/migrations/${f}`, "utf8"));
        await c.query("insert into schema_migrations (name) values ($1)", [f]);
        await c.query("commit");
        console.log(`applied ${f}`);
      } catch (e) {
        await c.query("rollback");
        throw new Error(`${f}: ${(e as Error).message}`, { cause: e });
      }
    }
  } finally { await c.end(); }
}
if (process.argv[1]?.endsWith("migrate.ts")) { loadEnv(); await migrate(process.env.DATABASE_SERVICE_URL!); }
