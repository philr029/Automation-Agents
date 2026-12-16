import { saveSettingsJson } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { crmProviderFor } from "@/connectors/registry";
import { DATAVERSE_COLUMNS as NEEDED } from "@/connectors/types";
import { buildContext } from "@/engine/sync";
import { env } from "@/lib/env";
import { APP_ROLE_MAP, PERMISSIONS, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Administration" };

export default async function Admin({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("admin"), sp = await searchParams, db = await getDb(), st = await getSettings(db);
  const { automation: _gates, ...editable } = st; void _gates;
  const [crm] = (await db.select().from(schema.sources)).filter((s) => s.kind === "dataverse");
  let meta: Record<string, string[]> | null = null, metaError = "";
  if (sp.inspect && crm) { try { meta = await crmProviderFor(crm).describeMetadata(await buildContext(db, crm, new Date())); } catch (e) { metaError = (e as Error).message.slice(0, 300); } }
  const sid = st.crm.sourceIdField;
  return (
    <>
      <PageHeader title="Administration" description="Matching thresholds, departments, task rules, report recipients, retention and email templates." />
      <Notice text={sp.notice} />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card title="Settings">
            <p className="mb-2 text-sm text-slate-600">Edited as one validated document; invalid values are rejected and nothing is saved. The emergency stop and Dynamics write switch are changed on the Automation Rules page, not here.</p>
            <form action={saveSettingsJson}>
              <textarea name="json" aria-label="Settings JSON" className="input h-[36rem] font-mono text-xs" spellCheck={false} defaultValue={JSON.stringify(editable, null, 2)} />
              <button className="btn btn-primary mt-3">Save settings</button>
            </form>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Dynamics 365 metadata check">
            {!crm ? <p className="text-sm text-slate-600">No Dynamics source is configured.</p> : <>
              <p className="text-sm text-slate-600">Reads the actual column list from <b>{crm.name}</b>{crm.mode === "mock" && <> <Badge tone="warn">MOCK</Badge></>} so queries and mappings are checked against the real schema.</p>
              <form className="mt-2"><input type="hidden" name="inspect" value="1" /><button className="btn btn-sm">Inspect metadata</button></form>
              {metaError && <p className="mt-2 text-xs text-red-800">Could not read metadata: {metaError}</p>}
              {meta && <div className="mt-3 space-y-2 text-xs">
                {Object.entries(meta).map(([entity, cols]) => { const missing = (NEEDED[entity] ?? []).filter((c) => !cols.includes(c)); return (
                  <div key={entity}><b>{entity}</b>: {cols.length} columns. {missing.length ? <span className="text-red-800">Missing expected columns: {missing.join(", ")}</span> : <span className="text-emerald-800">All columns LeadFlow reads are present.</span>}
                    <details><summary className="link cursor-pointer">Custom columns</summary><div className="break-words font-mono text-slate-600">{cols.filter((c) => /^[a-z0-9]+_/.test(c)).join(", ") || "none"}</div></details></div>
                ); })}
                <div>Source submission id column: {sid ? (meta.lead?.includes(sid) ? <span className="text-emerald-800">“{sid}” exists on lead.</span> : <span className="text-red-800">“{sid}” does not exist on lead — exact-identifier matching is off until corrected.</span>) : "not configured (matching uses identity and time)."}</div>
              </div>}
            </>}
          </Card>
          <Card title="Access">
            <p className="text-sm text-slate-600">Signed in as <b>{user.name}</b> ({user.roles.join(", ")}). Sign-in mode: <b>{env.authMode === "entra" ? "Microsoft Entra ID (single tenant)" : "development sign-in"}</b>. Roles are assigned in Entra ID as app roles; LeadFlow has no user registration.</p>
            <ul className="mt-2 space-y-1 text-xs">{Object.entries(APP_ROLE_MAP).map(([app, role]) => <li key={app}><span className="font-mono">{app}</span> → {role}: {Object.entries(PERMISSIONS).filter(([, roles]) => (roles as readonly string[]).includes(role)).map(([p]) => p).join(", ")}</li>)}</ul>
          </Card>
          <Card title="Data retention">
            <ul className="space-y-1 text-sm text-slate-700"><li>Enquiries: {st.retention.enquiryDays} days</li><li>Raw source event content: {st.retention.eventPayloadDays} days</li><li>Dynamics snapshot rows not seen for: {st.retention.crmSnapshotDays} days</li></ul>
            <p className="mt-2 text-xs text-slate-500">Applied nightly by the retention job. Audit entries are kept.</p>
          </Card>
          <Card title="Environment">
            <ul className="space-y-1 text-sm text-slate-700"><li>Environment: <b>{env.leadflowEnv}</b></li><li>Dynamics write gate: <b>{env.dynamicsWriteEnabled ? "on" : "off"}</b></li><li>AI assistance: <b>{st.ai.enabled && env.aiEndpoint ? "on" : "off"}</b>{st.ai.enabled && !env.aiEndpoint && " (enabled in settings but no endpoint configured)"}</li></ul>
          </Card>
        </div>
      </div>
    </>
  );
}
