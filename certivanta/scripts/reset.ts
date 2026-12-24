import pg from "pg";
import { loadEnv } from "./env";
import { migrate } from "./migrate";
loadEnv();
const url = process.env.DATABASE_SERVICE_URL!, host = new URL(url).hostname;
if (process.env.DEMO_MODE !== "true" || !["127.0.0.1", "localhost", "::1"].includes(host)) { console.error("Refusing: this deletes everything, so it only runs against a local database with DEMO_MODE=true."); process.exit(1); }
const c = new pg.Client({ connectionString: url }); await c.connect(); await c.query("drop schema public cascade; create schema public"); await c.end();
await migrate(url); await import("./seed");
