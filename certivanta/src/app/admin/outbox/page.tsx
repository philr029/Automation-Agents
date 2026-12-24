import { ActionForm } from "@/components/client";
import { Empty, Head, Note, Status } from "@/components/ui";
import { requirePlatform } from "@/lib/auth";
import { asService } from "@/lib/db";
import { emailLive } from "@/lib/email";
import { fmtDateTime } from "@/lib/format";
import { sendOutbox } from "../actions";
export const metadata = { title: "Email outbox" };
export default async function Page() { await requirePlatform(true); const rows = await asService((q) => q("select id, recipient, subject, body, status, created_at from outbox order by created_at desc limit 100")), live = emailLive(); return <><Head title="Email outbox" actions={live && <ActionForm inline kind="secondary" action={sendOutbox} submit="Send waiting messages" />} /><div className="mb-6">{live ? <Note tone="good">An email provider is connected.</Note> : <Note tone="warn" title="Nothing is being sent">No email provider is connected, so messages are only stored here. See DEPLOYMENT.md.</Note>}</div>{rows.length ? <ul className="panel divide-y">{rows.map((m) => <li key={m.id} className="p-4"><details><summary className="flex min-h-6 flex-wrap items-center justify-between gap-3"><span><span className="font-display font-medium">{m.subject}</span><span className="small block">To {m.recipient}, {fmtDateTime(m.created_at)}</span></span><Status tone={m.status === "sent" ? "good" : m.status === "failed" ? "bad" : "neutral"}>{m.status === "captured" ? "Stored, not sent" : m.status}</Status></summary><p className="mt-3 max-w-[70ch] whitespace-pre-wrap break-words">{m.body.replace(/(token=)[\w-]+/g, "$1[hidden]")}</p></details></li>)}</ul> : <Empty title="No messages yet" />}</>; }
