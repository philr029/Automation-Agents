import { defineConfig } from "@playwright/test";
import { loadEnv } from "./scripts/env";
loadEnv();
const port = 3110, db = process.env.TEST_DATABASE_HOST ?? "127.0.0.1:54330", url = `http://127.0.0.1:${port}`;
const env = { DATABASE_URL: `postgres://sentinelpatch_app@${db}/sentinelpatch_e2e`, DATABASE_SERVICE_URL: `postgres://sentinelpatch_owner@${db}/sentinelpatch_e2e`, APP_URL: url, DEMO_MODE: "true", APP_SECRET: "e2e-only-secret-e2e-only-secret-e2e-only", CRON_SECRET: "e2e-only-cron-secret", ANTHROPIC_API_KEY: "", ENTRA_CLIENT_ID: "" };
Object.assign(process.env, env);
export default defineConfig({ testDir: "tests/e2e", timeout: 45_000, fullyParallel: true, workers: process.env.CI ? 2 : 4, retries: 0, reporter: [["list"]], use: { baseURL: url, viewport: { width: 1280, height: 860 }, screenshot: "only-on-failure" },
  webServer: { command: `npx tsx --conditions=react-server scripts/e2e-db.ts && bash scripts/serve.sh ${port}`, url: `${url}/api/health`, reuseExistingServer: false, timeout: 90_000, env } });
