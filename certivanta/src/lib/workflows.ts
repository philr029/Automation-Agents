import "server-only";
import { asService, type Query } from "./db";
import { addDays, fmtDate, today } from "./format";
import { brand } from "./brand";
import { eraseOrganisations } from "./erase";
import { nextId } from "./ids";
import { loadAssessment } from "./assessments";
import { buildReport, saveReport } from "./reports/data";
import { removeObject } from "./storage";
import { purgeUploads } from "./uploads";
import { sendHook } from "./webhooks";

export const triggers = {
  "evidence.expiring": "Evidence is about to expire", "finding.created": "An audit finding is raised", "training.overdue": "Training is overdue",
  "risk.critical": "A risk reaches the escalation level", "assessment.submitted": "An assessment is submitted", "renewal.approaching": "A certification renewal is approaching",
  "policy.review_due": "A policy is due for review", "incident.reported": "An incident is reported",
} as const;
export type Trigger = keyof typeof triggers;
export const steps = {
  notify_owner: "Notify the owner", notify_managers: "Notify compliance managers", create_action: "Create an action", queue_email: "Queue an email reminder", draft_report: "Draft a report", create_project: "Create a renewal preparation plan",
} as const;
export type Step = keyof typeof steps;
export type Condition = { days?: number; severity?: string };
type Event = { orgId: string; trigger: Trigger; entityId: string; dedupe: string; title: string; detail: string; href: string; ownerId?: string | null; severity?: string; due?: string | null; sourceType: string };

const notify = (q: Query, orgId: string, userId: string, title: string, body: string, href: string) => q("insert into notifications (org_id, user_id, title, body, href) values ($1,$2,$3,$4,$5)", [orgId, userId, title, body, href]);
async function runStep(q: Query, step: Step, e: Event): Promise<string> {
  const owner = e.ownerId ? (await q("select name, email, user_id from people where id = $1 and org_id = $2", [e.ownerId, e.orgId]))[0] : null;
  switch (step) {
    case "notify_owner": if (!owner?.user_id) return "No owner with a login to notify"; await notify(q, e.orgId, owner.user_id, e.title, e.detail, e.href); return `Notified ${owner.name}`;
    case "notify_managers": { const m = await q("select user_id from memberships where org_id = $1 and active and role in ('org_admin','compliance_manager')", [e.orgId]); for (const x of m) await notify(q, e.orgId, x.user_id, e.title, e.detail, e.href); return `Notified ${m.length} managers`; }
    case "create_action": { const ref = await nextId(q, e.orgId, "A"); await q("insert into actions (org_id, ref, title, detail, priority, due_date, owner_id, source_type, source_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [e.orgId, ref, e.title, e.detail, e.severity === "major" || e.severity === "critical" ? "high" : "medium", e.due ?? addDays(today(), 30), e.ownerId ?? null, e.sourceType, e.entityId]); return `Created action ${ref}`; }
    case "queue_email": if (!owner?.email) return "No email address for the owner"; await q("insert into outbox (org_id, recipient, subject, body) values ($1,$2,$3,$4)", [e.orgId, owner.email, e.title, `${e.detail}\n\nOpen ${brand.name}: ${process.env.APP_URL ?? ""}${e.href}`]); return `Queued an email to ${owner.name}`;
    case "draft_report": { const l = await loadAssessment(q, e.entityId); if (!l) return "Assessment not found"; const type = l.framework.code === "cyber-essentials" ? "cyber-essentials" : l.framework.code === "cyber-essentials-plus" ? "cyber-essentials-plus" : l.framework.kind === "iso" ? "iso-gap" : l.framework.code === "ai-maturity" ? "ai-maturity" : "ai-governance"; const r = await saveReport(q, e.orgId, null, await buildReport(q, e.orgId, type, { assessmentId: e.entityId })); return `Drafted report ${r.ref}`; }
    case "create_project": { const plan = [[-90, "Confirm renewal scope and book the certification body"], [-75, "Repeat the readiness assessment"], [-60, "Refresh evidence that will expire"], [-30, "Close remaining blockers"], [-14, "Final review with leadership"]] as const; for (const [d, t] of plan) { const due = addDays(e.due!, d); await q("insert into actions (org_id, ref, title, detail, priority, due_date, owner_id, source_type, source_id) values ($1,$2,$3,$4,'medium',$5,$6,'renewal',null)", [e.orgId, await nextId(q, e.orgId, "A"), `${t}`, e.title, due < today() ? today() : due, e.ownerId ?? null]); } return `Created ${plan.length} preparation actions`; }
  }
}
/** Runs every enabled workflow for an event. The unique dedupe key means a repeat run does nothing. */
export async function dispatch(q: Query, e: Event) {
  let ran = 0;
  for (const w of await q("select id, name, condition, steps from workflows where org_id = $1 and trigger = $2 and enabled and archived_at is null", [e.orgId, e.trigger])) {
    const c = w.condition as Condition;
    if (c.severity && e.severity && c.severity !== e.severity) continue;
    const [run] = await q("insert into workflow_runs (org_id, workflow_id, dedupe_key, summary) values ($1,$2,$3,$4) on conflict do nothing returning id", [e.orgId, w.id, e.dedupe, e.title]);
    if (!run) continue;
    const out: string[] = [];
    for (const s of w.steps as Step[]) if (s in steps) out.push(await runStep(q, s, e));
    await q("update workflow_runs set outcome = $2 where id = $1", [run.id, JSON.stringify(out)]);
    ran++;
  }
  return ran;
}
/** Called after a user's transaction commits. A workflow failure must not undo their work. */
export async function emit(kind: "findings" | "risks" | "incidents" | "assessments", id: string) {
  try {
    await asService(async (q) => {
      if (kind === "findings") { const [f] = await q("select * from findings where id = $1", [id]); if (f) await dispatch(q, { orgId: f.org_id, trigger: "finding.created", entityId: id, dedupe: id, title: `Correct finding ${f.ref}: ${f.title}`, detail: f.detail ?? "Raised in an audit.", href: `/app/findings/${id}`, ownerId: f.owner_id, severity: f.type, due: f.due_date, sourceType: "findings" }); }
      if (kind === "risks") {
        const [r] = await q("select r.*, o.risk_escalation_score from risks r join organisations o on o.id = r.org_id where r.id = $1", [id]);
        if (!r) return;
        if (r.residual_score >= r.risk_escalation_score && !r.escalated_at && !["accepted", "closed"].includes(r.status)) {
          await q("update risks set escalated_at = now() where id = $1", [id]);
          await dispatch(q, { orgId: r.org_id, trigger: "risk.critical", entityId: id, dedupe: `${id}:${new Date().toISOString()}`, title: `${r.ref} needs a decision: ${r.title}`, detail: `Residual score ${r.residual_score} of 25 is at or above your escalation level of ${r.risk_escalation_score}.`, href: `/app/risks/${id}`, ownerId: r.owner_id, severity: "critical", sourceType: "risks" });
        } else if (r.residual_score < r.risk_escalation_score && r.escalated_at) await q("update risks set escalated_at = null where id = $1", [id]);
      }
      if (kind === "incidents") { const [i] = await q("select * from incidents where id = $1", [id]); if (i) await dispatch(q, { orgId: i.org_id, trigger: "incident.reported", entityId: id, dedupe: id, title: `Incident ${i.ref}: ${i.title}`, detail: i.personal_data ? "Personal data may be involved. Decide on ICO reporting promptly." : "Reported and waiting for triage.", href: `/app/incidents/${id}`, ownerId: i.owner_id, severity: i.severity, sourceType: "incidents" }); }
      if (kind === "assessments") { const [a] = await q("select * from assessments where id = $1", [id]); if (a) await dispatch(q, { orgId: a.org_id, trigger: "assessment.submitted", entityId: id, dedupe: `${id}:${a.submitted_at?.toISOString()}`, title: `${a.title} is ready for review`, detail: `Submitted at ${a.score}% with ${a.blockers} blockers.`, href: `/app/assessments/${id}`, sourceType: "assessments" }); }
    });
    if (kind !== "assessments") { const [r] = await asService((q) => q(`select org_id, ref${kind === "risks" ? ", escalated_at > now() - interval '1 minute' as raised" : ", true as raised"} from ${kind} where id = $1`, [id])); if (r?.raised) await sendHook(r.org_id, kind === "risks" ? "risk.critical" : kind === "findings" ? "finding.recorded" : "incident.recorded", r.ref, `/app/${kind}/${id}`); }
  } catch (e) { console.error("workflow failed", kind, id, e); }
}
/** Time-based triggers. Run daily by the scheduler (POST /api/cron). Safe to run as often as you like. */
export async function runScheduled() {
  const { files, ...done } = await asService(async (q) => {
    let ran = 0; const t = today();
    const windows = (trigger: Trigger, d: number) => `(select coalesce(max((condition->>'days')::int), ${d}) from workflows w where w.org_id = x.org_id and w.trigger = '${trigger}' and w.enabled)`;
    for (const x of await q(`select x.* from evidence x where x.archived_at is null and x.status = 'current' and x.expires_on between $1::date and $1::date + ${windows("evidence.expiring", 30)}`, [t])) ran += await dispatch(q, { orgId: x.org_id, trigger: "evidence.expiring", entityId: x.id, dedupe: `${x.id}:${x.expires_on}`, title: `${x.ref} expires on ${fmtDate(x.expires_on)}: ${x.title}`, detail: "Replace this evidence so the requirements it supports stay backed.", href: `/app/evidence/${x.id}`, ownerId: x.owner_id, due: x.expires_on, sourceType: "evidence" });
    for (const x of await q("select e.*, c.title, p.name from enrolments e join courses c on c.slug = e.course_slug join people p on p.id = e.person_id where e.status <> 'completed' and e.archived_at is null and e.due_date < $1::date", [t])) ran += await dispatch(q, { orgId: x.org_id, trigger: "training.overdue", entityId: x.id, dedupe: `${x.id}:${t.slice(0, 7)}`, title: `Overdue training: ${x.title}`, detail: `${x.name} was due to finish by ${fmtDate(x.due_date)}.`, href: "/app/training", ownerId: x.person_id, sourceType: "training" });
    for (const x of await q(`select x.* from policies x where x.archived_at is null and x.status = 'published' and x.review_date <= $1::date + ${windows("policy.review_due", 30)}`, [t])) ran += await dispatch(q, { orgId: x.org_id, trigger: "policy.review_due", entityId: x.id, dedupe: `${x.id}:${x.review_date}`, title: `Review ${x.title}`, detail: `Due for review on ${fmtDate(x.review_date)}.`, href: `/app/policies/${x.id}`, ownerId: x.owner_id, due: x.review_date, sourceType: "policies" });
    for (const x of await q(`select x.* from org_frameworks x where x.renewal_date between $1::date and $1::date + ${windows("renewal.approaching", 90)}`, [t])) ran += await dispatch(q, { orgId: x.org_id, trigger: "renewal.approaching", entityId: x.org_id, dedupe: `${x.code}:${x.renewal_date}`, title: `Renewal of ${x.code} on ${fmtDate(x.renewal_date)}`, detail: "Start preparing now so nothing lapses.", href: `/app/frameworks/${x.code}`, ownerId: x.owner_id, due: x.renewal_date, sourceType: "renewal" });
    // Annual refreshers: a completed mandatory course comes round again 30 days before its due date.
    const refreshed = await q("insert into enrolments (org_id, person_id, course_slug, mandatory, due_date) select e.org_id, e.person_id, e.course_slug, true, e.refresher_due from enrolments e join people p on p.id = e.person_id and p.archived_at is null and p.status = 'active' where e.status = 'completed' and e.mandatory and e.archived_at is null and e.refresher_due <= $1::date + 30 and not exists (select 1 from enrolments n where n.person_id = e.person_id and n.course_slug = e.course_slug and n.created_at > e.created_at) on conflict do nothing returning id", [t]);
    const purged = await purge(q);
    return { workflowsRun: ran, refreshersCreated: refreshed.length, ...purged };
  });
  for (const k of files) await removeObject(k);
  return { ...done, uploadsPurged: await purgeUploads() };
}
/** Applies the retention periods set out in PRIVACY.md. */
async function purge(q: Query) {
  const leads = await q("delete from leads where delete_after < current_date and status <> 'converted' returning id");
  await q("delete from sessions where expires_at < now() - interval '30 days'"); await q("delete from auth_tokens where expires_at < now() - interval '7 days'"); await q("delete from rate_limits where window_start < now() - interval '1 day'"); await q("delete from notifications where created_at < now() - interval '180 days'");
  const logs = await q("delete from audit_log a using organisations o where o.id = a.org_id and a.at < now() - make_interval(months => o.retention_months) returning a.id");
  const due = await q("select id, name from organisations where deletion_requested_at < now() - interval '30 days'"), files = await eraseOrganisations(q, due.map((o) => o.id));
  for (const o of due) await q("insert into audit_log (actor, action, entity, entity_id) values ('Scheduled job', 'organisation.erased', 'organisations', $1)", [o.id]);
  return { files, organisationsErased: due.length, leadsPurged: leads.length, logRowsPurged: logs.length };
}
