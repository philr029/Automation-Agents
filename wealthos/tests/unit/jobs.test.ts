import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoStore, resetDemoData } from "@/lib/data/demo-store";
import { getJob, isoWeek, JOBS } from "@/lib/jobs/registry";
import { runJob } from "@/lib/jobs/runner";

const NOW = new Date("2026-12-16T05:10:00Z");

describe("job registry", () => {
  it("covers the eight scheduled jobs with distinct keys and schedules", () => {
    expect(JOBS).toHaveLength(8);
    expect(new Set(JOBS.map((j) => j.key)).size).toBe(8);
    for (const j of JOBS) expect(j.cron.split(" ")).toHaveLength(5);
  });

  it("computes ISO weeks across year boundaries", () => {
    expect(isoWeek(new Date("2026-12-16T00:00:00Z"))).toBe("2026-W51");
    expect(isoWeek(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53");
    expect(isoWeek(new Date("2024-12-30T00:00:00Z"))).toBe("2025-W01");
  });
});

describe("job runner", () => {
  let store: DemoStore;
  beforeEach(() => {
    resetDemoData();
    store = new DemoStore();
    vi.restoreAllMocks();
  });

  it("runs every job successfully against the demonstration data", async () => {
    for (const job of JOBS) {
      const res = await runJob(store, job.key, "schedule", NOW, 0);
      expect(res.status, job.key).toBe("succeeded");
    }
    const runs = await store.list("job_runs");
    expect(runs).toHaveLength(8);
    expect(runs.every((r) => r.status === "succeeded" && r.finished_at)).toBe(true);
  });

  it("does not run the same period twice", async () => {
    expect((await runJob(store, "daily_dashboard", "schedule", NOW, 0)).status).toBe("succeeded");
    const again = await runJob(store, "daily_dashboard", "schedule", new Date(NOW.getTime() + 60_000), 0);
    expect(again.status).toBe("skipped");
    expect(await store.list("job_runs", { where: { job_key: "daily_dashboard" } })).toHaveLength(1);
    // The next day is a new period.
    expect((await runJob(store, "daily_dashboard", "schedule", new Date("2026-12-17T05:10:00Z"), 0)).status).toBe("succeeded");
  });

  it("retries a failing job and succeeds on a later attempt", async () => {
    const job = getJob("health_check")!;
    const spy = vi.spyOn(job, "run").mockRejectedValueOnce(new Error("blip")).mockResolvedValueOnce("ok after retry");
    const res = await runJob(store, "health_check", "schedule", NOW, 0);
    expect(res).toMatchObject({ status: "succeeded", attempts: 2 });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("gives up after three attempts, logs the failure and notifies once", async () => {
    vi.spyOn(getJob("health_check")!, "run").mockRejectedValue(new Error("store offline"));
    const res = await runJob(store, "health_check", "schedule", NOW, 0);
    expect(res).toMatchObject({ status: "failed", attempts: 3, error: "store offline" });
    const run = (await store.list("job_runs", { where: { job_key: "health_check" } }))[0];
    expect(run).toMatchObject({ status: "failed", attempts: 3, error: "store offline" });
    const failed = (await store.list("notifications")).filter((n) => n.kind === "job_failed");
    expect(failed).toHaveLength(1);
    // A redelivery for the same period neither reruns nor notifies again.
    expect((await runJob(store, "health_check", "schedule", NOW, 0)).status).toBe("skipped");
    expect((await store.list("notifications")).filter((n) => n.kind === "job_failed")).toHaveLength(1);
  });

  it("skips disabled jobs on schedule but still allows a manual run", async () => {
    await store.insert("job_settings", { job_key: "goal_review", enabled: false });
    expect(await runJob(store, "goal_review", "schedule", NOW, 0)).toMatchObject({ status: "skipped" });
    expect((await runJob(store, "goal_review", "manual", NOW, 0)).status).toBe("succeeded");
  });

  it("rejects unknown jobs", async () => {
    expect(await runJob(store, "transfer_money", "manual", NOW, 0)).toMatchObject({ status: "skipped" });
  });
});
