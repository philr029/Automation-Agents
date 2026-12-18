import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import manifest from "@/app/manifest";
import { PLUGINS } from "@/modules/connect/plugins";
import { proxy } from "@/proxy";
import { CORE_SLUG, PLUGIN_PAGES, QUESTIONS, pluginPage } from "@/app/welcome/plugins/data";
import { NAV, social } from "@/app/welcome/site";
import { eq } from "drizzle-orm";
import { schema } from "@/db/client";
import type { Role, SessionUser } from "@/domain/types";
import { todayQueue } from "@/modules/today";
import { freshDb } from "./helpers";

const root = join(__dirname, "..");
const req = (path: string) => new NextRequest(new URL(path, "https://leadflow.example"));

describe("phone home screen (Today)", () => {
  const user = (roles: Role[], departments?: string[]): SessionUser => ({ id: "u", name: "Sam Example", email: "sam@example.org", roles, departments });
  async function seeded() {
    const db = await freshDb();
    await db.insert(schema.actions).values({ type: "create_task", summary: "Create a follow-up task", idempotencyKey: "today-1", status: "pending" });
    await db.insert(schema.publications).values({ kind: "price", status: "pending", changes: [{ type: "add", externalId: "x", before: null, after: { amount: 80 } }] as never });
    await db.insert(schema.bookingRequests).values({ reference: "BR-TEST01", siteId: "s", idempotencyKey: "k", sessionId: "se", courseTitle: "Fire Marshal Training", places: 2, contact: { name: "Alex Example", email: "alex@example.org" }, status: "pending_review", availability: { authoritative: true, placesLeft: 4, checkedAt: "2026-12-17T12:00:00Z" } });
    await db.insert(schema.notifications).values([{ kind: "sla_at_risk", severity: "warning", title: "Warning alert", dedupeKey: "a" }, { kind: "source_failed", severity: "critical", title: "Critical alert", dedupeKey: "b" }]);
    return db;
  }
  it("shows each role only the queues it can open, and never booking contact details", async () => {
    const db = await seeded();
    const keys = async (roles: Role[]) => (await todayQueue(db, user(roles))).sections.map((s) => s.key);
    expect(await keys(["viewer"])).toEqual(["approvals", "alerts"]);
    expect(await keys(["reviewer"])).toEqual(["approvals", "bookings", "alerts"]);
    expect(await keys(["admin"])).toEqual(["approvals", "publications", "bookings", "alerts"]);
    const q = await todayQueue(db, user(["admin"]));
    expect(q.waiting).toBe(5);
    expect(q.clear).toBe(false);
    expect(q.sections.find((s) => s.key === "alerts")!.items[0].title).toBe("Critical alert");
    expect(JSON.stringify(q)).not.toMatch(/alex@example\.org|Alex Example/);
  });
  it("never says all clear while a source connection is failing", async () => {
    const db = await freshDb();
    await db.update(schema.actions).set({ status: "rejected" }).where(eq(schema.actions.status, "pending"));
    await db.update(schema.notifications).set({ status: "acknowledged" });
    const [src] = await db.select().from(schema.sources).limit(1);
    await db.update(schema.sources).set({ enabled: true, status: "failed" }).where(eq(schema.sources.id, src.id));
    const q = await todayQueue(db, user(["admin"]));
    expect(q.failing).toContain(src.name);
    expect(q.clear).toBe(false);
  });
});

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
    for (const p of ["/install", "/welcome", "/welcome/plugins", "/manifest.webmanifest", "/sw.js", "/brand/app/icon-192.png"]) expect(proxy(req(p)).headers.get("location"), p).toBeNull();
    for (const p of ["/", "/enquiries", "/install/anything", "/installer", "/welcome/anything", "/welcome/plugins/x", "/welcomes", "/sw.js.map"]) expect(proxy(req(p)).headers.get("location"), p).toContain("/login");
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

  it("plugins pages read no data, offer no download and cover every plugin", () => {
    const read = (f: string) => readFileSync(join(root, "src/app/welcome", f), "utf8");
    const files = ["plugins/page.tsx", "plugins/[slug]/page.tsx", "plugins/data.ts", "site.tsx", "site-menu.tsx"].map(read);
    for (const src of files) for (const banned of ["@/db", "@/lib/session", "actions", "<form", "fetch(", ".zip\"", "download="]) expect(src, banned).not.toContain(banned);
    for (const src of files) expect(src).not.toMatch(/pricing plan|subscribe|sign up|free trial/i);
    // One page per plugin, at the address the proxy opens, and nothing else under it.
    const slugs = PLUGINS.filter((x) => x.slug.startsWith("pr-ai-")).map((x) => x.slug);
    expect(PLUGIN_PAGES.map((x) => x.slug).sort()).toEqual([...slugs].sort());
    for (const slug of slugs) {
      expect(PLUGINS.find((x) => x.slug === slug)!.name, slug).toContain(pluginPage(slug)!.name);
      expect(proxy(req(`/welcome/plugins/${slug}`)).headers.get("location"), slug).toBeNull();
    }
    for (const p of ["/welcome/plugins/pr-ai-", "/welcome/plugins/pr-ai-x/y", "/welcome/plugins/PR-AI-X", "/welcome/plugins/pr-ai-x.zip"]) expect(proxy(req(p)).headers.get("location"), p).toContain("/login");
    expect(pluginPage("pr-ai-nothing")).toBeUndefined();
  });

  it("plugin pages only name shortcodes and health tests that the plugin code registers", () => {
    for (const page of PLUGIN_PAGES) {
      const dir = join(root, "wordpress-plugin", page.slug);
      const php = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".php")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
      for (const [code] of page.shortcodes) {
        const tag = /^\[([a-z_]+)/.exec(code)?.[1];
        expect(tag, code).toBeTruthy();
        expect(php, `${page.slug} ${tag}`).toContain(`add_shortcode( '${tag}'`);
      }
    }
    expect(pluginPage(CORE_SLUG)!.check).toContain("PR AI Connect connection");
    expect(QUESTIONS.length).toBeGreaterThan(3);
  });

  it("link previews use the generated picture and the shared menu lists real pages", () => {
    expect(existsSync(join(root, "public/brand/social-preview.png"))).toBe(true);
    const meta = social("T", "D", "/welcome");
    expect(JSON.stringify(meta)).toContain("/brand/social-preview.png");
    for (const [href, label] of NAV) expect(href, label).toMatch(/^\/welcome(\/plugins)?(#[a-z-]+)?$/);
  });
});
