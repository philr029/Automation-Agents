import { defineConfig } from "@playwright/test";
/** Needs the local stack: scripts/ci-seed.sh once, then a build. An already running app on port 3000 is reused. */
export default defineConfig({
  testDir: "tests/e2e", globalSetup: "./tests/e2e/setup.cjs", fullyParallel: true, workers: process.env.CI ? 2 : 4, retries: 0, timeout: 60_000, expect: { timeout: 12_000 },
  reporter: [["list"]], use: { baseURL: process.env.BF_E2E_URL ?? "http://localhost:3000", trace: "off" },
  webServer: { command: "bash ../../scripts/dev.sh --built", url: `${process.env.BF_E2E_URL ?? "http://localhost:3000"}/login`, reuseExistingServer: true, timeout: 120_000 },
});
