import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Notice, PageHeader, Pager, Table, fmt } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { verifyAuditChain } from "@/lib/store";

export const metadata = { title: "Audit Logs" };
const SIZE = 100;

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser("audit");
  const sp = await searchParams, db = await getDb(), a = schema.auditLog;
  const page = Math.max(1, Number(sp.page) || 1), q = (sp.q ?? "").slice(0, 80), actor = (sp.actor ?? "").slice(0, 120);
  const esc = (s: string) => s.replace(/[\\%_]/g, "\\$&");
  const where = and(q ? ilike(a.action, `%${esc(q)}%`) : undefined, actor ? eq(a.actor, actor) : undefined);
  const rows = await db.select().from(a).where(where).orderBy(desc(a.seq)).limit(SIZE).offset((page - 1) * SIZE);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(a).where(where);
  const chain = await verifyAuditChain(db);
  return (
    <>
      <PageHeader title="Audit Logs" description="Every sign-in, decision, configuration change and automated action. Entries are append-only and chained by hash so tampering is detectable." />
      <Notice tone={chain.ok ? "info" : "bad"} text={chain.ok ? `Integrity check passed: ${chain.rows} entries form an unbroken chain${chain.anchoredAfterSeq ? `, continuing from a retention anchor after entry ${chain.anchoredAfterSeq} (${chain.removed} older entries were removed under the retention setting)` : ""}.` : `Integrity check FAILED at entry ${chain.brokenAtSeq}. The log has been altered outside the application — treat as a security incident.`} />
      <form className="mb-3 flex flex-wrap items-end gap-2">
        <label><span className="label">Action contains</span><input name="q" className="input" defaultValue={q} /></label>
        <label><span className="label">Actor (exact)</span><input name="actor" className="input" defaultValue={actor} /></label>
        <button className="btn">Filter</button>
        <a className="btn" href={`/api/export/audit?${new URLSearchParams({ ...(q ? { q } : {}), ...(actor ? { actor } : {}) })}`}>Export CSV</a>
      </form>
      <Table head={["#", "When (UK time)", "Actor", "Action", "Subject", "Detail"]} empty={!rows.length}>
        {rows.map((r) => (
          <tr key={r.seq}><td className="td text-slate-400">{r.seq}</td><td className="td whitespace-nowrap">{fmt(r.at)}</td><td className="td">{r.actor}</td><td className="td font-mono text-xs">{r.action}</td>
            <td className="td text-xs">{r.entityType ? `${r.entityType} ${r.entityId?.slice(0, 13) ?? ""}` : "—"}</td><td className="td max-w-xl break-words font-mono text-xs text-slate-600">{JSON.stringify(r.detail).slice(0, 400)}</td></tr>
        ))}
      </Table>
      <Pager page={page} total={n} size={SIZE} params={{ q: q || undefined, actor: actor || undefined }} />
    </>
  );
}
