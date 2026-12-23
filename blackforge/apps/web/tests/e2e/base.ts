import { test as base, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import session from "../session.cjs";
const { LOCAL } = session as { LOCAL: string };
export const state = path.join(LOCAL, "sessions/owner.json");
/** Signed in as the owner. Any console error or uncaught exception fails the test. */
export const test = base.extend<{ quiet: string[] }>({
  storageState: state,
  quiet: [async ({ page }, use) => { const e: string[] = []; page.on("console", (m) => m.type() === "error" && e.push(m.text())); page.on("pageerror", (x) => e.push(x.message)); await use(e); expect(e, "console errors").toEqual([]); }, { auto: true }],
});
export const password = () => fs.readFileSync(path.join(LOCAL, "dev-owner-password"), "utf8").trim();
export { expect };
/** Calls the API as the page does. */
export const call = (page: import("@playwright/test").Page, p: string, method = "GET", body?: unknown) => page.evaluate(async ([p, method, body]) => { const r = await fetch(`/api/bf${p}`, { method: method as string, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); if (!r.ok) throw new Error(`${p} ${r.status}`); return r.status === 204 ? null : r.json(); }, [p, method, body] as const);
