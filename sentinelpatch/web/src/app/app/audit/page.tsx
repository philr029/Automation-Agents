import { Card, Empty, Head, Pager, Scroll } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { fmtTime } from "@/lib/format";
export const metadata = { title: "Audit log" };
export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const s = await requireOrg(["org_admin", "auditor"]), sp = await searchParams, page = Math.max(1, Number(sp.page) || 1), size = 50, x = await dbFor(s, async (q) => ({ n: (await q<any>("select count(*)::int n from audit_log where org_id = $1", [s.org.id]))[0]!.n, rows: await q<any>("select * from audit_log where org_id = $1 order by at desc, id desc limit $2 offset $3", [s.org.id, size, (page - 1) * size]) }));
  return <><Head title="Audit log" intro="Who did what, and when. Entries cannot be edited or removed." /><Card pad={false}>{x.rows.length ? <Scroll label="Audit log"><table className="tbl"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Details</th></tr></thead><tbody>{x.rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap">{fmtTime(r.at)}</td><td>{r.actor}</td><td className="font-medium">{r.action.replace(/[._]/g, " ")}</td><td className="small break-all">{Object.entries(r.detail).map(([k, v]) => `${k}: ${v}`).join(", ") || r.entity_id}</td></tr>)}</tbody></table></Scroll> : <Empty title="Nothing recorded yet" />}<Pager page={page} total={x.n} size={size} params={sp} /></Card></>;
}
