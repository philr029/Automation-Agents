import { notFound } from "next/navigation";
import { ActionForm, Area } from "@/components/client";
import { Thread } from "@/components/thread";
import { Head, Panel, Status } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { isId } from "@/lib/records";
import { ticketStatus } from "@/lib/status";
import { replyTicket } from "../actions";
export const metadata = { title: "Support request" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params, s = await requireOrg(); if (!isId(id)) notFound(); const d = await dbFor(s, async (q) => ({ t: (await q("select * from tickets where id = $1 and org_id = $2", [id, s.org.id]))[0], m: await q("select m.*, f.name as file_name from ticket_messages m left join files f on f.id = m.file_id where ticket_id = $1 and not internal order by m.created_at", [id]) })); if (!d.t) notFound();
  return <><Head crumbs={[{ href: "/app/support", label: "Support" }, { label: d.t.ref }]} title={d.t.subject} intro={<Status tone={ticketStatus[d.t.status]?.[1]}>{ticketStatus[d.t.status]?.[0]}</Status>} /><div className="grid gap-6"><Thread rows={d.m} userId={s.userId} me={(m) => m.author_id === s.userId} /><Panel title="Reply"><ActionForm action={replyTicket.bind(null, id)} submit="Send"><Area name="body" label="Message" required /></ActionForm></Panel></div></>; }
