import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { acknowledgeNotification } from "@/app/ops-actions";
import { getDb, schema } from "@/db/client";
import { Badge, Notice, PageHeader, Stat, fmtLocal } from "@/components/ui";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { NOTIFICATION_KINDS, type NotificationKind } from "@/modules/notifications";

export const metadata = { title: "Notification Centre" };
const TONE: Record<string, string> = { critical: "bad", warning: "warn", info: "info" };

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), st = await getSettings(db);
  const tab = sp.tab === "acknowledged" ? "acknowledged" : "open", review = can(user, "review"), tz = st.scheduling.timezone;
  const open = await db.select().from(schema.notifications).where(eq(schema.notifications.status, "open")).orderBy(desc(schema.notifications.lastAt)).limit(300);
  const done = tab === "acknowledged" ? await db.select().from(schema.notifications).where(eq(schema.notifications.status, "acknowledged")).orderBy(desc(schema.notifications.acknowledgedAt)).limit(200) : [];
  const rows = tab === "open" ? open : done, mail = st.notifications.email;
  return (
    <>
      <PageHeader title="Notification Centre" description="Alerts raised by SLA clocks, failing connections, failed jobs and approvals. A repeating condition is counted on one alert rather than repeated; after it is acknowledged it stays quiet for the cooldown." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open alerts" value={open.length} tone={open.length ? "warn" : "ok"} href="/notifications" />
        <Stat label="Critical" value={open.filter((n) => n.severity === "critical").length} tone={open.some((n) => n.severity === "critical") ? "bad" : undefined} />
        <Stat label="Cooldown after acknowledgement" value={`${st.notifications.cooldownMinutes} min`} hint="Set in Administration" />
        <Stat label="Email delivery" value={mail.enabled ? `${mail.minSeverity} and above` : "Off"} hint={mail.enabled ? (st.reports.senderMailbox ? `From ${st.reports.senderMailbox}` : "No sender mailbox configured, so nothing is sent") : "In-app only. Microsoft Teams delivery is not built yet."} />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Link className={tab === "open" ? "btn btn-primary btn-sm" : "btn btn-sm"} href="/notifications">Open ({open.length})</Link>
        <Link className={tab === "acknowledged" ? "btn btn-primary btn-sm" : "btn btn-sm"} href="/notifications?tab=acknowledged">Acknowledged</Link>
        {review && tab === "open" && open.length > 1 && <form action={acknowledgeNotification} className="ml-auto">{open.map((n) => <input key={n.id} type="hidden" name="id" value={n.id} />)}<button className="btn btn-sm">Acknowledge all {open.length}</button></form>}
      </div>
      <ul className="space-y-2">
        {rows.map((n) => (
          <li key={n.id} className="card p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium">{n.link ? <Link className="link" href={n.link}>{n.title}</Link> : n.title}</div>
                {n.body && <p className="mt-0.5 text-sm text-slate-700">{n.body}</p>}
                <p className="mt-1 text-xs text-slate-500">
                  {NOTIFICATION_KINDS[n.kind as NotificationKind] ?? n.kind}{n.department ? ` · ${n.department}` : ""} · first {fmtLocal(n.firstAt, tz)}{n.count > 1 ? ` · seen ${n.count} times, last ${fmtLocal(n.lastAt, tz)}` : ""}
                  {n.suppressed > 0 ? ` · ${n.suppressed} repeat${n.suppressed > 1 ? "s" : ""} held back during cooldown` : ""}
                  {n.acknowledgedAt ? ` · acknowledged ${fmtLocal(n.acknowledgedAt, tz)} by ${n.acknowledgedBy === "system:cleared" ? "the system (condition cleared)" : n.acknowledgedBy}` : ""}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{n.delivery.map((d) => `${d.channel.replace("_", "-")}: ${d.ok ? "delivered" : "not delivered"} — ${d.detail}`).join(" · ")}</p>
              </div>
              <div className="flex items-center gap-2"><Badge tone={TONE[n.severity]}>{n.severity}</Badge>
                {review && n.status === "open" && <form action={acknowledgeNotification}><input type="hidden" name="id" value={n.id} /><button className="btn btn-sm">Acknowledge</button></form>}</div>
            </div>
          </li>
        ))}
      </ul>
      {!rows.length && <p className="card p-6 text-center text-sm text-slate-500">{tab === "open" ? "No open alerts." : "Nothing acknowledged yet."}</p>}
      <p className="mt-3 text-xs text-slate-500">Times are UK time ({tz}).</p>
    </>
  );
}
