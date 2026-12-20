import { cookies } from "next/headers";
import Link from "next/link";
import { Bell, FlaskConical } from "lucide-react";
import { AccountFooter } from "@/components/shell/account-footer";
import { MobileNav, Sidebar } from "@/components/shell/nav";
import { requireContext } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const cookie = (await cookies()).get("wos-theme")?.value;
  const theme = cookie === "light" || cookie === "dark" ? cookie : "system";
  const unread = (await ctx.store.list("notifications", { where: { read: false }, limit: 50 })).length;
  const footer = <AccountFooter email={ctx.email} theme={theme} demo={ctx.mode === "demo"} />;
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:text-accent-ink">
        Skip to content
      </a>
      <Sidebar footer={footer} />
      <MobileNav footer={footer} />
      <div className="lg:pl-60">
        {ctx.mode === "demo" ? (
          <div role="status" className="no-print flex items-center justify-center gap-2 border-b border-line bg-warning-soft px-4 py-2 text-center text-[13px] font-medium text-warning">
            <FlaskConical className="size-4 shrink-0" aria-hidden />
            Demonstration data. Every figure here is made up and resets when the server restarts.
          </div>
        ) : null}
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
          {unread > 0 ? (
            <Link
              href="/automations#notifications"
              className="no-print mb-4 flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] text-ink-2 hover:bg-surface-2"
            >
              <Bell className="size-4 text-accent" aria-hidden />
              {unread === 1 ? "1 unread notification" : `${unread} unread notifications`}
            </Link>
          ) : null}
          <div className="page-in">{children}</div>
        </main>
      </div>
    </div>
  );
}
