// Renders public/brand/mark.svg to the PNG icons the PWA manifest and browsers need.
// Usage: npm run icons   (requires Playwright's Chromium, already a dev dependency)
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const svg = readFileSync(path.join(root, "brand", "mark.svg"), "utf8");
const targets = [
  { file: "icons/icon-192.png", size: 192, pad: 0 },
  { file: "icons/icon-512.png", size: 512, pad: 0 },
  { file: "icons/icon-maskable-512.png", size: 512, pad: 0.1 },
  { file: "icons/apple-touch-icon.png", size: 180, pad: 0 },
  { file: "icons/favicon-32.png", size: 32, pad: 0 },
];
const browser = await chromium.launch();
for (const t of targets) {
  const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
  const inner = Math.round(t.size * (1 - t.pad * 2));
  await page.setContent(
    `<body style="margin:0;background:#1d1d1f;display:grid;place-items:center;width:${t.size}px;height:${t.size}px"><div style="width:${inner}px;height:${inner}px">${svg.replace("<svg ", '<svg style="width:100%;height:100%" ')}</div></body>`,
  );
  writeFileSync(path.join(root, t.file), await page.screenshot({ type: "png" }));
  await page.close();
  console.log("wrote", t.file);
}
await browser.close();
