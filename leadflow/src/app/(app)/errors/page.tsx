import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { discardJobAction, replayJobAction } from "@/app/connect-actions";
import { Badge, Card, Notice, PageHeader, Stat, Table, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { deadLetters, queueDepth } from "@/modules/connect/deadLetters";

export const metadata = { title: "Error Management" };
export const dynamic = "force-dynamic";

export default async function Errors({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser(), operate = can(user, "automation");
  // Auditors may read it; automation administrators may read and act on it.
  if (!operate && !can(user, "audit")) redirect(`/?notice=${encodeURIComponent("You do not have permission to do that. Ask a LeadFlow administrator if you need access.")}`);
  const sp = await searchParams, db = await getDb();
  const rows = await deadLetters(db), depth = await queueDepth(db);
  const dead = rows.filter((r) => r.status === "dead"), aside = rows.filter((r) => r.status === "discarded");
  return (
    <>
      <PageHeader title="Error Management" description="Background jobs that failed every attempt are held here instead of being lost. Each was retried with increasing delays first. Replay one once its cause is fixed, or set it aside with a reason. Nothing is replayed automatically." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Waiting to run" value={depth.queued} basis="observed" />
        <Stat label="Running now" value={depth.running} basis="observed" />
        <Stat label="Failed, needs a decision" value={depth.dead} tone={depth.dead ? "bad" : "ok"} basis="observed" />
        <Stat label="Set aside (last 30 days)" value={aside.length} basis="observed" />
      </div>
      <Card title="Failed jobs" className="mb-4">
        <Table head={["Job", "Failed", "Attempts", "Last error", ""]} empty={!dead.length}>
          {dead.map((j) => (
            <tr key={j.id}>
              <td className="td"><span className="text-sm font-medium text-ink">{j.type.replaceAll("_", " ")}</span><div className="text-xs text-ink-3"><code>{j.id.slice(0, 8)}</code></div></td>
              <td className="td text-sm text-ink-2">{fmt(j.finishedAt)}</td>
              <td className="td text-sm">{j.attempts} of {j.maxAttempts}</td>
              <td className="td max-w-md text-xs text-red-800">{j.lastError ?? "—"}</td>
              <td className="td">{operate && <div className="flex flex-wrap justify-end gap-1">
                <form action={replayJobAction}><input type="hidden" name="id" value={j.id} /><button className="btn btn-sm">Replay</button></form>
                <form action={discardJobAction} className="flex gap-1"><input type="hidden" name="id" value={j.id} /><input name="reason" className="input h-8 w-40 text-xs" placeholder="Reason" aria-label="Reason for setting aside" minLength={5} maxLength={200} required /><button className="btn btn-sm">Set aside</button></form>
              </div>}</td>
            </tr>))}
        </Table>
        {!dead.length && <p className="p-4 text-center text-sm text-ink-2">No failed jobs. Jobs that fail are retried after 1, 2, 4 and 8 minutes before they arrive here.</p>}
      </Card>
      {aside.length > 0 && (
        <Card title="Set aside">
          <Table head={["Job", "Failed", "Last error"]}>
            {aside.map((j) => <tr key={j.id}><td className="td text-sm">{j.type.replaceAll("_", " ")} <Badge>set aside</Badge></td><td className="td text-sm text-ink-2">{fmt(j.finishedAt)}</td><td className="td max-w-md text-xs text-ink-2">{j.lastError ?? "—"}</td></tr>)}
          </Table>
        </Card>
      )}
    </>
  );
}
