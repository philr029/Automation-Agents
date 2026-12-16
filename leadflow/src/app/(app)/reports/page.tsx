import Link from "next/link";
import { desc } from "drizzle-orm";
import { generateReport } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Notice, PageHeader, Table, fmt } from "@/components/ui";
import type { DailyReport } from "@/reports/daily";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Daily Reports" };
export const DELIVERY: Record<string, [string, string]> = { sent: ["Emailed", "ok"], mock: ["Not emailed (mock mode)", "muted"], not_sent: ["Not emailed", "muted"], failed: ["Email failed", "bad"] };

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb();
  const rows = await db.select().from(schema.reports).orderBy(desc(schema.reports.reportDate)).limit(120);
  const st = (await getSettings(db)).reports;
  const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Daily Reports" description={`A summary of each day is generated at ${String(st.sendHourUtc).padStart(2, "0")}:00 UTC and emailed through Microsoft 365 to ${st.recipients.length ? st.recipients.join(", ") : "nobody yet — add recipients in Administration"}.`} />
      <Notice text={sp.notice} />
      {can(user, "review") && (
        <Card title="Generate a report" className="mb-4">
          <form action={generateReport} className="flex flex-wrap items-end gap-3">
            <label><span className="label">Day (UTC)</span><input type="date" name="date" className="input" defaultValue={yesterday} max={new Date().toISOString().slice(0, 10)} required /></label>
            <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" name="send" value="true" /> Also email it to the recipients</label>
            <button className="btn btn-primary">Generate</button>
          </form>
          <p className="mt-2 text-xs text-slate-500">Generating a day again replaces the stored report for that day.</p>
        </Card>
      )}
      <Table head={["Day", "Generated (UTC)", "Enquiries", "Outstanding", "Complete?", "Delivery", ""]} empty={!rows.length}>
        {rows.map((r) => { const d = r.data as unknown as DailyReport, [label, tone] = DELIVERY[r.delivery] ?? [r.delivery, "muted"]; return (
          <tr key={r.id}><td className="td"><Link className="link" href={`/reports/${r.id}`}>{r.reportDate}</Link></td><td className="td whitespace-nowrap">{fmt(r.generatedAt)}</td><td className="td">{d.totals.uniqueEnquiries}</td><td className="td">{d.outstanding.length}</td>
            <td className="td">{d.complete ? <Badge tone="ok">Complete</Badge> : <Badge tone="bad">Incomplete — source failure</Badge>}</td><td className="td"><Badge tone={tone}>{label}</Badge><div className="text-xs text-slate-500">{r.deliveryDetail}</div></td>
            <td className="td"><a className="link" href={`/api/reports/${r.id}/csv`}>CSV</a></td></tr>
        ); })}
      </Table>
    </>
  );
}
