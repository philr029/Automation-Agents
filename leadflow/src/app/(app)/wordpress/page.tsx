import { cookies } from "next/headers";
import { desc, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { createSiteAction, dismissSecretAction, rotateSiteSecretAction, toggleSiteAction } from "@/app/connect-actions";
import { Badge, Card, Field, HEALTH_TONE, Notice, PageHeader, Table, ago, fmt } from "@/components/ui";
import { decryptJson } from "@/lib/crypto";
import { env } from "@/lib/env";
import { can, requireUser } from "@/lib/session";
import { PLUGINS } from "@/modules/connect/plugins";
import { publicSite } from "@/modules/connect/sites";

export const metadata = { title: "WordPress Plugins" };
export const dynamic = "force-dynamic";
const STATE = { available: ["ok", "Available"], planned: ["muted", "Not built yet"] } as const;

export default async function WordPress({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), admin = can(user, "admin");
  const sites = (await db.select().from(schema.wpSites).orderBy(schema.wpSites.name)).map(publicSite);
  const reports = sites.length ? await db.select().from(schema.wpReports).where(inArray(schema.wpReports.siteId, sites.map((s) => s.id))).orderBy(desc(schema.wpReports.at)).limit(40) : [];
  const nameOf = new Map(sites.map((s) => [s.id, s.name]));
  let once: { keyId?: string; secret?: string; name?: string } = {};
  if (admin) { try { once = decryptJson((await cookies()).get("prai_site_secret")?.value); } catch { once = {}; } }
  const base = env.baseUrl.replace(/\/$/, "");
  return (
    <>
      <PageHeader title="WordPress Plugins" description="Websites connect to this platform, never straight to Dynamics. Each site has its own key and signing secret, signs every request, and can be switched off here. Plugins report their versions and problems back to this page." />
      <Notice text={sp.notice} />
      {once.secret && (
        <Card title={`Connection details for ${once.name ?? "the site"}`} className="mb-4 border-amber-300">
          <p className="text-sm text-ink-2">Enter these under <b>Settings → PR AI Connect</b> in WordPress. The secret is shown this once and is stored here only in encrypted form.</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div><dt className="label">Platform address</dt><dd className="rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] break-all select-all">{base}</dd></div>
            <div><dt className="label">Key id</dt><dd className="rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] break-all select-all">{once.keyId}</dd></div>
            <div><dt className="label">Signing secret</dt><dd className="rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] break-all select-all">{once.secret}</dd></div>
          </dl>
          <form action={dismissSecretAction} className="mt-3"><button className="btn btn-primary">I have copied them</button></form>
        </Card>
      )}
      <Card title="Connected sites" className="mb-4">
        <Table head={["Site", "Environment", "Status", "Last contact", "Reports", ""]} empty={!sites.length}>
          {sites.map((s) => (
            <tr key={s.id}>
              <td className="td"><span className="text-sm font-medium text-ink">{s.name}</span><div className="text-xs text-ink-3 break-all">{s.url} · <code>{s.keyId.slice(0, 10)}…</code></div></td>
              <td className="td"><Badge tone={s.environment === "production" ? "warn" : "muted"}>{s.environment}</Badge></td>
              <td className="td">{s.enabled ? <Badge tone={HEALTH_TONE[s.status]}>{s.status === "unknown" ? "Never connected" : s.status}</Badge> : <Badge tone="bad">Disabled</Badge>}{s.lastError && <div className="max-w-xs text-xs text-red-800">{s.lastError}</div>}</td>
              <td className="td text-sm text-ink-2">{s.lastSeenAt ? ago(s.lastSeenAt) : "Never"}</td>
              <td className="td text-xs text-ink-2">{s.info.wordpress ? <>WordPress {s.info.wordpress} · PHP {s.info.php}{Object.entries(s.info.plugins ?? {}).map(([k, v]) => <div key={k}><code>{k}</code> {v}</div>)}</> : "—"}</td>
              <td className="td">{admin && <div className="flex flex-wrap justify-end gap-1">
                <form action={toggleSiteAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="enabled" value={String(!s.enabled)} /><button className="btn btn-sm">{s.enabled ? "Disable" : "Enable"}</button></form>
                <form action={rotateSiteSecretAction} className="flex gap-1"><input type="hidden" name="id" value={s.id} /><input name="confirm" className="input h-8 w-24 text-xs" placeholder="ROTATE" aria-label="Type ROTATE to confirm" /><button className="btn btn-sm">New secret</button></form>
              </div>}</td>
            </tr>))}
        </Table>
        {!sites.length && <p className="p-4 text-center text-sm text-ink-2">No sites yet.{admin ? " Add one below, then install the Core plugin on it." : ""}</p>}
      </Card>
      {admin && (
        <Card title="Add a site" className="mb-4">
          <form action={createSiteAction} className="grid max-w-3xl gap-3 sm:grid-cols-3">
            <Field label="Name"><input name="name" className="input" required minLength={2} maxLength={80} placeholder="Main website" /></Field>
            <Field label="Address" hint="https only. Must match the WordPress site address."><input name="url" type="url" className="input" required maxLength={300} placeholder="https://www.example.org" /></Field>
            <Field label="Environment"><select name="environment" className="input" defaultValue="sandbox"><option value="sandbox">Sandbox / staging</option><option value="production">Production</option></select></Field>
            <div className="sm:col-span-3"><button className="btn btn-primary">Add site and issue key</button></div>
          </form>
        </Card>
      )}
      <Card title="Plugins" className="mb-4">
        <Table head={["Plugin", "Version", "State", "What it does"]}>
          {PLUGINS.map((p) => (
            <tr key={p.slug}>
              <td className="td"><span className="text-sm font-medium text-ink">{p.name}</span><div className="text-xs text-ink-3"><code>{p.slug}</code></div></td>
              <td className="td text-sm">{p.version ?? "—"}</td>
              <td className="td"><Badge tone={STATE[p.state][0]}>{STATE[p.state][1]}</Badge>{p.phase && <div className="text-xs text-ink-3">Phase {p.phase}</div>}</td>
              <td className="td text-sm text-ink-2">{p.summary}{p.needs && <div className="text-xs text-ink-3">Needs: {p.needs}</div>}</td>
            </tr>))}
        </Table>
        <p className="mt-3 text-xs text-ink-2">Installable ZIP files are produced by <code>npm run build:plugins</code> into <code>wordpress-plugin/dist/</code>. Installation steps: <code>docs/WORDPRESS-PLUGINS.md</code>.</p>
      </Card>
      <Card title="Reported by sites">
        <Table head={["When", "Site", "Plugin", "Level", "Code", "Message"]} empty={!reports.length}>
          {reports.map((r) => <tr key={r.id}><td className="td text-sm text-ink-2">{fmt(r.at)}</td><td className="td text-sm">{nameOf.get(r.siteId)}</td><td className="td text-xs"><code>{r.plugin}</code></td><td className="td"><Badge tone={r.level === "error" ? "bad" : r.level === "warning" ? "warn" : "muted"}>{r.level}</Badge></td><td className="td text-xs"><code>{r.code}</code></td><td className="td max-w-md text-xs text-ink-2">{r.message}</td></tr>)}
        </Table>
        {!reports.length && <p className="p-4 text-center text-sm text-ink-2">Nothing reported. Sites send problems here so they are seen in one place.</p>}
      </Card>
    </>
  );
}
