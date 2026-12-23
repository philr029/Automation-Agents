import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { call, expect, test } from "./base";

const WIDTHS = [[375, 812], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]] as const;
const PAGES = ["/", "/ai", "/toolkit", "/toolkit/jwt", "/soc", "/soc?tab=incidents", "/soc?tab=logs", "/network", "/forensics", "/forensics?tab=evidence", "/intel", "/intel?tab=sources", "/engagements", "/engagements?tab=board", "/findings", "/reports", "/academy", "/labs", "/knowledge", "/automation", "/automation?tab=health", "/microsoft", "/settings", "/settings?tab=audit"];
const DETAIL: [string, string, string][] = [["incidents", "/incidents?limit=1", "/soc/incidents/"], ["alerts", "/alerts?limit=1", "/soc/alerts/"], ["engagements", "/engagements?limit=1", "/engagements/"], ["findings", "/findings?limit=1", "/findings/"], ["cases", "/cases?limit=1", "/forensics/"], ["evidence", "/evidence?limit=1", "/forensics/evidence/"], ["captures", "/captures?limit=1", "/network/"], ["articles", "/kb/articles?limit=1", "/knowledge/"]];
const settle = async (p: Page) => { await expect(p.locator("main h1")).toBeVisible(); await expect(p.locator("main .bf-skeleton")).toHaveCount(0); };
const wide = (p: Page) => p.evaluate(() => { const w = document.documentElement.clientWidth; if (document.documentElement.scrollWidth <= w) return []; return [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 4).map((e) => `${e.tagName}.${String((e as HTMLElement).className).slice(0, 80)}`).concat(`page is ${document.documentElement.scrollWidth}px wide`); });
async function visit(page: Page, url: string) {
  await page.goto(url); await settle(page);
  for (const [width, height] of WIDTHS) { await page.setViewportSize({ width, height }); await page.waitForTimeout(80); expect.soft(await wide(page), `${url} at ${width}px`).toEqual([]); }
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => localStorage.setItem("bf-theme", t), theme); await page.setViewportSize(theme === "dark" ? { width: 1440, height: 900 } : { width: 390, height: 844 }); await page.reload(); await settle(page); await page.waitForTimeout(500);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect.soft(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ""}`).join(" | ")}`), `${url} accessibility, ${theme}`).toEqual([]);
  }
}
for (const url of PAGES) test(`${url} fits every screen and is accessible`, ({ page }) => visit(page, url));
for (const [name, list, base] of DETAIL) test(`${name} detail page fits every screen and is accessible`, async ({ page }) => { await page.goto("/toolkit"); const d = await call(page, list); await visit(page, base + (d.items ?? d)[0].id); });
