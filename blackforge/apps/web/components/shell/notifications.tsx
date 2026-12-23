"use client";
import Link from "next/link";
import { useGet, useSend } from "@/lib/api";
import { ago, cx } from "@/lib/format";
import { useMe } from "@/lib/me";
import { Button, Dialog, Empty, Load } from "../ui";
export function Notifications({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe(), q = useGet<{ items: { id: string; title: string; body: string | null; href: string | null; read_at: string | null; created_at: string }[] }>(open ? "/notifications" : null);
  const read = useSend("POST", "/notifications/read", { refresh: ["/me", "/notifications"] });
  return <Dialog open={open} onClose={onClose} title="Notifications" footer={<Button disabled={!me.unread} busy={read.isPending} onClick={() => read.mutate({})}>Mark all as read</Button>}><Load q={q}>{(d) => d.items.length ? <ul className="-mx-2">{d.items.map((n) => { const body = <><span aria-hidden className={cx("mt-1 h-3.5 w-[3px] shrink-0 rounded-full", n.read_at ? "bg-line-strong" : "bg-cyan")} /><span className="min-w-0 flex-1"><span className="block text-label font-medium">{n.title}{!n.read_at && <span className="sr-only"> (unread)</span>}</span>{n.body && <span className="block text-label text-ink-2 [overflow-wrap:anywhere]">{n.body}</span>}<span className="text-cap text-ink-3">{ago(n.created_at)}</span></span></>; return <li key={n.id} className="border-b border-line last:border-0">{n.href ? <Link href={n.href} onClick={onClose} className="flex gap-3 rounded-sm px-2 py-3 hover:bg-hover">{body}</Link> : <div className="flex gap-3 px-2 py-3">{body}</div>}</li>; })}</ul> : <Empty title="No notifications">Alerts, finished jobs and reminders will appear here.</Empty>}</Load></Dialog>;
}
