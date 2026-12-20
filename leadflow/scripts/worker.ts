/**
 * Stand-alone background worker (alternative to the in-process loop and to POST /api/internal/tick).
 * Run as its own always-on process or container next to the web app: `npm run worker`.
 * Several workers may run at once: jobs are claimed with FOR UPDATE SKIP LOCKED.
 */
import { getDb } from "@/db/client";
import { drain, tick } from "@/jobs/runner";

const INTERVAL_MS = Math.max(10, Number(process.env.WORKER_INTERVAL_SECONDS ?? 30)) * 1000;
let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { stopping = true; });

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required: the embedded development database cannot be shared between processes");
  const db = await getDb();
  console.log(`[leadflow-worker] started; interval ${INTERVAL_MS / 1000}s`);
  while (!stopping) {
    try { await tick(db); const n = await drain(db, 50); if (n) console.log(`[leadflow-worker] ran ${n} job(s)`); }
    catch (e) { console.error("[leadflow-worker] loop error:", (e as Error).message); }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
  console.log("[leadflow-worker] stopped");
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
