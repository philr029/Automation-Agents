import "server-only";
import pg from "pg";

pg.types.setTypeParser(1082, (v) => v); // date -> "YYYY-MM-DD"
pg.types.setTypeParser(1700, Number); // numeric -> number
pg.types.setTypeParser(20, Number); // bigint -> number

type Row = Record<string, any>;
export interface Query {
  <T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}
const g = globalThis as unknown as { __pools?: Record<string, pg.Pool> };
function pool(kind: "app" | "service") {
  g.__pools ??= {};
  const url = kind === "app" ? process.env.DATABASE_URL : process.env.DATABASE_SERVICE_URL;
  if (!url) throw new Error(`Database URL for the ${kind} role is not configured`);
  const key = kind + url;
  return (g.__pools[key] ??= new pg.Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX ?? 8),
    ssl: /sslmode=require/.test(url) ? { rejectUnauthorized: true } : undefined,
  }));
}
async function tx<T>(kind: "app" | "service", before: [string, unknown[]][], fn: (q: Query) => Promise<T>): Promise<T> {
  const client = await pool(kind).connect();
  let failed: Error | undefined;
  try {
    await client.query("begin");
    for (const [s, p] of before) await client.query(s, p);
    const out = await fn(async (text, params) => (await client.query(text, params as any[])).rows as any);
    await client.query("commit");
    return out;
  } catch (e) {
    failed = e as Error;
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release(failed && /terminat|ECONN/.test(failed.message) ? failed : undefined);
  }
}

export type DbCtx = { userId: string; orgId: string | null };
/** Every signed-in request goes through here. PostgreSQL RLS decides what is visible. */
export const asUser = <T>(ctx: DbCtx, fn: (q: Query) => Promise<T>) =>
  tx("app", [["select set_config('app.user_id', $1, true), set_config('app.org_id', $2, true)", [ctx.userId, ctx.orgId ?? ""]]], fn);
/** Owner role: bypasses RLS. Only for sign-in, public forms, marking, certificates, jobs and webhooks. */
export const asService = <T>(fn: (q: Query) => Promise<T>) => tx("service", [], fn);
