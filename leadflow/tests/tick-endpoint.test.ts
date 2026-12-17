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
