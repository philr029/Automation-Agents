import pg from "pg";
/** Creates the end-to-end test database if it is missing. */
const u = new URL(process.env.DATABASE_SERVICE_URL!), name = u.pathname.slice(1); if (name !== "sentinelpatch_e2e") throw new Error("This only prepares sentinelpatch_e2e.");
u.pathname = "/postgres"; const c = new pg.Client({ connectionString: u.href }); await c.connect();
if (!(await c.query("select 1 from pg_database where datname = $1", [name])).rowCount) await c.query("create database sentinelpatch_e2e"); await c.end();
const d = new pg.Client({ connectionString: process.env.DATABASE_SERVICE_URL }); await d.connect(); await d.query("drop schema public cascade; create schema public"); await d.end();
await (await import("./migrate")).migrate(process.env.DATABASE_SERVICE_URL!); await (await import("../src/lib/demo")).resetDemo();
const { asService } = await import("../src/lib/db"), { hashToken } = await import("../src/lib/crypto");
await asService(async (q) => { const [o] = await q("insert into organisations (name, slug) values ('Browser Test Ltd','browser-test') returning id"); await q("insert into invitations (org_id, email, role, token_hash, expires_at) values ($1,'new.admin@browser.test','org_admin',$2, now() + interval '1 hour')", [o!.id, hashToken("browser-test-invitation")]); });
process.exit(0);
