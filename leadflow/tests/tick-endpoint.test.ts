import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb } from "./helpers";

const ran = vi.hoisted(() => ({ tick: 0 }));
vi.mock("@/jobs/runner", () => ({ tick: async () => { ran.tick++; }, drain: async () => 0 }));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<typeof import("@/db/client")>()), getDb: async () => freshDb() }));

import { GET, POST } from "@/app/api/internal/tick/route";

const WORKER = "worker-secret-with-enough-length";
const CRON = "cron-secret-with-enough-length-1";
let n = 0;
/** A fresh address per request, so the endpoint's rate limit does not blur the cases. */
const call = (method: "GET" | "POST", token?: string) => {
  const headers: Record<string, string> = { "x-forwarded-for": `203.0.113.${++n}` };
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  const req = new Request("https://connect.example/api/internal/tick", { method, headers });
  return method === "GET" ? GET(req) : POST(req);
};

describe("scheduler endpoint", () => {
  beforeEach(() => { ran.tick = 0; process.env.WORKER_SECRET = WORKER; process.env.CRON_SECRET = CRON; });
  afterEach(() => { delete process.env.WORKER_SECRET; delete process.env.CRON_SECRET; });

  it("does nothing without a valid secret", async () => {
    for (const method of ["GET", "POST"] as const) {
      expect((await call(method)).status).toBe(401);
      expect((await call(method, "")).status).toBe(401);
      expect((await call(method, "wrong-secret-of-a-plausible-length")).status).toBe(401);
    }
    expect(ran.tick).toBe(0);
  });

  it("runs on GET with the scheduler secret or the worker secret, and on POST with the worker secret only", async () => {
    expect((await call("GET", CRON)).status).toBe(200);
    expect((await call("GET", WORKER)).status).toBe(200);
    expect((await call("POST", WORKER)).status).toBe(200);
    expect(ran.tick).toBe(3);
    expect((await call("POST", CRON)).status).toBe(401);
    expect(ran.tick).toBe(3);
  });

  it("refuses short or missing secrets, even when the caller sends the same value", async () => {
    process.env.CRON_SECRET = "short";
    expect((await call("GET", "short")).status).toBe(401);
    delete process.env.CRON_SECRET; delete process.env.WORKER_SECRET;
    expect((await call("GET", "")).status).toBe(401);
    expect((await call("POST", "")).status).toBe(401);
    expect(ran.tick).toBe(0);
  });

  it("is the path the Vercel schedule points at", () => {
    const config = JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    // Once a day: the most Vercel's free plan accepts. The five-minute timer is .github/workflows/connect-scheduler.yml.
    expect(config.crons).toEqual([{ path: "/api/internal/tick", schedule: "0 5 * * *" }]);
    const workflow = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "connect-scheduler.yml"), "utf8");
    expect(workflow).toContain("*/5 * * * *");
    expect(workflow).toContain("/api/internal/tick");
    expect(workflow).not.toMatch(/Bearer [A-Za-z0-9+/=_-]{16,}/); // the secret comes from repository secrets, never the file
  });
});

describe("a hosted deployment with no settings", () => {
  const keys = ["LEADFLOW_ENV", "VERCEL", "DATABASE_URL", "APP_BASE_URL", "SESSION_SECRET", "LEADFLOW_ENCRYPTION_KEY", "ENTRA_TENANT_ID", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET"];
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => { for (const k of keys) saved[k] = process.env[k]; });
  afterEach(() => { for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } vi.resetModules(); });

  it("is treated as production on a public host, so the development sign-in is never served there", async () => {
    for (const k of keys) delete process.env[k];
    process.env.VERCEL = "1";
    vi.resetModules();
    const { missingSettings } = await import("@/lib/setup");
    expect(process.env.LEADFLOW_ENV).toBe("production");
    expect(missingSettings()).toEqual(["DATABASE_URL", "APP_BASE_URL", "SESSION_SECRET", "LEADFLOW_ENCRYPTION_KEY", "ENTRA_TENANT_ID", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET"]);
    const { env } = await import("@/lib/env");
    expect(env.authMode).toBe("entra");
  });

  it("serves only the set-up page, the product page and brand files until the settings exist", async () => {
    for (const k of keys) delete process.env[k];
    process.env.LEADFLOW_ENV = "production";
    vi.resetModules();
    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    const go = (path: string, cookie = false) => proxy(new NextRequest(new URL(path, "https://connect.example"), cookie ? { headers: { cookie: "lf_session=x" } } : undefined));
    for (const path of ["/", "/login", "/today", "/install"]) expect(go(path).headers.get("x-middleware-rewrite")).toBe("https://connect.example/setup");
    expect(go("/", true).headers.get("x-middleware-rewrite")).toBe("https://connect.example/setup");
    for (const path of ["/api/health", "/api/internal/tick", "/api/connect/v1/forms"]) expect(go(path).status).toBe(503);
    for (const path of ["/welcome", "/setup", "/brand/pr-ai-mark.svg"]) expect(go(path).headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("is out of the way once every setting is present, and outside production", async () => {
    for (const k of keys) delete process.env[k];
    vi.resetModules();
    expect((await import("@/lib/setup")).missingSettings()).toEqual([]);
    Object.assign(process.env, { LEADFLOW_ENV: "production", DATABASE_URL: "postgres://x", APP_BASE_URL: "https://connect.example", SESSION_SECRET: "s".repeat(32), LEADFLOW_ENCRYPTION_KEY: "k", ENTRA_TENANT_ID: "t", ENTRA_CLIENT_ID: "c", ENTRA_CLIENT_SECRET: "s" });
    expect((await import("@/lib/setup")).missingSettings()).toEqual([]);
  });
});
