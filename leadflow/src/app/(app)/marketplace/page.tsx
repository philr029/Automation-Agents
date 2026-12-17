import Link from "next/link";
import { getDb, schema } from "@/db/client";
import { setConnectorEnabled } from "@/app/connect-actions";
import { Badge, Card, Notice, PageHeader, Stat } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { CONNECT_SDK_VERSION } from "@/sdk";
import { connectorCatalog } from "@/sdk/catalog";

export const metadata = { title: "Connector Marketplace" };
export const dynamic = "force-dynamic";
const TONE = { available: "ok", limited: "warn", planned: "muted" } as const, WORD = { available: "Available", limited: "Available with limits", planned: "Not built yet" } as const;
const EFFECT = { read: "Reads", propose: "Proposes for approval", notify: "Sends a notification" } as const;

export default async function Marketplace({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), admin = can(user, "admin");
  const all = connectorCatalog(), states = new Map((await db.select().from(schema.connectorStates)).map((s) => [s.key, s.enabled]));
  const srcs = await db.select({ kind: schema.sources.kind }).from(schema.sources), sites = await db.select({ id: schema.wpSites.id }).from(schema.wpSites);
  const inUse = (key: string) => (key === "wordpress" ? sites.length + srcs.filter((s) => s.kind === "wordpress").length : srcs.filter((s) => s.kind === key).length);
  const cats = [...new Set(all.map((m) => m.category))];
  const built = all.filter((m) => m.status !== "planned");
  return (
    <>
      <PageHeader title="Connector Marketplace" description="Every connector this installation knows about, described by its manifest: what it does, how it signs in, what it cannot do and which official documentation it was built from. Internal catalogue — nothing here is bought or billed." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Connectors built" value={built.length} basis="observed" />
        <Stat label="Not built yet" value={all.length - built.length} basis="observed" />
        <Stat label="Verified against the live service" value={all.filter((m) => m.verifiedLive).length} tone={all.some((m) => m.verifiedLive) ? undefined : "warn"} hint="Set only after an operator has run it for real." basis="observed" />
        <Stat label="Connector SDK" value={`v${CONNECT_SDK_VERSION}`} hint="docs/CONNECT-SDK.md" />
      </div>
      {cats.map((cat) => (
        <section key={cat} className="mb-5">
          <h2 className="mb-2 text-sm font-semibold text-ink">{cat}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {all.filter((m) => m.category === cat).map((m) => { const enabled = states.get(m.key) ?? m.enabledByDefault, n = inUse(m.key); return (
              <Card key={m.key} className={m.status === "planned" ? "opacity-80" : ""}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0"><h3 className="text-sm font-semibold text-ink">{m.name}</h3><p className="text-xs text-ink-2">{m.vendor} · v{m.version} · <code>{m.key}</code></p></div>
                  <div className="flex flex-wrap gap-1"><Badge tone={TONE[m.status]}>{WORD[m.status]}</Badge>{m.status !== "planned" && <Badge tone={m.verifiedLive ? "ok" : "warn"}>{m.verifiedLive ? "Verified live" : "Not verified live"}</Badge>}{m.status !== "planned" && !enabled && <Badge tone="bad">Disabled</Badge>}</div>
                </div>
                <p className="mt-2 text-sm text-ink-2">{m.summary}</p>
                {(m.triggers.length > 0 || m.actions.length > 0) && (
                  <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                    {m.triggers.length > 0 && <div><dt className="font-medium text-ink">Triggers</dt><dd className="text-ink-2">{m.triggers.map((t) => <div key={t.key} title={t.description}>{t.label} <span className="text-ink-3">({t.kind})</span></div>)}</dd></div>}
                    {m.actions.length > 0 && <div><dt className="font-medium text-ink">Actions</dt><dd className="text-ink-2">{m.actions.map((a) => <div key={a.key} title={a.description}>{a.label} <span className="text-ink-3">— {EFFECT[a.effect]}</span></div>)}</dd></div>}
                  </dl>
                )}
                <p className="mt-3 text-xs text-ink-2"><span className="font-medium text-ink">Signs in with:</span> {m.auth.map((a) => a.replaceAll("_", " ")).join(", ")}{m.secrets.length > 0 && <> · <span className="font-medium text-ink">Stored encrypted:</span> {m.secrets.map((s) => s.label).join(", ")}</>}</p>
                {m.limitations.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-ink-2">{m.limitations.map((l) => <li key={l}>{l}</li>)}</ul>}
                {m.sources.length > 0 && <p className="mt-2 text-xs text-ink-3">Built from: {m.sources.map((s, i) => <span key={s.url}>{i > 0 && "; "}<a className="underline" href={s.url} rel="noreferrer noopener" target="_blank">{s.title}</a></span>)}</p>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <span className="text-xs text-ink-2">{m.status === "planned" ? "No code behind this entry." : `${n} connection${n === 1 ? "" : "s"} configured`}</span>
                  <div className="flex gap-1">
                    {m.configuredAt && m.status !== "planned" && <Link className="btn btn-sm" href={m.configuredAt}>Configure</Link>}
                    {admin && m.status !== "planned" && <form action={setConnectorEnabled}><input type="hidden" name="key" value={m.key} /><input type="hidden" name="enabled" value={String(!enabled)} /><button className="btn btn-sm">{enabled ? "Disable" : "Enable"}</button></form>}
                  </div>
                </div>
              </Card>); })}
          </div>
        </section>
      ))}
    </>
  );
}
