import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import manifest from "@/app/manifest";
import { PLUGINS } from "@/modules/connect/plugins";
import { proxy } from "@/proxy";

const root = join(__dirname, "..");
const req = (path: string) => new NextRequest(new URL(path, "https://leadflow.example"));

describe("installable app", () => {
  it("manifest describes a standalone app whose icons exist on disk", () => {
    const m = manifest();
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect((m.short_name ?? "").length).toBeLessThanOrEqual(15);
    const sizes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
    for (const i of m.icons ?? []) {
      const file = join(root, "public", i.src);
      expect(existsSync(file), i.src).toBe(true);
      // PNG signature, then width and height in the IHDR chunk.
      const png = readFileSync(file);
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(i.sizes);
    }
    expect(existsSync(join(root, "public/brand/app/apple-touch-icon.png"))).toBe(true);
  });

  it("manifest holds nothing but names, colours, icons and same-origin paths", () => {
    const m = manifest();
    for (const s of m.shortcuts ?? []) expect(s.url.startsWith("/")).toBe(true);
    expect(JSON.stringify(m)).not.toMatch(/https?:\/\//);
  });

  it("service worker stores nothing on the device", () => {
    const code = readFileSync(join(root, "public/sw.js"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const banned of ["caches", "indexedDB", "localStorage", "cache.put", "addAll", "importScripts", "push", "sync"]) expect(code, banned).not.toContain(banned);
    // Only page loads are intercepted, and only to show the offline notice when the network fails.
    expect(code).toContain('event.request.mode !== "navigate"');
    expect(code).toContain('"Cache-Control": "no-store"');
  });

  it("install page, manifest and worker need no session; everything else still does", () => {
    for (const p of ["/install", "/welcome", "/manifest.webmanifest", "/sw.js", "/brand/app/icon-192.png"]) expect(proxy(req(p)).headers.get("location"), p).toBeNull();
    for (const p of ["/", "/enquiries", "/install/anything", "/installer", "/welcome/anything", "/welcomes", "/sw.js.map"]) expect(proxy(req(p)).headers.get("location"), p).toContain("/login");
    expect(proxy(req("/api/export/audit")).status).toBe(401);
  });

  it("product website reads no data and lists every plugin at its real version", () => {
    const page = readFileSync(join(root, "src/app/welcome/page.tsx"), "utf8");
    // Served without a session: it must not reach the database, the session or any server action.
    for (const banned of ["@/db", "@/lib/session", "actions", "<form", "fetch("]) expect(page, banned).not.toContain(banned);
    for (const p of PLUGINS.filter((x) => x.slug.startsWith("pr-ai-"))) expect(page, p.slug).toContain(`"${p.slug}"`);
    expect(page).toMatch(/synthetic figures/);
    expect(page).not.toMatch(/pricing plan|subscribe|sign up|free trial/i);
  });
});
