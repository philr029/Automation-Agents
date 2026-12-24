import pg from "pg";
/** Creates the end-to-end test database if it is missing. */
const u = new URL(process.env.DATABASE_SERVICE_URL!), name = u.pathname.slice(1); if (name !== "certivanta_e2e") throw new Error("This only prepares certivanta_e2e.");
u.pathname = "/postgres"; const c = new pg.Client({ connectionString: u.href }); await c.connect();
if (!(await c.query("select 1 from pg_database where datname = $1", [name])).rowCount) await c.query("create database certivanta_e2e"); await c.end();
