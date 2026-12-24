import { expect, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import pg from "pg";
import { env } from "../../playwright.config";
/** Reads the test database directly, for example to open a link that would have been emailed. */
export async function sql<T = any>(text: string, args: unknown[] = []): Promise<T[]> { const c = new pg.Client({ connectionString: env.DATABASE_SERVICE_URL }); await c.connect(); try { return (await c.query(text, args)).rows as T[]; } finally { await c.end(); } }
export async function open(page: Page, role: string) { await page.goto("/login"); await page.getByRole("button", { name: `Open as ${role}`, exact: true }).click(); await page.waitForURL(/\/(app|admin)$/); await expect(page.locator("main h1").first()).toBeVisible(); }
export const emailed = async (to: string, path: string) => { let link: string | undefined; await expect.poll(async () => (link = (await sql("select body from outbox where recipient = $1 order by created_at desc", [to])).map((x) => new RegExp(`https?://\\S*${path}\\S*`).exec(x.body)?.[0]).find(Boolean))).toBeTruthy(); return link!; };
export function totp(secret: string) { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", bits = [...secret.replace(/\s|=/g, "")].map((x) => a.indexOf(x).toString(2).padStart(5, "0")).join(""), key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))), t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac("sha1", key).update(t).digest(), o = h[19]! & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); }
export const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${page.url()} is wider than the screen`).toBeLessThanOrEqual(1);
