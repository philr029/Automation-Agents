import { ActionForm } from "@/components/client";
import { Empty } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { asService } from "@/lib/db";
import { orgRoles, type OrgRole } from "@/lib/roles";
import { logout, switchOrg } from "../../actions";
export const metadata = { title: "Your organisations", robots: { index: false } };
export default async function Page() { const s = await requireUser(), list = await asService((q) => q("select o.id, o.name, m.role from memberships m join organisations o on o.id = m.org_id where m.user_id = $1 and m.active order by o.name", [s.userId]));
  return <div className="max-w-xl"><h1>Your organisations</h1>{list.length ? <ul className="mt-6 divide-y border-y">{list.map((o) => <li key={o.id} className="flex items-center justify-between gap-4 py-3"><div><p className="font-display font-medium">{o.name}</p><p className="small">{orgRoles[o.role as OrgRole]}</p></div><ActionForm action={switchOrg} inline kind={o.id === s.org?.id ? "secondary" : "primary"} submit={<>Open<span className="sr-only"> {o.name}</span></>}><input type="hidden" name="org" value={o.id} /></ActionForm></li>)}</ul> : <div className="mt-6"><Empty title="You are not in an organisation yet">Ask your administrator to invite {s.email}.</Empty></div>}<form action={logout} className="mt-6"><button className="link min-h-11">Sign out</button></form></div>; }
