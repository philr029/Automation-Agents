import { replayRule, ruleConflicts } from "@/automation/analysis";
import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { deleteRule, saveRule, setAutomationSwitch, setRuleFlag } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Field, Notice, PageHeader, Table, fmt } from "@/components/ui";
import { ACTION_TYPES, CRM_WRITE_ACTIONS, ENQUIRY_STATUSES, EXCEPTION_STATUSES, type ActionType, type EnquiryStatus } from "@/domain/types";
import { env } from "@/lib/env";
import { can, requireUser } from "@/lib/session";
import { filterByEnquiryScope, scopeFor } from "@/lib/scope";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Automation Rules" };
type Rule = typeof schema.automationRules.$inferSelect;

function Flag({ rule, flag, on, onLabel, offLabel, admin, tone }: { rule: Rule; flag: string; on: boolean; onLabel: string; offLabel: string; admin: boolean; tone: [string, string] }) {
  return (
    <form action={setRuleFlag} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="id" value={rule.id} /><input type="hidden" name="flag" value={flag} /><input type="hidden" name="value" value={String(!on)} />
      <Badge tone={on ? tone[0] : tone[1]}>{on ? onLabel : offLabel}</Badge>{admin && <button className="link text-xs">change</button>}
    </form>
  );
}

function RuleForm({ rule, departments }: { rule?: Rule; departments: string[] }) {
  return (
    <form action={saveRule} className="grid gap-3 md:grid-cols-2">
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <Field label="Name"><input name="name" className="input" required minLength={3} maxLength={120} defaultValue={rule?.name} /></Field>
      <Field label="Order"><input name="sortOrder" type="number" className="input" defaultValue={rule?.sortOrder ?? 100} /></Field>
      <Field label="When an enquiry is"><select name="trigger" className="input" defaultValue={rule?.trigger ?? "missing_dynamics_task"}><option value="any">Any exception</option><option value="sla_at_risk">SLA at risk</option><option value="sla_breached">SLA breached</option>{EXCEPTION_STATUSES.map((s) => <option key={s} value={s}>{ENQUIRY_STATUSES[s].label}</option>)}</select></Field>
      <Field label="Then"><select name="action" className="input" defaultValue={rule?.action ?? "create_task"}>{Object.entries(ACTION_TYPES).filter(([k]) => k !== "merge_enquiries").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Only for department"><select name="department" className="input" defaultValue={rule?.conditions.department ?? ""}><option value="">Any</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
      <Field label="Only after (minutes since received)"><input name="minAgeMinutes" type="number" min={0} className="input" defaultValue={rule?.conditions.minAgeMinutes ?? 0} /></Field>
      <div className="md:col-span-2"><Field label="Description"><input name="description" className="input" maxLength={300} defaultValue={rule?.description ?? ""} /></Field></div>
      <div className="md:col-span-2"><Field label="Parameters (JSON)" hint='Tasks: {"subject":"Follow up: {{contactName}}","dueInHours":4,"priority":2,"category":"Web enquiry","ownerId":"<systemuser or team id>","ownerType":"systemuser"} — priority 0 low, 1 normal, 2 high. Notifications: {"recipients":["team@example.org"],"subject":"…"}. Placeholders: {{contactName}} {{company}} {{email}} {{department}} {{ref}} {{form}} {{source}} {{description}}.'>
        <textarea name="params" className="input font-mono text-xs" rows={3} defaultValue={JSON.stringify(rule?.params ?? {}, null, 1)} /></Field></div>
      <div><button className="btn btn-primary">{rule ? "Save rule" : "Create rule"}</button></div>
    </form>
  );
}

function Switch({ which, on, onText, offText, admin }: { which: string; on: boolean; onText: string; offText: string; admin: boolean }) {
  // For both switches "on" is the state that needs attention (automation halted, or writes possible).
  return (
    <form action={setAutomationSwitch} className="flex items-center justify-between gap-3">
      <input type="hidden" name="which" value={which} /><input type="hidden" name="value" value={String(!on)} />
      <div className="text-sm"><Badge tone={on ? "bad" : "ok"}>{on ? onText : offText}</Badge></div>
      {admin && <button className={on ? "btn btn-sm" : "btn btn-sm btn-danger"}>{on ? "Turn off" : "Turn on"}</button>}
    </form>
  );
}

export default async function Automation({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), admin = can(user, "automation");
  const st = await getSettings(db), a = st.automation;
  const rules = await db.select().from(schema.automationRules).orderBy(schema.automationRules.sortOrder, schema.automationRules.name);
  const log = await filterByEnquiryScope(db, await scopeFor(db, user), await db.select().from(schema.actions).where(inArray(schema.actions.status, ["executed", "dry_run", "failed", "rejected", "superseded"])).orderBy(desc(schema.actions.createdAt)).limit(100));
  const departments = st.departments.map((d) => d.name);
  const conflicts = ruleConflicts(rules), ruleName = new Map(rules.map((r) => [r.id, r.name]));
  const replayId = /^[0-9a-f-]{36}$/.test(sp.replay ?? "") ? sp.replay : undefined;
  const replay = replayId ? await replayRule(db, replayId, { days: 30, scope: await scopeFor(db, user) }) : null;
  return (
    <>
      <PageHeader title="Automation Rules" description="Rules propose actions; people approve them. Every new rule starts disabled, in dry-run and requiring approval." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="Emergency stop"><Switch which="killSwitch" on={a.killSwitch} onText="ENGAGED — all automation halted" offText="Not engaged" admin={a.killSwitch ? can(user, "admin") : admin} /><p className="mt-2 text-xs text-slate-600">Stops every rule proposing and every action executing, immediately.</p></Card>
        <Card title="Dynamics writes (application setting)"><Switch which="writesEnabled" on={a.writesEnabled} onText="On" offText="Off (default)" admin={can(user, "admin")} /><p className="mt-2 text-xs text-slate-600">Applies to approved actions only. Both this and the environment gate must be on.</p></Card>
        <Card title="Dynamics writes (environment gate)"><Badge tone={env.dynamicsWriteEnabled ? "bad" : "ok"}>{env.dynamicsWriteEnabled ? "DYNAMICS_WRITE_ENABLED = true" : "Off (default)"}</Badge><p className="mt-2 text-xs text-slate-600">Set by infrastructure, not from this screen. Environment: <b>{env.leadflowEnv}</b>. Mock Dynamics sources ignore this gate because nothing real is written.</p></Card>
      </div>

      {conflicts.map((c, n) => <Notice key={n} tone="warn" text={`${c.kind === "overlap" ? "Rules overlap" : "Check this rule"}: ${c.message}`} />)}
      {replay && replayId && <Card title={`Replay: “${ruleName.get(replayId) ?? "rule"}” against the last ${replay.windowDays} days`} className="mb-4">
        <p className="text-sm text-slate-700">Of <b>{replay.examined}</b> open enquiries{replay.truncated ? " (the most recent 5,000)" : ""}, this rule would match <b>{replay.matched}</b> as they stand now; <b>{replay.alreadyProposed}</b> already have a proposal from it. Nothing was proposed or changed by this replay.</p>
        <p className="mt-1 text-xs text-slate-500">The replay tests each enquiry’s current status and service-level state. It cannot show what an enquiry looked like earlier.</p>
        {!!replay.sample.length && <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">{replay.sample.map((x) => <li key={x.id}><Link className="link" href={`/enquiries/${x.id}`}>ENQ-{x.ref}</Link>{x.alreadyProposed && <span className="text-xs text-slate-500"> (proposed)</span>}</li>)}</ul>}
        <a className="link mt-2 inline-block text-sm" href="/automation">Close</a></Card>}
      <h2 className="mb-2 text-sm font-semibold">Rules</h2>
      <div className="space-y-3">
        {rules.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><div className="font-medium">{r.name}</div><div className="text-sm text-slate-600">{r.description}</div>
                <div className="mt-1 text-xs text-slate-500">When <b>{r.trigger === "any" ? "any exception" : ENQUIRY_STATUSES[r.trigger as EnquiryStatus]?.label ?? r.trigger.replaceAll("_", " ")}</b>
                  {r.conditions.department && <> in <b>{r.conditions.department}</b></>}{r.conditions.minAgeMinutes ? <> after <b>{r.conditions.minAgeMinutes} min</b></> : null} → <b>{ACTION_TYPES[r.action as ActionType] ?? r.action}</b>
                  {CRM_WRITE_ACTIONS.includes(r.action as ActionType) && <span className="ml-1.5"><Badge tone="info">Writes to Dynamics</Badge></span>}</div></div>
              <div className="flex flex-wrap items-center gap-3">
                <Flag rule={r} flag="enabled" on={r.enabled} onLabel="Enabled" offLabel="Disabled" admin={admin} tone={["ok", "muted"]} />
                <Flag rule={r} flag="dryRun" on={r.dryRun} onLabel="Dry run" offLabel="Live" admin={admin} tone={["muted", "warn"]} />
                <Flag rule={r} flag="requiresApproval" on={r.requiresApproval} onLabel="Approval required" offLabel="No approval" admin={admin} tone={["ok", "warn"]} />
              </div>
            </div>
            <a className="link mt-2 inline-block text-sm" href={`/automation?replay=${r.id}`}>Replay against the last 30 days</a>
            {admin && <details className="mt-3"><summary className="link cursor-pointer text-sm">Edit</summary><div className="mt-3"><RuleForm rule={r} departments={departments} />
              <form action={deleteRule} className="mt-3"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm btn-danger">Delete rule</button></form></div></details>}
          </div>
        ))}
        {!rules.length && <p className="card p-6 text-center text-sm text-slate-500">No rules yet.</p>}
      </div>
      {admin && <Card title="New rule" className="mt-4"><RuleForm departments={departments} /></Card>}

      <h2 id="log" className="mt-8 mb-2 text-sm font-semibold">Execution log (latest 100)</h2>
      <Table head={["When (UK time)", "Action", "Outcome", "Decided by", "Attempts", "Detail"]} empty={!log.length}>
        {log.map((x) => (
          <tr key={x.id}><td className="td whitespace-nowrap">{fmt(x.executedAt ?? x.decidedAt ?? x.createdAt)}</td>
            <td className="td">{x.enquiryId ? <Link className="link" href={`/enquiries/${x.enquiryId}`}>{x.summary}</Link> : x.summary}</td>
            <td className="td"><Badge tone={x.status === "executed" ? "ok" : x.status === "failed" ? "bad" : "muted"}>{x.status.replace("_", " ")}</Badge></td>
            <td className="td">{x.decidedBy ?? "—"}</td><td className="td">{x.attempts}</td><td className="td break-words text-xs">{x.error ?? x.decisionNote ?? (x.result ? Object.entries(x.result).map(([k, v]) => `${k}: ${v}`).join(" · ") : "")}</td></tr>
        ))}
      </Table>
    </>
  );
}
