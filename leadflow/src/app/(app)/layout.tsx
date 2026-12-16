import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { Nav } from "@/components/nav";
import { env } from "@/lib/env";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("view");
  const db = await getDb();
  const [{ n: pending }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.actions).where(eq(schema.actions.status, "pending"));
  const srcs = await db.select({ mode: schema.sources.mode, status: schema.sources.status, enabled: schema.sources.enabled, name: schema.sources.name }).from(schema.sources);
  const mock = srcs.filter((s) => s.mode === "mock").length, failing = srcs.filter((s) => s.enabled && s.status === "failed");
  const st = await getSettings(db);
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-brand-900 text-white">
        <div className="border-b border-white/10 px-4 py-3.5">
          <div className="text-base font-semibold tracking-tight">LeadFlow</div>
          <div className="text-xs text-slate-300">Lead automation &amp; reconciliation</div>
        </div>
        <Nav pending={pending} />
        <div className="border-t border-white/10 px-4 py-3 text-xs text-slate-300">
          <div className="truncate font-medium text-white">{user.name || user.email}</div>
          <div className="truncate">{user.roles.join(", ")} · {env.leadflowEnv}</div>
          <form action="/api/auth/logout" method="post" className="mt-2"><button className="underline hover:text-white">Sign out</button></form>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        {mock > 0 && <div className="border-b border-amber-300 bg-amber-100 px-6 py-1.5 text-xs font-medium text-amber-900">MOCK DATA — {mock} of {srcs.length} source connections use synthetic records. Nothing shown from them comes from a real system.</div>}
        {st.automation.killSwitch && <div className="border-b border-red-300 bg-red-100 px-6 py-1.5 text-xs font-medium text-red-900">EMERGENCY STOP ENGAGED — automation rules are not proposing or executing anything.</div>}
        {failing.length > 0 && <div className="border-b border-red-200 bg-red-50 px-6 py-1.5 text-xs text-red-900"><b>{failing.length} source connection{failing.length > 1 ? "s are" : " is"} failing</b> ({failing.map((f) => f.name).join(", ")}). Figures exclude any enquiries those sources could not deliver — see <a className="underline" href="/monitoring">Monitoring</a>.</div>}
        <main className="mx-auto max-w-[1400px] px-6 py-5">{children}</main>
      </div>
    </div>
  );
}
