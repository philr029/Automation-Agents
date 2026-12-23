import "server-only";
import { DuplicateError, type Store } from "../data/store";
import { env } from "../env";
import { getJob, notify, type JobDef } from "./registry";

export type RunOutcome =
  | { status: "succeeded"; log: string; attempts: number }
  | { status: "failed"; error: string; attempts: number }
  | { status: "skipped"; reason: string };

const MAX_ATTEMPTS = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clean = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

export async function isEnabled(store: Store, jobKey: string): Promise<boolean> {
  const row = (await store.list("job_settings", { where: { job_key: jobKey }, limit: 1 }))[0];
  return row ? row.enabled : true;
}

/**
 * Runs one job for one user with:
 *  - duplicate protection: a unique (user, job, period) row is claimed first,
 *    so a second scheduler delivery for the same period does nothing;
 *  - retries: up to three attempts with a short backoff, and a later delivery
 *    may resume a run that failed;
 *  - an execution log row for every run;
 *  - a failure notification in the app and, if configured, to a webhook.
 */
export async function runJob(store: Store, jobKey: string, trigger: "schedule" | "manual", now: Date = new Date(), backoffMs = 400): Promise<RunOutcome> {
  const job = getJob(jobKey);
  if (!job) return { status: "skipped", reason: "Unknown job" };
  if (trigger === "schedule" && !(await isEnabled(store, jobKey))) return { status: "skipped", reason: "Disabled in Automations" };

  // Manual runs get their own period so they never block, or are blocked by, the schedule.
  const period = trigger === "manual" ? `manual-${now.toISOString()}` : job.periodKey(now);
  let runId: string;
  let attempts = 0;
  try {
    runId = (await store.insert("job_runs", { job_key: jobKey, period_key: period, status: "running", attempts: 0, trigger, started_at: now.toISOString() })).id;
  } catch (e) {
    if (!(e instanceof DuplicateError)) throw e;
    const existing = (await store.list("job_runs", { where: { job_key: jobKey, period_key: period }, limit: 1 }))[0];
    if (!existing) return { status: "skipped", reason: "Already claimed" };
    if (existing.status === "succeeded") return { status: "skipped", reason: `Already ran for ${period}` };
    if (existing.status === "running" && now.getTime() - new Date(existing.started_at).getTime() < 15 * 60_000) return { status: "skipped", reason: "A run for this period is in progress" };
    if (existing.attempts >= MAX_ATTEMPTS) return { status: "skipped", reason: `Failed ${existing.attempts} times for ${period}; not retrying` };
    runId = existing.id;
    attempts = existing.attempts;
    await store.update("job_runs", runId, { status: "running" });
  }

  let lastError = "";
  while (attempts < MAX_ATTEMPTS) {
    attempts++;
    try {
      const log = await job.run(store, now);
      await store.update("job_runs", runId, { status: "succeeded", attempts, finished_at: new Date().toISOString(), log: log.slice(0, 8000), error: "" });
      return { status: "succeeded", log, attempts };
    } catch (e) {
      lastError = clean(e);
      await store.update("job_runs", runId, { attempts, error: lastError }).catch(() => {});
      if (attempts < MAX_ATTEMPTS) await sleep(backoffMs * 2 ** (attempts - 1));
    }
  }
  await store.update("job_runs", runId, { status: "failed", attempts, finished_at: new Date().toISOString(), error: lastError }).catch(() => {});
  await reportFailure(store, job, period, lastError);
  return { status: "failed", error: lastError, attempts };
}

async function reportFailure(store: Store, job: JobDef, period: string, error: string) {
  await notify(store, { kind: "job_failed", title: `${job.name} failed`, body: `It was tried ${MAX_ATTEMPTS} times. Last error: ${error}`, href: "/automations", dedupe_key: `job_failed:${job.key}:${period}` }).catch(() => {});
  const url = env.notifyWebhookUrl();
  if (!url) return;
  try {
    // Deliberately minimal: the job name and period only, never financial data.
    await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: "wealthos", event: "job_failed", job: job.key, period }), signal: AbortSignal.timeout(8000) });
  } catch {
    // The in-app notification is the record; a webhook outage must not fail the request.
  }
}
