import { createHash, randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { open, sql } from "./helpers";
const MB = 1024 * 1024, pdf = (size: number) => Buffer.concat([Buffer.from("%PDF-1.4\n"), randomBytes(size - 9)]), hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const evidence = async (page: Page, title: string, name: string, buffer: Buffer) => { await page.goto("/app/evidence/new"); await page.getByLabel("Title", { exact: true }).fill(title); await page.locator("main input[type=file]").setInputFiles({ name, mimeType: "application/pdf", buffer }); };
const save = (page: Page) => page.getByRole("button", { name: /save|add/i }).last().click(), alert = (page: Page) => page.locator("main").getByRole("alert").first();
const starts = (page: Page) => { const seen: string[] = []; page.on("request", (r) => { if (r.url().endsWith("/api/uploads")) seen.push(r.url()); }); return seen; };
test("a 24 MB file uploads in small requests and downloads unchanged", async ({ page }) => {
  const file = pdf(24 * MB), sizes: number[] = []; page.on("request", (r) => { if (r.method() !== "GET") sizes.push(Number(r.headers()["content-length"] ?? r.postDataBuffer()?.length ?? 0)); });
  await open(page, "Compliance manager"); await evidence(page, "Annual penetration test pack", "pack.pdf", file); await save(page); await expect(page.getByRole("button", { name: /Uploading \d+%/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Annual penetration test pack", { timeout: 25_000 }); expect(Math.max(...sizes)).toBeLessThan(4 * MB); expect(sizes.length).toBeGreaterThan(8);
  const r = await page.request.get((await page.locator('main a[href^="/api/files/"]').first().getAttribute("href"))!); expect(r.status()).toBe(200); expect(hash(await r.body())).toBe(hash(file));
  expect(await sql("select 1 from uploads where name = 'pack.pdf'")).toEqual([]);
});
test("a dropped connection is retried, and correcting the form does not send the file again", async ({ page }) => {
  const begun = starts(page); let drops = 0; await page.route("**/api/uploads/*?part=1", (r) => (drops++ === 0 ? r.abort() : r.continue()));
  await open(page, "Compliance manager"); await evidence(page, "", "retry.pdf", pdf(7 * MB)); await save(page); await expect(alert(page)).toBeVisible({ timeout: 20_000 }); expect(drops).toBe(2);
  await page.getByLabel("Title", { exact: true }).fill("Recovered upload"); await save(page); await expect(page.getByRole("heading", { level: 1 })).toContainText("Recovered upload"); expect(begun).toHaveLength(1);
});
test("large files that are too big, the wrong kind or disguised are refused with a reason", async ({ page }) => {
  const begun = starts(page); await open(page, "Compliance manager");
  await evidence(page, "Too big", "big.pdf", pdf(26 * MB)); await save(page); await expect(alert(page)).toContainText("up to 25 MB"); expect(begun).toHaveLength(0);
  await evidence(page, "Wrong kind", "tool.exe", pdf(5 * MB)); await save(page); await expect(alert(page)).toContainText("Upload a PDF");
  await evidence(page, "Disguised", "fake.pdf", randomBytes(5 * MB)); await save(page); await expect(alert(page)).toContainText("must match", { timeout: 15_000 });
});
test("a manager can attach a large file to a support request", async ({ page }) => {
  await open(page, "Department manager"); await page.goto("/app/support"); await page.getByLabel("Subject").fill("Large screenshot pack"); await page.locator("main textarea").first().fill("The attached pack shows the problem."); await page.locator("main input[type=file]").setInputFiles({ name: "shots.pdf", mimeType: "application/pdf", buffer: pdf(5 * MB) });
  await page.getByRole("button", { name: "Send" }).click(); await expect(page).toHaveURL(/\/app\/support\/[0-9a-f-]{36}/, { timeout: 15_000 }); expect((await sql("select f.size from ticket_messages m join files f on f.id = m.file_id join tickets t on t.id = m.ticket_id where t.subject = 'Large screenshot pack'"))[0]).toEqual({ size: 5 * MB });
});
test("upload addresses refuse other sites and signed-out people", async ({ page, request }) => {
  const h = { "sec-fetch-site": "same-origin" }; expect((await request.post("/api/uploads", { data: { name: "a.pdf", size: 1 }, headers: h })).status()).toBe(401);
  await open(page, "Compliance manager"); expect((await page.request.post("/api/uploads", { data: { name: "a.pdf", size: 1 }, headers: { "sec-fetch-site": "cross-site" } })).status()).toBe(403);
  expect((await page.request.post("/api/uploads", { data: "nonsense", headers: h })).status()).toBe(400); expect((await page.request.put("/api/uploads/00000000-0000-4000-8000-000000000000?part=0", { data: "x", headers: h })).status()).toBe(400);
});
test("an employee is not offered an attachment and cannot start an upload", async ({ page }) => {
  await open(page, "Employee"); await page.goto("/app/support"); await expect(page.getByLabel("Subject")).toBeVisible(); await expect(page.locator("main input[type=file]")).toHaveCount(0);
  expect((await page.request.post("/api/uploads", { data: { name: "a.pdf", size: 1 }, headers: { "sec-fetch-site": "same-origin" } })).status()).toBe(403);
});
