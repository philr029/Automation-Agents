import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { noOverflow, open } from "./helpers";
const site = ["/", "/cyber-essentials", "/ai-governance", "/iso/iso-9001", "/academy", "/academy/phishing-awareness", "/software", "/pricing", "/assessments", "/assessments/cyber-essentials", "/assessments/ai-roi", "/assessments/cyber-quiz", "/blog", "/blog/understanding-iso-42001", "/help", "/contact", "/book", "/security", "/privacy", "/verify", "/status", "/login", "/register"];
const app = ["/app", "/app/risks", "/app/risks/new", "/app/frameworks/cyber-essentials", "/app/assessments", "/app/policies", "/app/training/manage", "/app/reports", "/app/assistant", "/app/calendar", "/app/settings", "/app/support", "/app/workflows", "/app/billing"];
const admin = ["/admin", "/admin/leads", "/admin/pipeline", "/admin/finance", "/admin/tickets", "/admin/courses/cybersecurity-awareness", "/admin/pricing", "/admin/mappings", "/admin/analytics"];
async function check(page: Page, paths: string[], scheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" }); const bad: string[] = [];
  for (const p of paths) { await page.goto(p); await page.locator("main h1").first().waitFor(); await page.addStyleTag({ content: ".reveal,.page-in,.seg{animation:none!important}" }); const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze(); bad.push(...r.violations.map((v) => `${p} ${v.id}: ${v.nodes.slice(0, 2).map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? n.failureSummary}`).join(" | ").slice(0, 330)}`)); }
  expect(bad).toEqual([]);
}
for (const s of ["light", "dark"] as const) {
  test(`public pages pass automated accessibility checks in ${s}`, async ({ page }) => { test.setTimeout(80_000); await check(page, site, s); });
  test(`workspace pages pass automated accessibility checks in ${s}`, async ({ page }) => { test.setTimeout(80_000); await open(page, "Organisation administrator"); await check(page, app, s); });
  test(`admin pages pass automated accessibility checks in ${s}`, async ({ page }) => { test.setTimeout(80_000); await open(page, "Platform administrator"); await check(page, admin, s); });
}
for (const width of [360, 768]) test(`workspace and admin fit a ${width}px screen`, async ({ page }) => { test.setTimeout(80_000); await page.setViewportSize({ width, height: 800 }); await open(page, "Organisation administrator"); for (const p of app) { await page.goto(p); await page.locator("main h1").first().waitFor(); await noOverflow(page); } await page.context().clearCookies(); await open(page, "Platform administrator"); for (const p of admin) { await page.goto(p); await page.locator("main h1").first().waitFor(); await noOverflow(page); } });
