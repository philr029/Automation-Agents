import { notFound } from "next/navigation";
import { ActionForm, Select } from "@/components/client";
import { ReplyBox } from "@/components/reply-box";
import { Thread } from "@/components/thread";
import { Head, Panel, Status } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { isId } from "@/lib/records";
import { slaText } from "@/lib/status";
import { replyTicket, setTicket } from "../../actions";
export const metadata = { title: "Ticket" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params, s = await requirePlatform(); if (!isId(id)) notFound(); const d = await dbFor(s, async (q) => ({ t: (await q("select * from tickets where id = $1", [id]))[0], m: await q("select * from ticket_messages where ticket_id = $1 order by created_at", [id]), team: await q("select id as value, name as label from users where platform_role is not null order by name"), tpl: await q("select id, title, body from response_templates where archived_at is null order by title") })); if (!d.t) notFound(); const { t } = d, x = slaText(t as never);
  return <><Head crumbs={[{ href: "/admin/tickets", label: "Helpdesk" }, { label: t.ref }]} title={t.subject} intro={<span className="flex flex-wrap items-center gap-2">{x && <Status tone={x[1]}>{x[0]}</Status>}<span>{t.requester_email}, raised {fmtDateTime(t.created_at)}. First reply due {fmtDateTime(t.first_response_due)}.</span></span>} /><div className="grid items-start gap-6 lg:grid-cols-[1fr_19rem]"><div className="grid gap-6"><Thread rows={d.m.map((m) => ({ ...m, file_name: m.file_id ? "attachment (customer only)" : null, file_id: null }))} userId={s.userId} me={(m) => m.author_id !== t.requester_id} /><Panel title="Reply"><ReplyBox action={replyTicket.bind(null, id)} templates={d.tpl as never} /></Panel></div><Panel title="Manage"><ActionForm action={setTicket.bind(null, id)} submit="Save"><Select name="status" label="Status" options={[["open", "Open"], ["waiting", "Waiting for customer"], ["resolved", "Resolved"], ["closed", "Closed"]].map(([value, label]) => ({ value: value!, label: label! }))} defaultValue={t.status} /><Select name="priority" label="Priority" options={["low", "normal", "high", "urgent"].map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) }))} defaultValue={t.priority} /><Select name="assignee" label="Assigned to" blank="Nobody yet" options={d.team as never} defaultValue={t.assignee_id ?? ""} /></ActionForm></Panel></div></>; }
