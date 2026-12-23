import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { decidePublicationAction, rollbackPublicationAction, syncCatalogAction } from "@/app/catalog-actions";
import { Badge, Card, Notice, PageHeader, Stat, Table, ago, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { eligibility, lastGoodSync, lastSync, published, publishedVersion } from "@/modules/connect/catalog";
import type { PublicationChange } from "@/db/schema";

export const metadata = { title: "Sync & Publishing" };
export const dynamic = "force-dynamic";
const KIND = { course: "Courses", price: "Prices" } as const;
const TONE: Record<string, string> = { pending: "warn", approved: "ok", rejected: "muted", superseded: "muted", rolled_back: "bad" };
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v).length > 90 ? `${String(v).slice(0, 90)}…` : String(v));

function Diff({ c, kind }: { c: PublicationChange; kind: string }) {
  const keys = [...new Set([...Object.keys(c.before ?? {}), ...Object.keys(c.after ?? {})])].filter((k) => k !== "id" && JSON.stringify(c.before?.[k] ?? null) !== JSON.stringify(c.after?.[k] ?? null));
  const name = kind === "course" ? (c.after ?? c.before)?.title : `${(c.after ?? c.before)?.currency ?? ""} ${(c.after ?? c.before)?.amount ?? ""}`;
  return (
    <tr>
      <td className="td align-top"><Badge tone={c.type === "remove" ? "bad" : c.type === "add" ? "ok" : "warn"}>{c.type === "add" ? "New" : c.type === "remove" ? "Remove" : "Change"}</Badge></td>
      <td className="td align-top text-sm font-medium text-ink">{show(name)}<div className="text-xs font-normal text-ink-3"><code>{c.externalId.slice(0, 13)}</code></div></td>
      <td className="td text-xs text-ink-2">
        {c.type === "remove" ? "Will no longer be shown on websites." : keys.map((k) => (
          <div key={k}><span className="text-ink-3">{k.replaceAll("_", " ")}:</span> {c.type === "update" && <><s className="text-red-800">{show(c.before?.[k])}</s> → </>}<span className="text-ink">{show(c.after?.[k])}</span></div>
        ))}
      </td>
    </tr>
  );
}

export default async function Publishing({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("automation"), admin = can(user, "admin"), sp = await searchParams, db = await getDb();
  const envs = await db.select().from(schema.sources).where(eq(schema.sources.kind, "dataverse"));
  const pubs = await db.select().from(schema.publications).orderBy(desc(schema.publications.version)).limit(40);
  const pending = pubs.filter((p) => p.status === "pending"), now = new Date();
  const state = await Promise.all((["course", "price", "session"] as const).map(async (e) => ({ e, last: await lastSync(db, e), good: await lastGoodSync(db, e) })));
  const elig = { course: await eligibility(db, "course"), price: await eligibility(db, "price") };
  const live = { course: await published(db, "course"), price: await published(db, "price") }, ver = { course: await publishedVersion(db, "course"), price: await publishedVersion(db, "price") };
  const latestApproved = (k: string) => pubs.find((p) => p.kind === k && p.status === "approved")?.id;
  return (
    <>
      <PageHeader title="Sync & Publishing" description="Connect reads courses, prices and course dates from Dynamics through your mappings and holds them here. Nothing reaches a website until a person approves the changes shown below, and the latest approval can be rolled back. Course dates and places are operational data and are served with the time they were last read." />
      <Notice text={sp.notice} />
      {envs.some((e) => e.mode === "mock") && <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"><b>MOCK ENVIRONMENT</b> — the records below are synthetic examples, not read from Dynamics.</div>}
      <Card title="Synchronisation" className="mb-4">
        <Table head={["Data", "Last attempt", "Last successful read", "Records", ""]}>
          {state.map(({ e, last, good }) => (
            <tr key={e}>
              <td className="td text-sm font-medium text-ink">{e === "course" ? "Courses" : e === "price" ? "Prices" : "Course dates"}</td>
              <td className="td text-sm">{last ? <>{fmt(last.at)} <Badge tone={last.ok ? "ok" : "bad"}>{last.ok ? "ok" : "failed"}</Badge>{!last.ok && <div className="max-w-md text-xs text-red-800">{last.error}</div>}</> : <span className="text-ink-3">Never</span>}</td>
              <td className="td text-sm text-ink-2">{good ? ago(good.at) : "Never"}{good && now.getTime() - good.at.getTime() > 3 * 3600_000 && <> <Badge tone="warn">stale</Badge></>}</td>
              <td className="td text-sm tabular-nums">{good ? good.read : "—"}</td>
              <td className="td text-xs text-ink-3">{last && !last.ok ? "Kept the records from the last successful read." : ""}</td>
            </tr>))}
        </Table>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {envs.map((e) => <form key={e.id} action={syncCatalogAction}><input type="hidden" name="sourceId" value={e.id} /><button className="btn btn-sm">Sync now — {e.name}</button></form>)}
          <span className="text-xs text-ink-3">Runs hourly on its own once something is mapped. Read-only.</span>
        </div>
      </Card>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Courses on websites" value={live.course.length} hint={ver.course.version ? `Version ${ver.course.version}, ${fmt(ver.course.publishedAt)}` : "Nothing published yet"} basis="observed" />
        <Stat label="Prices on websites" value={live.price.length} hint={ver.price.version ? `Version ${ver.price.version}, ${fmt(ver.price.publishedAt)}` : "Nothing published yet"} basis="observed" />
        <Stat label="Waiting for approval" value={pending.reduce((n, p) => n + p.changes.length, 0)} tone={pending.length ? "warn" : "ok"} basis="observed" />
        <Stat label="Held back from websites" value={elig.course.excluded.length + elig.price.excluded.length} hint="See the reasons below" basis="observed" />
      </div>
      {(["course", "price"] as const).map((k) => elig[k].blocked && <div key={k} className="mb-4 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2"><b className="text-ink">{KIND[k]}:</b> {elig[k].blocked}</div>)}
      {pending.map((p) => (
        <Card key={p.id} title={`Preview: ${KIND[p.kind as "course" | "price"]} — ${p.changes.length} change${p.changes.length === 1 ? "" : "s"} waiting`} className="mb-4 border-amber-300">
          <p className="mb-2 text-sm text-ink-2">Proposed {fmt(p.createdAt)}. This is exactly what websites will receive if you approve.{p.kind === "price" && " Only prices whose audience is Public are ever included."}</p>
          <Table head={["", p.kind === "course" ? "Course" : "Price", "What changes"]}>{p.changes.map((c) => <Diff key={c.externalId} c={c} kind={p.kind} />)}</Table>
          {admin ? (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <form action={decidePublicationAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="approve" /><input type="hidden" name="count" value={p.changes.length} />
                <label className="text-xs text-ink-2">Type the number of changes to approve<input name="confirm" className="input mt-1 h-9 w-24" inputMode="numeric" required aria-label="Number of changes" /></label>
                <button className="btn btn-primary">Approve and publish</button>
              </form>
              <form action={decidePublicationAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="reject" /><button className="btn">Reject</button></form>
            </div>
          ) : <p className="mt-3 text-sm text-ink-3">A system administrator approves or rejects this.</p>}
        </Card>))}
      {!pending.length && <Card className="mb-4"><p className="text-sm text-ink-2">Nothing is waiting for approval.</p></Card>}
      <Card title="Held back, and why" className="mb-4">
        <Table head={["Type", "Record", "Reason"]} empty={!(elig.course.excluded.length + elig.price.excluded.length)}>
          {(["course", "price"] as const).flatMap((k) => elig[k].excluded.map((x) => <tr key={k + x.externalId}><td className="td text-sm">{k === "course" ? "Course" : "Price"}</td><td className="td text-sm text-ink">{x.name}</td><td className="td text-sm text-ink-2">{x.reason}</td></tr>))}
        </Table>
        {!(elig.course.excluded.length + elig.price.excluded.length) && <p className="p-3 text-sm text-ink-2">No synchronised record is being held back.</p>}
      </Card>
      <Card title="History">
        <Table head={["Version", "Type", "Changes", "State", "Decided", ""]} empty={!pubs.length}>
          {pubs.filter((p) => p.status !== "pending").map((p) => (
            <tr key={p.id}>
              <td className="td text-sm tabular-nums">{p.version}</td><td className="td text-sm">{KIND[p.kind as "course" | "price"]}</td><td className="td text-sm tabular-nums">{p.changes.length}</td>
              <td className="td"><Badge tone={TONE[p.status]}>{p.status.replace("_", " ")}</Badge>{p.note && <div className="max-w-xs text-xs text-ink-3">{p.note}</div>}</td>
              <td className="td text-sm text-ink-2">{fmt(p.decidedAt)}{p.decidedBy && <div className="text-xs text-ink-3">{p.decidedBy}</div>}</td>
              <td className="td">{admin && latestApproved(p.kind) === p.id && (
                <form action={rollbackPublicationAction} className="flex flex-wrap justify-end gap-1">
                  <input type="hidden" name="id" value={p.id} /><input name="reason" className="input h-8 w-36 text-xs" placeholder="Reason" aria-label="Reason for rollback" minLength={5} maxLength={200} required />
                  <input name="confirm" className="input h-8 w-28 text-xs" placeholder="ROLLBACK" aria-label="Type ROLLBACK to confirm" required /><button className="btn btn-sm">Roll back</button>
                </form>)}</td>
            </tr>))}
        </Table>
        {!pubs.length && <p className="p-3 text-sm text-ink-2">No publication yet.</p>}
      </Card>
    </>
  );
}
