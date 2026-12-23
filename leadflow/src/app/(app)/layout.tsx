import { cookies } from "next/headers";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Logo } from "@/components/logo";
import { MobileNav, Nav } from "@/components/nav";
import { ThemeSwitch } from "@/components/theme-switch";
import { brand, type ThemeChoice } from "@/lib/brand";
import { env } from "@/lib/env";
import { requireUser } from "@/lib/session";
import { ROLE_LABELS } from "@/domain/types";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("view");
  const db = await getDb();
  const [{ n: pending }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.actions).where(eq(schema.actions.status, "pending"));
  const [{ n: alerts }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.notifications).where(eq(schema.notifications.status, "open"));
  const srcs = await db.select({ mode: schema.sources.mode, status: schema.sources.status, enabled: schema.sources.enabled, name: schema.sources.name }).from(schema.sources);
  const mock = srcs.filter((s) => s.mode === "mock").length, failing = srcs.filter((s) => s.enabled && s.status === "failed");
  const st = await getSettings(db);
  const stored = (await cookies()).get(brand.themeCookie)?.value;
  const theme: ThemeChoice = stored === "light" || stored === "dark" ? stored : "system";
  const footer = (
    <div className="border-t border-line px-4 py-3 text-xs text-ink-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0"><div className="truncate font-medium text-ink">{user.name || user.email}</div><div className="truncate">{user.roles.map((r) => ROLE_LABELS[r]).join(", ")} · {env.leadflowEnv}</div></div>
        <ThemeSwitch current={theme} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3"><form action="/api/auth/logout" method="post"><button className="underline hover:text-ink">Sign out</button></form><a href="/install" className="underline hover:text-ink">Install app</a></div>
    </div>
  );
  return (
    <div className="lg:flex lg:min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">Skip to content</a>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <div className="border-b border-line px-4 py-3.5"><Logo /></div>
        <Nav pending={pending} alerts={alerts} />
        {footer}
      </aside>
      <MobileNav pending={pending} alerts={alerts} footer={footer}><Logo compact /></MobileNav>
      <div className="min-w-0 flex-1">
        {env.isDemo && <div className="border-b border-amber-300 bg-amber-100 px-4 py-1.5 text-xs font-medium text-amber-900 lg:px-6">DEMO — synthetic data only. Nothing here is connected to Dynamics, a mailbox or a website, nothing is sent anywhere, and changes are lost when the demo resets.</div>}
        {mock > 0 && !env.isDemo && <div className="border-b border-amber-300 bg-amber-100 px-4 py-1.5 text-xs font-medium text-amber-900 lg:px-6">MOCK DATA — {mock} of {srcs.length} source connections use synthetic records. Nothing shown from them comes from a real system.</div>}
        {st.automation.killSwitch && <div className="border-b border-red-300 bg-red-100 px-4 py-1.5 text-xs font-medium text-red-900 lg:px-6">EMERGENCY STOP ENGAGED — automation rules and live workflow runs are not proposing or executing anything.</div>}
        {failing.length > 0 && <div className="border-b border-red-200 bg-red-50 px-4 py-1.5 text-xs text-red-900 lg:px-6"><b>{failing.length} source connection{failing.length > 1 ? "s are" : " is"} failing</b> ({failing.map((f) => f.name).join(", ")}). Figures exclude any enquiries those sources could not deliver — see <a className="underline" href="/monitoring">Monitoring</a>.</div>}
        <main id="main" className="app-main mx-auto max-w-[1400px] px-4 py-5 lg:px-6">{children}</main>
      </div>
    </div>
  );
}
