import { inArray } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import type { CrmLead, CrmOwner, CrmTask } from "@/domain/types";
import { getSettings } from "@/lib/store";

export const TASK_ISSUES = {
  lead_without_task: "Lead without a task",
  overdue: "Overdue task",
  inappropriate_owner: "Task without an appropriate owner",
  duplicate: "Duplicate task",
  incorrect_category: "Incorrect task category",
  completed_needs_follow_up: "Completed task, lead still open",
  no_regarding: "Task not linked to a CRM record",
} as const;
export type TaskIssue = { kind: keyof typeof TASK_ISSUES; detail: string; taskId?: string; leadId?: string; subject?: string; owner?: string; due?: string };

/** Dynamics task monitoring over the latest CRM snapshot. Read-only; produces findings, not changes. */
export async function monitorTasks(db: Db, now = new Date()): Promise<TaskIssue[]> {
  const st = await getSettings(db);
  const rows = await db.select().from(schema.crmRecords).where(inArray(schema.crmRecords.entity, ["task", "lead", "owner"]));
  const tasks = rows.filter((r) => r.entity === "task").map((r) => r.data as unknown as CrmTask);
  const leads = rows.filter((r) => r.entity === "lead").map((r) => r.data as unknown as CrmLead);
  const owners = new Map(rows.filter((r) => r.entity === "owner").map((r) => [r.id, r.data as unknown as CrmOwner]));
  const name = (id?: string) => (id ? owners.get(id)?.name ?? id : "nobody");
  const out: TaskIssue[] = [];
  const byRegarding = new Map<string, CrmTask[]>();
  for (const t of tasks) if (t.regardingId) byRegarding.set(t.regardingId, [...(byRegarding.get(t.regardingId) ?? []), t]);
  const grace = st.matching.taskGraceMinutes * 60_000;

  for (const l of leads) {
    if (l.state !== "open") continue;
    const ts = (byRegarding.get(l.id) ?? []).filter((t) => t.state !== "canceled");
    if (!ts.length && now.getTime() - new Date(l.createdOn).getTime() > grace)
      out.push({ kind: "lead_without_task", leadId: l.id, detail: `${l.fullName ?? "(no name)"} — lead created ${l.createdOn.slice(0, 10)}, no task`, owner: name(l.ownerId) });
    const open = ts.filter((t) => t.state === "open");
    const lastDone = ts.filter((t) => t.state === "completed").map((t) => new Date(t.completedOn ?? t.createdOn).getTime()).sort((a, b) => b - a)[0];
    if (ts.length && !open.length && lastDone && now.getTime() - lastDone > st.tasks.completedNoFollowUpDays * 86400_000)
      out.push({ kind: "completed_needs_follow_up", leadId: l.id, detail: `${l.fullName ?? "(no name)"} — all tasks completed over ${st.tasks.completedNoFollowUpDays} days ago but the lead is still open`, owner: name(l.ownerId) });
  }
  for (const t of tasks) {
    if (t.state !== "open") continue;
    const base = { taskId: t.id, subject: t.subject, owner: name(t.ownerId), due: t.scheduledEnd };
    if (t.scheduledEnd && new Date(t.scheduledEnd) < now) out.push({ ...base, kind: "overdue", detail: `Due ${t.scheduledEnd.slice(0, 10)}, still open` });
    const o = t.ownerId ? owners.get(t.ownerId) : undefined;
    if (!t.ownerId || o?.disabled || st.tasks.inappropriateOwnerIds.includes(t.ownerId) || st.crm.unassignedOwnerIds.includes(t.ownerId))
      out.push({ ...base, kind: "inappropriate_owner", detail: o?.disabled ? `Owned by ${o.name}, whose account is disabled` : `Owned by ${name(t.ownerId)}` });
    if (!t.regardingId) out.push({ ...base, kind: "no_regarding", detail: "No Regarding record, so it cannot be traced to a lead, contact or account" });
    if (st.tasks.allowedCategories.length && !st.tasks.allowedCategories.includes(t.category ?? ""))
      out.push({ ...base, kind: "incorrect_category", detail: `Category “${t.category ?? "(none)"}” is not one of: ${st.tasks.allowedCategories.join(", ")}` });
  }
  for (const [regarding, ts] of byRegarding) {
    const seen = new Map<string, CrmTask>();
    for (const t of ts.filter((x) => x.state === "open").sort((a, b) => a.createdOn.localeCompare(b.createdOn))) {
      const k = (t.subject ?? "").trim().toLowerCase();
      if (seen.has(k)) out.push({ kind: "duplicate", taskId: t.id, leadId: regarding, subject: t.subject, owner: name(t.ownerId), due: t.scheduledEnd, detail: `Same subject as an earlier open task on the same record (${seen.get(k)!.id.slice(-6)})` });
      else seen.set(k, t);
    }
  }
  return out;
}
