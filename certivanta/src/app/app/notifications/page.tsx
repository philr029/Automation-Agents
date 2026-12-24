import Link from "next/link";
import { ActionForm } from "@/components/client";
import { Empty, Head, Status } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { readAll } from "../actions";
export const metadata = { title: "Notifications" };
export default async function Page() { const s = await requireOrg(), rows = await dbFor(s, (q) => q("select * from notifications order by created_at desc limit 100")); return <><Head title="Notifications" actions={rows.some((r) => !r.read_at) && <ActionForm inline kind="secondary" action={readAll} submit="Mark all as read" />} />{rows.length ? <ul className="panel divide-y">{rows.map((n) => <li key={n.id} className="flex items-start justify-between gap-4 px-5 py-4"><div><p className={n.read_at ? "" : "font-display font-medium"}>{n.href ? <Link className="link" href={n.href}>{n.title}</Link> : n.title}</p><p className="text-[0.95rem] text-muted">{n.body}</p><p className="small mt-0.5">{fmtDateTime(n.created_at)}</p></div>{!n.read_at && <Status tone="info">New</Status>}</li>)}</ul> : <Empty title="Nothing new">Reminders and requests for you appear here.</Empty>}</>; }
