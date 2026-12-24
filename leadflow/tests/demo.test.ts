import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "@/db/client";
import { env } from "@/lib/env";
import { assertOutboundAllowed, netFetch } from "@/lib/http";
import { isDemo, missingSettings } from "@/lib/setup";

/** Demo mode (CLAUDE.md rule 41): one setting, synthetic data only, nothing leaves the deployment. */
describe("demo mode", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.LEADFLOW_ENV = "demo";
    process.env.VERCEL = "1";
    process.env.DATABASE_URL = "postgres://nobody:x@db.invalid:5432/x";
    process.env.AUTH_MODE = "entra";
    process.env.DYNAMICS_WRITE_ENABLED = "true";
  });
  afterEach(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });

  it("is chosen only by its own setting, never by a missing one", () => {
    expect(isDemo()).toBe(true);
    // An unset value on a public host is turned into "production" when setup.ts loads, never into demo.
    process.env.LEADFLOW_ENV = "production";
    expect(isDemo()).toBe(false);
    expect(missingSettings().length).toBeGreaterThan(0);
  });

  it("needs no settings, signs in with the role picker and never writes to Dynamics", () => {
    expect(missingSettings()).toEqual([]);
    expect(env.authMode).toBe("dev");
    expect(env.dynamicsWriteEnabled).toBe(false);
  });

  it("ignores the configured database and uses a throwaway one in memory", async () => {
    const db = await createDb();
    expect(await db.query.sources.findMany()).toEqual([]);
  });

  it("refuses every outbound request", async () => {
    expect(() => assertOutboundAllowed()).toThrow(/demo mode/);
    expect(() => netFetch("https://example.org")).toThrow(/demo mode/);
    process.env.LEADFLOW_ENV = "test";
    expect(() => assertOutboundAllowed()).not.toThrow();
  });

  it("no code reaches the network except through the guarded fetch", () => {
    const src = join(__dirname, "..", "src");
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    const bare = files.filter((f) => f !== join("lib", "http.ts") && /(^|[^.\w])fetch\(|= fetch\b|\?\? fetch\b/.test(readFileSync(join(src, f), "utf8")));
    expect(bare).toEqual([]);
  });
});
