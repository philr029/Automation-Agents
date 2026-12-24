import Link from "next/link";
import { ActionForm } from "@/components/client";
import { Figure, Head, LinkButton } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
import { fmtDate, gbp } from "@/lib/format";
import { winRate } from "@/lib/metrics";
import { dealStages } from "@/lib/modules";
import { moveDeal } from "../actions";
export const metadata = { title: "Pipeline" };
export default async function Page() {
  const s = await requirePlatform(), rows = await dbFor(s, (q) => q("select * from deals where archived_at is null and (stage not in ('won','lost') or closed_on > current_date - 90) order by expected_close nulls last")), open = rows.filter((r) => !["won", "lost"].includes(r.stage)), wr = winRate(rows as never);
  return <><Head title="Pipeline" intro="Open deals, and those closed in the last 90 days." actions={<><LinkButton kind="secondary" href="/admin/deals">As a list</LinkButton><LinkButton href="/admin/deals/new">Add deal</LinkButton></>} /><div className="panel mb-6 grid grid-cols-2 gap-6 p-5 sm:grid-cols-4"><Figure label="Open deals" value={open.length} /><Figure label="Open value" value={gbp(open.reduce((t, r) => t + r.value, 0))} /><Figure label="Weighted value" value={gbp(open.reduce((t, r) => t + (r.value * r.probability) / 100, 0))} note="Value times probability" /><Figure label="Win rate" value={wr === null ? "None yet" : `${wr}%`} note="Won out of closed" /></div>
    <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">{dealStages.map((g, i) => { const list = rows.filter((r) => r.stage === g.value), next = dealStages[i + 1]; return <section key={g.value} className="rounded-panel bg-sunken p-3"><h2 className="mb-2 flex justify-between px-1 !text-base"><span>{g.label}</span><span className="font-normal text-muted">{list.length}</span></h2><ul className="grid gap-2">{list.map((r) => <li key={r.id} className="panel p-3"><Link className="link font-display font-medium" href={`/admin/deals/${r.id}`}>{r.title}</Link><p className="small">{r.client_name}</p><p className="mt-1 flex justify-between text-[0.92rem]"><span>{gbp(r.value)}</span><span className="text-muted">{fmtDate(r.closed_on ?? r.expected_close)}</span></p>{next && !["won", "lost"].includes(g.value) && <div className="mt-2 flex flex-wrap gap-1"><ActionForm inline kind="quiet" hideOk action={moveDeal.bind(null, r.id, next.value)} submit={<>Move to {next.label.toLowerCase()}<span className="sr-only">: {r.title}</span></>} />{next.value !== "won" && <ActionForm inline kind="quiet" hideOk action={moveDeal.bind(null, r.id, "lost")} submit={<>Lost<span className="sr-only">: {r.title}</span></>} />}</div>}</li>)}{!list.length && <li className="small px-1 py-2">None</li>}</ul></section>; })}</div></>;
}
