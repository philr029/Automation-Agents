import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { deleteMappingAction, discoverSchemaAction, inspectTableAction, saveMappingAction } from "@/app/connect-actions";
import { Badge, Card, Field, HEALTH_TONE, Notice, PageHeader, Stat, Table, ago, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { mappingHealth } from "@/modules/connect/discovery";
import { ENTITIES } from "@/modules/connect/types";

export const metadata = { title: "Dynamics 365" };
export const dynamic = "force-dynamic";

export default async function Dynamics({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("automation"), sp = await searchParams, db = await getDb(), admin = can(user, "admin");
  const envs = await db.select().from(schema.sources).where(eq(schema.sources.kind, "dataverse")).orderBy(schema.sources.name);
  const env = envs.find((e) => e.id === sp.env) ?? envs[0];
  if (!env) return (<><PageHeader title="Dynamics 365" description="Environments, schema discovery and field mapping." /><p className="card p-6 text-center text-sm text-ink-2">No Dynamics 365 environment is configured. Add one under <Link className="underline" href="/sources">Lead Sources</Link> (type: Dataverse).</p></>);
  const tables = await db.select().from(schema.dataverseTables).where(eq(schema.dataverseTables.sourceId, env.id)).orderBy(schema.dataverseTables.logicalName);
  const mappings = await mappingHealth(db, env.id);
  const q = (sp.q ?? "").toLowerCase().trim(), only = sp.only === "custom";
  const shown = tables.filter((t) => (!only || t.custom) && (!q || t.logicalName.includes(q) || (t.displayName ?? "").toLowerCase().includes(q)));
  const table = sp.table ? (await db.select().from(schema.dataverseTables).where(and(eq(schema.dataverseTables.sourceId, env.id), eq(schema.dataverseTables.logicalName, sp.table))))[0] : undefined;
  const entity = sp.entity && ENTITIES[sp.entity] ? sp.entity : undefined, spec = entity ? ENTITIES[entity] : undefined;
  const current = entity ? mappings.find((m) => m.entity === entity) : undefined;
  const last = tables.reduce<Date | null>((m, t) => (!m || t.discoveredAt > m ? t.discoveredAt : m), null);
  const href = (p: Record<string, string | undefined>) => `/dynamics?${new URLSearchParams(Object.entries({ env: env.id, ...p }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <>
      <PageHeader title="Dynamics 365" description="Connect reads the real structure of each environment and you choose which tables and columns hold courses, prices, course dates and bookings. No table name is assumed. Discovery reads definitions only, never records." />
      <Notice text={sp.notice} />
      {env.mode === "mock" && <p className="mb-4 rounded-lg border border-amber-300 bg-amber-100 px-3 py-2 text-xs font-medium text-amber-900">MOCK ENVIRONMENT — the tables below are a synthetic example schema, not read from Dynamics.</p>}
      <Card title="Environments" className="mb-4">
        <Table head={["Environment", "Mode", "Connection", "Last successful read", "Tables discovered", ""]}>
          {envs.map((e) => (
            <tr key={e.id} className={e.id === env.id ? "bg-accent-soft/40" : ""}>
              <td className="td"><Link className="text-sm font-medium text-ink underline" href={`/dynamics?env=${e.id}`}>{e.name}</Link><div className="text-xs text-ink-3 break-all">{String(e.config.environmentUrl ?? "no address set")}</div></td>
              <td className="td"><Badge tone={e.mode === "mock" ? "warn" : "ok"}>{e.mode}</Badge></td>
              <td className="td"><Badge tone={HEALTH_TONE[e.enabled ? e.status : "disabled"]}>{e.enabled ? e.status : "disabled"}</Badge>{e.lastError && <div className="max-w-xs text-xs text-red-800">{e.lastError}</div>}</td>
              <td className="td text-sm text-ink-2">{e.lastSuccessAt ? ago(e.lastSuccessAt) : "Never"}</td>
              <td className="td text-sm">{e.id === env.id ? tables.length : "—"}</td>
              <td className="td">{admin && <form action={discoverSchemaAction} className="flex justify-end"><input type="hidden" name="sourceId" value={e.id} /><button className="btn btn-sm">Discover tables</button></form>}</td>
            </tr>))}
        </Table>
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Tables" value={tables.length} basis="observed" />
        <Stat label="Custom tables" value={tables.filter((t) => t.custom).length} basis="observed" />
        <Stat label="Entities mapped" value={`${mappings.length} of ${Object.keys(ENTITIES).length}`} basis="observed" />
        <Stat label="Mappings needing attention" value={mappings.filter((m) => m.problems.length).length} tone={mappings.some((m) => m.problems.length) ? "bad" : "ok"} hint={last ? `Discovered ${fmt(last)}` : "Discovery has not been run"} basis="observed" />
      </div>

      <Card title="Field mapping" className="mb-4">
        <Table head={["Entity", "Table", "Fields mapped", "Mode", "State", ""]}>
          {Object.entries(ENTITIES).map(([key, e]) => { const m = mappings.find((x) => x.entity === key); const suggested = !m && e.suggest && tables.some((t) => t.logicalName === e.suggest) ? e.suggest : undefined; return (
            <tr key={key}>
              <td className="td"><span className="text-sm font-medium text-ink">{e.label}</span><div className="max-w-xs text-xs text-ink-3">{e.description}</div></td>
              <td className="td text-sm">{m ? <code>{m.tableName}</code> : <span className="text-ink-3">Not mapped{suggested && <> · standard table <code>{suggested}</code> exists</>}</span>}</td>
              <td className="td text-sm">{m ? `${Object.keys(m.columns).length} of ${e.fields.length}` : "—"}</td>
              <td className="td">{m ? <Badge tone={m.mode === "read_write" ? "warn" : "muted"}>{m.mode === "read_write" ? "read / propose writes" : "read only"}</Badge> : "—"}</td>
              <td className="td">{m ? (m.problems.length ? <><Badge tone="bad">Needs attention</Badge><div className="max-w-xs text-xs text-red-800">{m.problems[0].message}</div></> : <Badge tone="ok">Valid</Badge>) : <Badge>Not mapped</Badge>}</td>
              <td className="td">{admin && <div className="flex flex-wrap justify-end gap-1">
                <Link className="btn btn-sm" href={href({ entity: key, table: m?.tableName ?? suggested, q: sp.q })}>{m ? "Edit" : "Map"}</Link>
                {m && <form action={deleteMappingAction}><input type="hidden" name="id" value={m.id} /><button className="btn btn-sm">Remove</button></form>}
              </div>}</td>
            </tr>); })}
        </Table>
        <p className="mt-3 text-xs text-ink-2">“Read / propose writes” does not let anything write on its own: a change to Dynamics is still a proposal that a person approves. Website plugins read through these mappings and never receive Dynamics credentials.</p>
      </Card>

      {spec && entity && (
        <Card title={`Map: ${spec.label}`} className="mb-4">
          {!table ? <p className="text-sm text-ink-2">Choose the table that holds {spec.label.toLowerCase()} records from the list below (use <b>Choose</b>).</p>
          : !table.detail ? <form action={inspectTableAction} className="flex flex-wrap items-center gap-2 text-sm"><input type="hidden" name="sourceId" value={env.id} /><input type="hidden" name="table" value={table.logicalName} /><input type="hidden" name="entity" value={entity} /><span>The columns of <code>{table.logicalName}</code> have not been read yet.</span><button className="btn btn-primary btn-sm">Read columns</button></form>
          : (
            <form id="map" action={saveMappingAction} className="space-y-3">
              <input type="hidden" name="sourceId" value={env.id} /><input type="hidden" name="entity" value={entity} /><input type="hidden" name="table" value={table.logicalName} />
              <p className="text-sm text-ink-2">Table <code>{table.logicalName}</code>{table.displayName && <> ({table.displayName})</>} · {table.detail.columns.length} columns, read {fmt(table.detailAt)}. Only columns of a suitable type are offered for each field.</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {spec.fields.map((f) => { const options = table.detail!.columns.filter((c) => c.readable && (!f.types || f.types.includes(c.type))); return (
                  <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} hint={options.length ? undefined : "No column of a suitable type in this table."}>
                    <select name={`col.${f.key}`} className="input" defaultValue={current?.tableName === table.logicalName ? current.columns[f.key] ?? "" : f.key === "id" ? table.primaryId ?? "" : ""} required={f.required}>
                      <option value="">— not mapped —</option>
                      {options.map((c) => <option key={c.name} value={c.name}>{c.label ? `${c.label} (${c.name})` : c.name} · {c.type}</option>)}
                    </select>
                  </Field>); })}
                <Field label="Access" hint="Writes are always proposals for approval."><select name="mode" className="input" defaultValue={current?.mode ?? "read"}><option value="read">Read only</option><option value="read_write">Read, and propose writes</option></select></Field>
              </div>
              <div className="flex gap-2"><button className="btn btn-primary">Save mapping</button><Link className="btn" href={href({})}>Cancel</Link></div>
            </form>)}
        </Card>
      )}

      {table?.detail && !entity && (
        <Card title={`Table: ${table.displayName ?? table.logicalName}`} className="mb-4">
          <p className="mb-3 text-sm text-ink-2"><code>{table.logicalName}</code> · entity set <code>{table.entitySetName}</code> · primary id <code>{table.primaryId}</code> · read {fmt(table.detailAt)}</p>
          <Table head={["Column", "Label", "Type", "Required", "Choices / relationship"]}>
            {table.detail.columns.map((c) => { const ch = table.detail!.choices.find((x) => x.column === c.name), rel = table.detail!.relations.find((x) => x.column === c.name); return (
              <tr key={c.name}><td className="td text-xs"><code>{c.name}</code>{c.custom && <> <Badge>custom</Badge></>}</td><td className="td text-sm">{c.label ?? "—"}</td><td className="td text-sm">{c.type}</td><td className="td text-sm">{c.required ? "Yes" : ""}</td>
                <td className="td max-w-sm text-xs text-ink-2">{ch ? ch.options.map((o) => `${o.label} (${o.value})`).join(", ") : rel ? <>→ <code>{rel.target}</code></> : ""}</td></tr>); })}
          </Table>
        </Card>
      )}

      <Card title="Discovered tables">
        <form className="mb-3 flex flex-wrap items-end gap-2" action="/dynamics">
          <input type="hidden" name="env" value={env.id} />{entity && <input type="hidden" name="entity" value={entity} />}
          <Field label="Find a table"><input name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Name or label" maxLength={60} /></Field>
          <label className="flex items-center gap-2 pb-2 text-sm text-ink-2"><input type="checkbox" name="only" value="custom" defaultChecked={only} /> Custom tables only</label>
          <button className="btn">Filter</button>
        </form>
        <Table head={["Table", "Label", "Entity set", "Kind", "Columns", ""]} empty={!shown.length}>
          {shown.slice(0, 200).map((t) => (
            <tr key={t.logicalName}>
              <td className="td text-xs"><code>{t.logicalName}</code></td><td className="td text-sm">{t.displayName ?? "—"}</td><td className="td text-xs"><code>{t.entitySetName}</code></td>
              <td className="td">{t.custom ? <Badge tone="warn">custom</Badge> : <Badge>standard</Badge>}</td>
              <td className="td text-sm text-ink-2">{t.detail ? `${t.detail.columns.length} read` : "Not read"}</td>
              <td className="td"><div className="flex flex-wrap justify-end gap-1">
                {entity && <Link className="btn btn-sm" href={href({ entity, table: t.logicalName, q: sp.q })}>Choose</Link>}
                {t.detail && <Link className="btn btn-sm" href={href({ table: t.logicalName, q: sp.q })}>View</Link>}
                {admin && <form action={inspectTableAction}><input type="hidden" name="sourceId" value={env.id} /><input type="hidden" name="table" value={t.logicalName} />{entity && <input type="hidden" name="entity" value={entity} />}<button className="btn btn-sm">{t.detail ? "Re-read" : "Read columns"}</button></form>}
              </div></td>
            </tr>))}
        </Table>
        {!tables.length && <p className="p-4 text-center text-sm text-ink-2">Nothing discovered yet.{admin ? " Use “Discover tables” above." : ""}</p>}
        {shown.length > 200 && <p className="mt-2 text-xs text-ink-2">Showing the first 200 of {shown.length}. Use the filter to narrow the list.</p>}
      </Card>
    </>
  );
}
