import Link from "next/link";
import { getDb, schema } from "@/db/client";
import { checkIntegrationAction, saveIntegrationAction, toggleIntegrationAction } from "@/app/suite-actions";
import { Badge, Card, Field, HEALTH_TONE, Notice, PageHeader, Table, ago } from "@/components/ui";
import { env } from "@/lib/env";
import { can, requireUser } from "@/lib/session";
import { publicView } from "@/modules/integrations/admin";
import { INTEGRATION_KINDS } from "@/modules/integrations/kinds";

export const metadata = { title: "Integration Centre" };
export const dynamic = "force-dynamic";
const GROUPS = ["Microsoft", "API", "AI model provider", "Mock"] as const;

export default async function Integrations({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), admin = can(user, "admin");
  const rows = (await db.select().from(schema.integrations).orderBy(schema.integrations.name)).map(publicView);
  const editing = rows.find((r) => r.id === sp.edit);
  const kind = editing?.kind ?? (sp.add && INTEGRATION_KINDS[sp.add] ? sp.add : undefined), spec = kind ? INTEGRATION_KINDS[kind] : undefined;
  const offered = Object.entries(INTEGRATION_KINDS).filter(([k]) => !(k === "mock_llm" && env.isProd));
  return (
    <>
      <PageHeader title="Integration Centre" description="Connections that workflows and agents may use. Credentials are encrypted when saved, can be replaced but never displayed again, and are never sent to the browser or included in an AI prompt. Lead sources are managed separately under Lead sources." />
      <Notice text={sp.notice} />
      {GROUPS.map((g) => { const list = rows.filter((r) => r.group === g); return list.length ? (
        <Card key={g} title={g} className="mb-4">
          <Table head={["Name", "Type", "Status", "Last check", "Credentials", ""]}>
            {list.map((r) => (
              <tr key={r.id}>
                <td className="td"><span className="text-sm font-medium text-slate-900">{r.name}</span><div className="text-xs text-slate-500"><code>{r.key}</code></div></td>
                <td className="td text-sm">{r.kindLabel}</td>
                <td className="td">{r.enabled ? <Badge tone={HEALTH_TONE[r.status]}>{r.status === "unknown" ? "Not checked" : r.status}</Badge> : <Badge>Disabled</Badge>}</td>
                <td className="td text-sm text-slate-600">{r.lastCheckedAt ? `${ago(r.lastCheckedAt)}${r.lastLatencyMs != null ? ` · ${r.lastLatencyMs} ms` : ""}` : "Never"}{r.lastError && <div className="max-w-xs text-xs text-red-800">{r.lastError}</div>}</td>
                <td className="td text-xs">{r.secretsSet.length ? r.secretsSet.map((s) => <div key={s.key}>{s.label}: {s.set ? <span className="text-emerald-800">stored</span> : <span className="text-slate-500">not set</span>}</div>) : <span className="text-slate-500">Uses the suite&apos;s own identity</span>}</td>
                <td className="td">{admin && <div className="flex flex-wrap justify-end gap-1">
                  <form action={checkIntegrationAction}><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm">Check</button></form>
                  <Link className="btn btn-sm" href={`/integrations?edit=${r.id}#form`}>Edit</Link>
                  <form action={toggleIntegrationAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="enabled" value={String(!r.enabled)} /><button className="btn btn-sm">{r.enabled ? "Disable" : "Enable"}</button></form>
                </div>}</td>
              </tr>))}
          </Table>
        </Card>) : null; })}
      {!rows.length && <p className="card mb-4 p-6 text-center text-sm text-slate-500">No integrations yet.{admin ? " Add one below." : ""}</p>}

      {admin && spec && kind && (
        <Card title={editing ? `Edit ${editing.name}` : `Add: ${spec.label}`} className="mb-4">
          <form id="form" action={saveIntegrationAction} className="max-w-2xl space-y-3">
            <input type="hidden" name="kind" value={kind} />{editing && <input type="hidden" name="id" value={editing.id} />}
            <p className="text-sm text-slate-700">{spec.description}</p>
            <p className="text-xs text-slate-600"><span className="font-medium">You will need:</span> {spec.requires}</p>
            <Field label="Name"><input name="name" className="input" required minLength={2} maxLength={80} defaultValue={editing?.name} /></Field>
            {!editing && <Field label="Key (optional)" hint="Short identifier used in workflow steps. Generated from the name if left blank; cannot be changed later."><input name="key" className="input" maxLength={48} pattern="[a-z0-9\-]*" /></Field>}
            {spec.config.map((f) => <Field key={f.key} label={f.label} hint={f.help}><input name={`config.${f.key}`} className="input" maxLength={500} placeholder={f.placeholder} defaultValue={editing?.config[f.key] ?? ""} /></Field>)}
            {spec.secrets.map((f) => { const set = editing?.secretsSet.find((s) => s.key === f.key)?.set; return (
              <Field key={f.key} label={f.label} hint={set ? "A value is stored. Leave blank to keep it; enter a new value to replace it." : "Encrypted when saved. It cannot be displayed again."}><input name={`secret.${f.key}`} type="password" autoComplete="off" className="input" maxLength={4000} placeholder={set ? "•••••••• (stored)" : ""} /></Field>); })}
            <div className="flex gap-2"><button className="btn btn-primary">Save</button><Link className="btn" href="/integrations">Cancel</Link></div>
          </form>
        </Card>
      )}

      {admin && (
        <Card title="Add an integration">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {offered.map(([k, s]) => (
              <div key={k} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{s.label}</h3><Badge>{s.group}</Badge></div>
                <p className="mt-1 text-xs text-slate-600">{s.description}</p>
                <p className="mt-1 text-xs text-slate-600"><span className="font-medium">Needs:</span> {s.requires}</p>
                <Link className="btn btn-sm mt-2" href={`/integrations?add=${k}#form`}>Add</Link>
              </div>))}
          </div>
        </Card>
      )}
    </>
  );
}
