import { importCsv, saveSource, syncNow, toggleSource } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Field, HEALTH_TONE, Notice, PageHeader, ago } from "@/components/ui";
import { connectorFor, liveConnector } from "@/connectors/registry";
import type { SourceRow } from "@/connectors/types";
import { SOURCE_KINDS, type SourceKind } from "@/domain/types";
import { env } from "@/lib/env";
import { can, requireUser } from "@/lib/session";

export const metadata = { title: "Source Connections" };
const DATAVERSE = { live: true, config: [{ key: "environmentUrl", label: "Environment URL", help: "e.g. https://yourorg.crm11.dynamics.com" }], secrets: [] as { key: string; label: string }[], notes: "Authenticates as the LeadFlow application user (client credentials). The application user needs a custom security role with read access to leads, contacts, accounts, tasks, users and teams; create privileges on lead and task are needed only once approved writes are switched on." };
const spec = (kind: string) => (kind === "dataverse" ? DATAVERSE : liveConnector(kind)?.describe());

function SourceForm({ s, kind }: { s?: SourceRow; kind: string }) {
  const d = spec(kind);
  return (
    <form action={saveSource} className="grid gap-3 md:grid-cols-2">
      {s && <input type="hidden" name="id" value={s.id} />}<input type="hidden" name="kind" value={kind} />
      <Field label="Name"><input name="name" className="input" required minLength={2} maxLength={120} defaultValue={s?.name} /></Field>
      <Field label="Key" hint="Used in the webhook address. Lowercase letters, digits, hyphens."><input name="key" className="input font-mono" required pattern="[a-z0-9\-]{2,64}" defaultValue={s?.key} /></Field>
      <Field label="Mode"><select name="mode" className="input" defaultValue={s?.mode ?? (env.isProd ? "live" : "mock")}><option value="live">Live</option>{!env.isProd && <option value="mock">Mock (synthetic data)</option>}</select></Field>
      <Field label="Check every (minutes)"><input name="pollMinutes" type="number" min={1} max={1440} className="input" defaultValue={s?.pollMinutes ?? 15} /></Field>
      <Field label="Department (optional)"><input name="department" className="input" maxLength={80} defaultValue={s?.department ?? ""} /></Field>
      {!env.isProd && <Field label="Simulated failure (mock mode only)"><select name="mockFailure" className="input" defaultValue={String(s?.config.mockFailure ?? "")}><option value="">None</option><option value="auth_expired">Expired credentials</option><option value="outage">API outage</option><option value="throttled">Throttled</option></select></Field>}
      {d?.config.map((c) => <Field key={c.key} label={c.label} hint={c.help}><input name={`config.${c.key}`} className="input" maxLength={500} defaultValue={String(s?.config[c.key] ?? "")} /></Field>)}
      {d?.secrets.map((c) => <Field key={c.key} label={c.label} hint={s?.secretsEnc ? "Leave blank to keep the stored value. Stored values are never shown." : "Encrypted before it is stored; never shown again."}><input name={`secret.${c.key}`} type="password" autoComplete="off" className="input" /></Field>)}
      {d?.notes && <p className="text-xs text-slate-600 md:col-span-2">{d.notes}</p>}
      <div><button className="btn btn-primary">{s ? "Save" : "Add source"}</button></div>
    </form>
  );
}

export default async function Sources({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb();
  const admin = can(user, "admin"), review = can(user, "review");
  const rows = await db.select().from(schema.sources).orderBy(schema.sources.name);
  const addKind = sp.add && sp.add in SOURCE_KINDS ? sp.add : undefined;
  return (
    <>
      <PageHeader title="Source Connections" description="Where enquiries come from and how LeadFlow reaches each system. Credentials are encrypted at rest and never displayed." />
      <Notice text={sp.notice} />
      <div className="space-y-3">
        {rows.map((s) => {
          const c = connectorFor(s), hooks = !!c?.verifyWebhook, pulls = !!c?.sync || s.kind === "dataverse";
          return (
            <div key={s.id} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{s.name} {s.mode === "mock" && <Badge tone="warn">MOCK — synthetic data</Badge>}</div>
                  <div className="text-sm text-slate-600">{SOURCE_KINDS[s.kind as SourceKind] ?? s.kind}{s.department ? ` · ${s.department}` : ""} · {pulls ? `checked every ${s.pollMinutes} min` : s.kind === "csv" ? "manual upload" : "receives webhooks"} · last success {ago(s.lastSuccessAt)}</div>
                  {hooks && <div className="mt-1 text-xs text-slate-500">Webhook address: <span className="font-mono select-all">{env.baseUrl}/api/webhooks/{s.key}</span></div>}
                  {s.lastError && s.status !== "healthy" && <div className="mt-1 text-xs text-red-800">{s.lastError}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={HEALTH_TONE[s.enabled ? s.status : "disabled"]}>{s.enabled ? s.status : "disabled"}</Badge>
                  {review && pulls && s.enabled && <form action={syncNow}><input type="hidden" name="sourceId" value={s.id} /><input type="hidden" name="returnTo" value="/sources" /><button className="btn btn-sm">Check now</button></form>}
                  {admin && <form action={toggleSource}><input type="hidden" name="sourceId" value={s.id} /><input type="hidden" name="enabled" value={String(!s.enabled)} /><button className="btn btn-sm">{s.enabled ? "Disable" : "Enable"}</button></form>}
                </div>
              </div>
              {review && s.kind === "csv" && s.enabled && (
                <form action={importCsv} className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                  <input type="hidden" name="sourceId" value={s.id} /><input type="file" name="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required className="text-sm" aria-label="CSV or Excel file" />
                  <button className="btn btn-sm">Import file</button><span className="text-xs text-slate-500">CSV or Excel (.xlsx, first worksheet), up to 3 MB. Re-importing the same file does not create duplicates.</span>
                </form>
              )}
              {admin && <details className="mt-3"><summary className="link cursor-pointer text-sm">Configure</summary><div className="mt-3"><SourceForm s={s} kind={s.kind} /></div></details>}
            </div>
          );
        })}
        {!rows.length && <p className="card p-6 text-center text-sm text-slate-500">No sources configured.</p>}
      </div>
      {admin && (
        <Card title="Add a source" className="mt-4">
          <form className="mb-4 flex items-end gap-2"><Field label="Type"><select name="add" className="input" defaultValue={addKind ?? "webhook"}>{Object.entries(SOURCE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field><button className="btn">Choose</button></form>
          {addKind && <SourceForm kind={addKind} />}
        </Card>
      )}
    </>
  );
}
