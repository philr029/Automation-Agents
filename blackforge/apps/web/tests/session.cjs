/* Signs in through the real login form and keeps the session between runs. Used by the e2e suite and by hand. */
const { chromium } = require("playwright-core"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const LOCAL = process.env.BF_LOCAL_DIR || path.resolve(__dirname, "../../../.local");
const BASE = process.env.BF_E2E_URL || "http://localhost:3000";
const b32 = (s) => { let b = ""; for (const c of s.replace(/=+$/, "")) b += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"); return Buffer.from(b.match(/.{8}/g).map((x) => parseInt(x, 2))); };
function totp(secret, t = Date.now()) { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(t / 30000))); const h = crypto.createHmac("sha1", b32(secret)).update(m).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); }
async function signIn(page, email, password, secretFile) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(email); await page.getByRole("textbox", { name: "Password" }).fill(password); await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Six-digit code").waitFor();
  const key = page.locator("code.data"); let secret;
  if (await key.count()) { secret = (await key.innerText()).replace(/\s/g, ""); fs.writeFileSync(secretFile, secret, { mode: 0o600 }); } else secret = fs.readFileSync(secretFile, "utf8");
  await page.getByLabel("Six-digit code").fill(totp(secret)); await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
}
/** open({ user, viewport, theme }) returns { page, context, errors, close }. Always call close(): it stores the renewed session. */
async function open({ user = process.env.BF_USER || "owner", viewport = { width: 1440, height: 900 }, theme, ...rest } = {}) {
  const dir = path.join(LOCAL, "sessions"); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const state = path.join(dir, `${user}.json`), browser = await chromium.launch(process.env.BF_CHROMIUM ? { executablePath: process.env.BF_CHROMIUM } : {});
  const context = await browser.newContext({ viewport, ...rest, storageState: fs.existsSync(state) ? state : undefined }), page = await context.newPage(), errors = [];
  if (theme) await context.addInitScript((t) => localStorage.setItem("bf-theme", t), theme);
  page.on("console", (m) => m.type() === "error" && errors.push(m.text())); page.on("pageerror", (e) => errors.push(`page: ${e.message}`));
  await page.goto(BASE); await page.waitForLoadState("domcontentloaded");
  if (page.url().includes("/login")) await signIn(page, `${user}@blackforge.test`, fs.readFileSync(path.join(LOCAL, "dev-owner-password"), "utf8").trim(), path.join(dir, `${user}.totp`));
  return { browser, context, page, errors, base: BASE, close: async () => { await context.storageState({ path: state }); await browser.close(); } };
}
module.exports = { open, signIn, totp, BASE, LOCAL };
