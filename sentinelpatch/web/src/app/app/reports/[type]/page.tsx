import { notFound } from "next/navigation";
import { Card, Head, Notice, Scroll } from "@/components/ui";
import { requireOrg } from "@/lib/auth";
import { plural } from "@/lib/format";
import { buildReport, reportTypes, type ReportType } from "@/lib/reports";
export const metadata = { title: "Report" };
export default async function ReportPage({ params }: { params: Promise<{ type: string }> }) {
  const s = await requireOrg(), { type } = await params; if (!Object.hasOwn(reportTypes, type)) notFound(); const r = await buildReport(s, type as ReportType);
  return <><Head back={["/app/reports", "All reports"]} title={r.title} intro={r.intro} actions={<><a className="btn btn-primary" href={`/api/reports/${type}.pdf`}>Download PDF</a><a className="btn btn-secondary" href={`/api/reports/${type}.csv`}>Download CSV</a></>} />
    {r.stats.length > 0 && <dl className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-6">{r.stats.map(([k, v]) => <div key={k} className="card flex flex-col p-4"><dt className="order-2 text-sm text-muted">{k}</dt><dd className="num text-2xl font-semibold">{v}</dd></div>)}</dl>}
    <div className="grid gap-5">{r.sections.map((x) => <Card key={x.title} title={x.title} pad={false}>{x.rows.length ? <Scroll label={x.title}><table className="tbl"><thead><tr>{x.head.map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{x.rows.slice(0, 100).map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} className={j ? "num" : "font-medium"}>{c}</td>)}</tr>)}</tbody></table></Scroll> : <p className="p-5 text-muted">Nothing to show.</p>}{x.rows.length > 100 && <p className="small border-t border-line px-5 py-3">Showing 100 of {plural(x.rows.length, "row")}. Download the report for all of them.</p>}</Card>)}<Notice>{r.notes.map((n) => <p key={n}>{n}</p>)}</Notice></div></>;
}
