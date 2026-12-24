import { defineConfig } from "@playwright/test";
const host = process.env.TEST_DATABASE_HOST ?? "127.0.0.1:54329", port = 3100;
export const env = { DATABASE_URL: `postgres://certivanta_app@${host}/certivanta_e2e`, DATABASE_SERVICE_URL: `postgres://certivanta_owner@${host}/certivanta_e2e`, APP_SECRET: "e2e-only-secret-e2e-only-secret-e2e-only", APP_URL: `http://localhost:${port}`, DEMO_MODE: "true", STORAGE_DIR: "/tmp/certivanta-e2e-storage", CRON_SECRET: "e2e-cron-secret-e2e", AI_PROVIDER: "", ANTHROPIC_API_KEY: "", STRIPE_SECRET_KEY: "", EMAIL_API_KEY: "", MICROSOFT_CLIENT_ID: "" };
export default defineConfig({
  testDir: "tests/e2e", timeout: 40_000, workers: 4, fullyParallel: true, retries: 0, reporter: [["list"]], outputDir: "/tmp/certivanta-e2e-results",
  use: { baseURL: env.APP_URL, locale: "en-GB", timezoneId: "Europe/London", trace: "off", screenshot: "only-on-failure", viewport: { width: 1280, height: 900 } },
  webServer: { command: `npx tsx scripts/e2e-db.ts && npx tsx --conditions=react-server scripts/reset.ts && npx next start -p ${port}`, url: `${env.APP_URL}/api/health`, env, timeout: 90_000, reuseExistingServer: false },
});
