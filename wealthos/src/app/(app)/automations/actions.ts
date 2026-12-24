"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/actions";
import { getJob } from "@/lib/jobs/registry";
import { runJob } from "@/lib/jobs/runner";
import { limit } from "@/lib/security/rate-limit";
import { requireContextOrThrow } from "@/lib/session";

async function context() {
  try {
    const ctx = await requireContextOrThrow();
    return limit("mutation", ctx.store.userId).allowed ? ctx : null;
  } catch {
    return null;
  }
}

export async function runJobNow(jobKey: string): Promise<ActionResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: "Not available right now. Sign in again or wait a moment." };
  if (typeof jobKey !== "string" || !getJob(jobKey)) return { ok: false, error: "Unknown job." };
  try {
    const res = await runJob(ctx.store, jobKey, "manual", new Date(), 150);
    await ctx.store.insert("audit_log", { action: "run_job", entity: jobKey, detail: res.status }).catch(() => {});
    revalidatePath("/", "layout");
    if (res.status === "succeeded") return { ok: true, message: res.log };
    return { ok: false, error: res.status === "failed" ? `Failed after ${res.attempts} attempts: ${res.error}` : res.reason };
  } catch (e) {
    console.error("manual job failed", e);
    return { ok: false, error: "The job could not be started." };
  }
}

export async function setJobEnabled(jobKey: string, enabled: boolean): Promise<ActionResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: "Not available right now. Sign in again or wait a moment." };
  if (typeof jobKey !== "string" || !getJob(jobKey) || typeof enabled !== "boolean") return { ok: false, error: "Unknown job." };
  const row = (await ctx.store.list("job_settings", { where: { job_key: jobKey }, limit: 1 }))[0];
  if (row) await ctx.store.update("job_settings", row.id, { enabled });
  else await ctx.store.insert("job_settings", { job_key: jobKey, enabled });
  await ctx.store.insert("audit_log", { action: enabled ? "enable_job" : "disable_job", entity: jobKey }).catch(() => {});
  revalidatePath("/automations");
  return { ok: true, message: enabled ? "Switched on" : "Switched off" };
}
