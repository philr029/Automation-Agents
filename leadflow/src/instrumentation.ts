/**
 * Server start-up. In development and demo mode this seeds the labelled mock deployment and runs the scheduler
 * in-process. In production the scheduler runs in-process on a single always-on instance
 * (LEADFLOW_INPROCESS_WORKER=true) or is driven externally through POST /api/internal/tick.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // A deployment that has not been given its settings yet serves the set-up page (see proxy.ts) instead of crashing.
  const missing = (await import("@/lib/setup")).missingSettings();
  if (missing.length) { console.error(`[leadflow] not started: missing settings ${missing.join(", ")}`); return; }
  const { env } = await import("@/lib/env");
  void env.authMode; void env.sessionSecret; // fail fast on unsafe production configuration
  const { getDb } = await import("@/db/client");
  const { tick, drain } = await import("@/jobs/runner");
  const db = await getDb();
  if (!env.isProd && process.env.LEADFLOW_SEED_MOCK !== "false") {
    const { seedMock } = await import("@/mock/seed");
    if (await seedMock(db)) console.log("[leadflow] seeded MOCK sources and synthetic data");
  }
  // Built-in agents, workflow templates and the regression pack (idempotent; no customer data).
  await (await import("@/modules/seed")).ensureSuite(db);
  // Demo: do the first collection and reconciliation before serving, so every screen has synthetic data on a cold start.
  if (env.isDemo) { try { await tick(db); await drain(db, 200); } catch (e) { console.error("[leadflow] demo warm-up error:", (e as Error).message); } }
  const inProcess = process.env.LEADFLOW_INPROCESS_WORKER ?? (env.isProd ? "false" : "true");
  if (inProcess !== "true") return;
  let busy = false;
  const loop = async () => {
    if (busy) return;
    busy = true;
    try { await tick(db); await drain(db, 25); } catch (e) { console.error("[leadflow] worker loop error:", (e as Error).message); } finally { busy = false; }
  };
  setTimeout(loop, 1500);
  setInterval(loop, 30_000).unref();
}
