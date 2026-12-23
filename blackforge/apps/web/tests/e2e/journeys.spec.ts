import { test as anon } from "@playwright/test";
import session from "../session.cjs";
import { call, expect, password, test } from "./base";
/** Keyboard shortcuts work once the page has started, so press until the palette answers. */
const palette = async (page: import("@playwright/test").Page, text: string) => { const box = page.getByRole("combobox", { name: /search/i }); await expect(async () => { if (!(await box.isVisible())) await page.keyboard.press("ControlOrMeta+k"); await expect(box).toBeVisible({ timeout: 700 }); }).toPass(); await box.fill(text); };
const name = (s: string) => `${s} ${Date.now().toString(36)}`;

anon.describe("signed out", () => {
  anon("pages and the API need a session", async ({ page, request }) => {
    await page.goto("/findings"); await expect(page).toHaveURL(/\/login/);
    expect((await request.get("/api/bf/findings")).status()).toBe(401);
  });
  anon("a wrong password says nothing about the account", async ({ page }) => {
    await page.goto("/login"); await page.getByLabel("Email").fill("nobody@blackforge.test"); await page.getByRole("textbox", { name: "Password" }).fill("not-the-password-1"); await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toContainText(/email|password/i); await expect(page).toHaveURL(/\/login/);
  });
  anon("a password alone does not open the workspace", async ({ page, request }) => {
    await page.goto("/login"); await page.getByLabel("Email").fill("owner@blackforge.test"); await page.getByRole("textbox", { name: "Password" }).fill(password()); await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Six-digit code").waitFor(); expect(await page.evaluate(() => fetch("/api/bf/me").then((r) => r.status))).toBeGreaterThanOrEqual(401);
    await page.goto("/"); await expect(page).toHaveURL(/\/login/); void request;
  });
  anon("writes from another site are refused", async ({ request }) => { expect((await request.post("/api/auth/login", { headers: { origin: "https://evil.example" }, data: { email: "a@b.c", password: "x" } })).status()).toBe(403); });
  anon("responses carry the security headers", async ({ request }) => {
    const h = (await request.get("/login")).headers();
    expect(h["content-security-policy"]).toMatch(/script-src [^;]*'nonce-/); expect(h["content-security-policy"]).toContain("frame-ancestors 'none'"); expect(h["x-content-type-options"]).toBe("nosniff"); expect(h["x-powered-by"]).toBeUndefined();
  });
  anon("the app is installable and explains itself offline", async ({ page, context, request }) => {
    const m = await (await request.get("/manifest.webmanifest")).json(); expect(m.display).toBe("standalone"); expect(m.icons.some((i: { purpose?: string }) => i.purpose?.includes("maskable"))).toBe(true);
    expect((await request.get("/sw.js")).ok()).toBe(true); expect((await request.get("/offline")).ok()).toBe(true); void page; void context;
  });
});

test("the command palette finds pages and tools", async ({ page }) => {
  await page.goto("/"); await expect(page.locator("main h1")).toBeVisible(); await palette(page, "subnet"); await page.getByRole("option", { name: /subnet/i }).first().click(); await expect(page).toHaveURL(/toolkit\//);
});
test("a tool runs its example, exports and never uploads the input", async ({ page }) => {
  const sent: string[] = []; page.on("request", (r) => r.method() !== "GET" && sent.push(r.postData() ?? "")); await page.goto("/toolkit/jwt"); await page.getByRole("button", { name: "Use example" }).click(); await expect(page.getByText("The signature is not verified")).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save JSON" }).click()]); expect(d.suggestedFilename()).toBe("jwt.json"); expect(sent.join()).not.toContain("eyJ");
});
test("Forge AI previews redacted text and works without a provider", async ({ page }) => {
  await page.goto("/ai"); await page.getByLabel("Message to Forge AI").fill("Explain phishing to alice@example.com"); await page.getByRole("button", { name: "Preview" }).click();
  const d = page.getByRole("dialog"); await expect(d).toContainText("EMAIL_1"); await expect(d).not.toContainText("alice@example.com"); await d.getByRole("button", { name: "Close" }).first().click();
  await page.getByRole("button", { name: "Send" }).click(); await expect(page.getByText("From your own library")).toBeVisible();
});
test("saved records survive a reload and show up in search", async ({ page }) => {
  await page.goto("/toolkit"); const title = name("Exposed panel"), e = (await call(page, "/engagements?limit=1")).items[0], f = await call(page, "/findings", "POST", { title, severity: "high", engagement_id: e.id });
  await page.goto(`/findings/${f.id}`); await expect(page.getByRole("heading", { name: title })).toBeVisible(); await page.reload(); await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await palette(page, title); await expect(page.getByRole("option", { name: title })).toBeVisible(); await page.keyboard.press("Escape"); await call(page, `/findings/${f.id}`, "DELETE");
});
test("the dashboard layout can be changed and is remembered", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: "Edit layout" }).click(); const handle = page.getByRole("button", { name: /^Move / }).first(); await expect(handle).toBeVisible();
  const order = () => page.locator("main section h2").allInnerTexts(); const before = await order(); await handle.focus(); await page.keyboard.press("ArrowDown"); await expect(page.getByText("is now 2 of")).toBeAttached();
  await expect.poll(order).not.toEqual(before); const after = await order(); await page.getByRole("button", { name: "Save layout" }).click(); await page.waitForTimeout(800); await page.reload(); await expect(page.locator("main section h2").first()).toBeVisible(); await expect.poll(order).toEqual(after);
});
test("closing a form asks first, and never saves by accident", async ({ page }) => {
  await page.goto("/findings"); const posts: string[] = []; page.on("request", (r) => r.method() === "POST" && posts.push(r.url()));
  await page.getByRole("button", { name: "New finding" }).click(); const d = page.getByRole("dialog"); await d.getByLabel("Title").fill(name("Discarded")); await page.keyboard.press("Escape");
  await d.getByRole("button", { name: "Keep editing" }).click(); await expect(d.getByLabel("Title")).toHaveValue(/Discarded/); await page.keyboard.press("Escape"); await d.getByRole("button", { name: "Discard" }).click(); await expect(d).toHaveCount(0); await page.waitForTimeout(400); expect(posts).toEqual([]);
});
test("a widget can be dragged with the mouse", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: "Edit layout" }).click(); const order = () => page.locator("main section h2").allInnerTexts(), before = await order(), h = page.getByRole("button", { name: /^Move / });
  await h.nth(0).scrollIntoViewIfNeeded(); const a = (await h.nth(0).boundingBox())!, b = (await h.nth(1).boundingBox())!; await page.mouse.move(a.x + 8, a.y + 8); await page.mouse.down(); await page.mouse.move(a.x + 30, a.y + 14, { steps: 4 }); await page.mouse.move(b.x + 8, b.y + 20, { steps: 12 }); await page.mouse.up(); await expect.poll(order).not.toEqual(before);
});
test("an invited person can create an account from the link", async ({ page, browser }) => {
  await page.goto("/toolkit"); const email = `e2e-${Date.now()}@blackforge.test`, i = await call(page, "/invitations", "POST", { email, role: "viewer" });
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } }), g = await guest.newPage(); await g.goto(i.url); await expect(g.getByRole("heading", { name: "Join BLACKFORGE" })).toBeVisible(); expect(g.url()).not.toContain("#");
  await g.getByLabel("Your name").fill("Invited viewer"); await g.getByLabel("Password", { exact: true }).fill("correct horse battery staple 41"); await g.getByLabel("Password again").fill("correct horse battery staple 41"); await g.getByRole("button", { name: "Create account" }).click(); await expect(g.getByRole("heading", { name: "Account created" })).toBeVisible(); await guest.close();
  const m = (await call(page, "/members")).items.find((x: { email: string }) => x.email === email); expect(m.role).toBe("viewer"); await call(page, `/members/${m.id}`, "DELETE");
});
test("theme choice is kept", async ({ page }) => { await page.goto("/toolkit"); const dark = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bf-canvas")); const a = await dark(); await page.getByRole("button", { name: /theme|light|dark/i }).first().click(); await expect.poll(dark).not.toBe(a); const b = await dark(); await page.reload(); expect(await dark()).toBe(b); });
void session;
