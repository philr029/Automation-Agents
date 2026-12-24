import pg from "pg";
import { migrate } from "../scripts/migrate";
const base = process.env.TEST_DATABASE_HOST ?? "127.0.0.1:54329";
/** Rebuilds certivanta_test from the real migrations for every run. Never touches the development database. */
export default async function () {
  process.env.DATABASE_SERVICE_URL = `postgres://certivanta_owner@${base}/certivanta_test`;
  process.env.DATABASE_URL = `postgres://certivanta_app@${base}/certivanta_test`;
  process.env.APP_SECRET = "test-only-secret-test-only-secret-test-only";
  process.env.DEMO_MODE = "true";
  process.env.STORAGE_DIR = "/tmp/certivanta-test-storage";
  const c = new pg.Client({ connectionString: process.env.DATABASE_SERVICE_URL });
  await c.connect();
  await c.query("drop schema public cascade; create schema public");
  await c.end();
  await migrate(process.env.DATABASE_SERVICE_URL);
}
