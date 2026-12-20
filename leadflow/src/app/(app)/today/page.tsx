import Link from "next/link";
import { ChevronRight, CircleCheck, Gauge, Search } from "lucide-react";
import { getDb } from "@/db/client";
import { Notice, ago } from "@/components/ui";
import { ROLE_LABELS } from "@/domain/types";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { todayQueue } from "@/modules/today";

export const metadata = { title: "Today" };
export const dynamic = "force-dynamic";

/** The phone home screen: one column, large touch targets, only what is waiting for this person. */
export default async function Today({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), st = await getSettings(db);
  const q = await todayQueue(db, user), now = new Date();
  const first = (user.name || user.email).split(/[ @]/)[0];
  return (
    <div className="mx-auto max-w-xl">
      <header className="mb-5">
        <p className="text-sm text-ink-2">{new Intl.DateTimeFormat("en-GB", { timeZone: st.scheduling.timezone, weekday: "long", day: "numeric", month: "long" }).format(now)}</p>
        <h1 className="mt-0.5 text-[28px] leading-tight font-bold tracking-[-0.02em] text-ink">Hello, {first}</h1>
        <p className="mt-1 text-sm text-ink-2">{user.roles.map((r) => ROLE_LABELS[r]).join(", ")} · {q.waiting === 0 ? "nothing waiting for you" : `${q.waiting} waiting for you`}</p>
      </header>
      <Notice text={sp.notice} />

      {q.clear && (
        <div className="card mb-4 flex items-center gap-3 p-4"><CircleCheck className="size-6 shrink-0 text-positive" aria-hidden /><p className="text-sm text-ink">All clear. Nothing is waiting, and every connection is reporting.</p></div>
      )}

      <section aria-label="Needs attention" className="mb-5 grid grid-cols-2 gap-3">
        {q.watch.map((w) => (
          <Link key={w.label} href={w.href} className="card flex min-h-[88px] flex-col justify-between p-4 active:bg-surface-2">
            <span className="text-xs font-medium text-ink-2">{w.label}</span>
            <span className={`text-[28px] leading-none font-semibold tabular-nums ${w.value === 0 ? "text-ink" : w.tone === "bad" ? "text-negative" : "text-warning"}`}>{w.value}</span>
          </Link>
        ))}
        <p className="col-span-2 text-xs text-ink-3">Counted from records in the last 30 days.</p>
      </section>

      {q.sections.map((s) => (
        <section key={s.key} aria-labelledby={`today-${s.key}`} className="card mb-4 overflow-hidden">
          <Link href={s.href} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 active:bg-surface-2">
            <h2 id={`today-${s.key}`} className="text-base font-semibold text-ink">{s.title}</h2>
            <span className="flex items-center gap-1.5 text-sm text-ink-2">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${s.count ? "bg-warning-soft text-warning" : "bg-surface-2 text-ink-2"}`}>{s.count}<span className="sr-only"> waiting</span></span>
              <ChevronRight className="size-4" aria-hidden />
            </span>
          </Link>
          {s.items.length === 0 ? <p className="border-t border-line px-4 py-4 text-sm text-ink-2">{s.empty}</p> : (
            <ul>
              {s.items.map((i) => (
                <li key={i.id} className="border-t border-line">
                  <Link href={s.href} className="flex min-h-14 items-center gap-3 px-4 py-3 active:bg-surface-2">
                    <span aria-hidden className={`size-2 shrink-0 rounded-full ${i.tone === "bad" ? "bg-negative" : i.tone === "warn" ? "bg-warning" : "bg-accent"}`} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{i.title}</span><span className="block truncate text-xs text-ink-2">{i.detail}</span></span>
                    <span className="shrink-0 text-xs text-ink-3">{ago(i.at, now.getTime())}</span>
                  </Link>
                </li>
              ))}
              {s.count > s.items.length && <li className="border-t border-line"><Link href={s.href} className="flex min-h-12 items-center justify-center px-4 text-sm font-medium text-accent active:bg-surface-2">See all {s.count}</Link></li>}
            </ul>
          )}
        </section>
      ))}

      <nav aria-label="More" className="grid grid-cols-2 gap-3">
        <Link href="/" className="btn min-h-12"><Gauge className="size-4" aria-hidden />Command Centre</Link>
        <Link href="/search" className="btn min-h-12"><Search className="size-4" aria-hidden />Search</Link>
      </nav>
    </div>
  );
}
