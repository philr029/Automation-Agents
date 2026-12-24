import Link from "next/link";
import { revokeCode } from "@/app/actions";
import { ActionForm } from "@/components/form";
import { Badge, Card, Empty, Head, Scroll } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { CodeForm } from "./form";
export const metadata = { title: "Add devices" };
export default async function Enrol() {
  const s = await requireOrg(["org_admin", "technician"]), x = await dbFor(s, async (q) => ({ t: await q<any>("select id, label, max_uses, uses, expires_at, revoked_at, expires_at < now() expired from enrolment_tokens where org_id = $1 order by created_at desc limit 50", [s.org.id]), g: (await q<any>("select id, name from device_groups where org_id = $1 order by name", [s.org.id])).map((g): [string, string] => [g.id, g.name]) }));
  return <><Head title="Add devices" intro="Only enrol computers your organisation owns or is allowed to manage." /><div className="grid gap-5 xl:grid-cols-2"><Card title="1. Install the agent"><p>Download the agent for Windows, macOS or Linux, and install it with administrator rights. It shows in the list of installed programs and can be removed at any time.</p><Link className="btn btn-secondary mt-4" href="/downloads">Agent downloads</Link><h3 className="mt-6">What it reads</h3><p className="mt-1 text-muted">System version, installed programs, updates, disk encryption, firewall, malware protection, Secure Boot and restart times. It never reads files, passwords or browsing history, and it cannot run commands sent from here.</p></Card><Card title="2. Create an enrolment code"><CodeForm groups={x.g} /></Card></div>
    <Card className="mt-5" title="Enrolment codes" pad={false}>{x.t.length ? <Scroll label="Enrolment codes"><table className="tbl"><thead><tr><th scope="col">Label</th><th scope="col">Used</th><th scope="col">Expires</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody>{x.t.map((t) => { const live = !t.revoked_at && !t.expired && t.uses < t.max_uses; return <tr key={t.id}><td className="font-medium">{t.label}</td><td className="num">{t.uses} of {t.max_uses}</td><td>{fmtDate(t.expires_at)}</td><td><Badge tone={live ? "good" : "none"}>{live ? "Active" : t.revoked_at ? "Cancelled" : t.uses >= t.max_uses ? "Used" : "Expired"}</Badge></td><td>{live && <ActionForm action={revokeCode} submit="Cancel" secondary hidden={{ id: t.id }} />}</td></tr>; })}</tbody></table></Scroll> : <Empty title="No codes yet" />}</Card></>;
}
