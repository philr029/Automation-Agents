import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);

/**
 * End-to-end tests run against a production build in demonstration mode, so
 * they exercise the real Content Security Policy and only ever touch synthetic
 * data. Run `npm run build` first (CI does).
 */
export default defineConfig({
  testDir: "tests/e2e",
  // The demonstration store is one in-memory dataset shared by the server.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: { WEALTHOS_DEMO_MODE: "true", CRON_SECRET: "e2e-only-secret-not-used-anywhere-else" },
  },
});
