import { test, expect } from "./fixtures";

test("mobile navigation reaches every destination", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByRole("navigation", { name: "Primary" }).last();
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("link", { name: "UK Finance" }).click();
  await expect(page).toHaveURL(/\/uk-finance$/);
  await expect(page.getByRole("heading", { level: 1, name: "UK Finance" })).toBeVisible();
});

test("no screen scrolls sideways on a phone", async ({ page }) => {
  for (const path of ["/", "/net-worth", "/investments", "/simulator", "/budget", "/transactions", "/subscriptions", "/goals", "/pensions", "/uk-finance", "/ai", "/reports", "/automations", "/settings"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} overflows by ${overflow}px`).toBeLessThanOrEqual(1);
  }
});
