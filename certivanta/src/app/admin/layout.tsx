import { cookies } from "next/headers";
import Link from "next/link";
import { logout } from "@/app/(auth)/actions";
import { ThemeToggle } from "@/components/client";
import { MobileNav, SideNav } from "@/components/shell";
import { Logo } from "@/components/ui";
import { requirePlatform } from "@/lib/auth";
import { adminNav } from "@/lib/nav";
export const metadata = { title: { default: "Admin", template: "%s | Certivanta admin" }, robots: { index: false } };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requirePlatform(), theme = (await cookies()).get("theme")?.value ?? "system", groups = adminNav.filter((g) => !g.admin || s.platformRole !== "consultant").map(({ title, items }) => ({ title, items }));
  const who = <div className="mt-5 border-t pt-4"><p className="font-display text-[0.92rem] font-medium">{s.name}</p><p className="small capitalize">{s.platformRole}</p><div className="mt-1 flex flex-wrap gap-x-4"><Link className="link inline-flex min-h-9 items-center text-[0.88rem]" href="/account/security">Security</Link>{s.org && <Link className="link inline-flex min-h-9 items-center text-[0.88rem]" href="/app">Workspace</Link>}<form action={logout}><button className="link min-h-9 text-[0.88rem]">Sign out</button></form></div></div>;
  return <div className="app min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]"><aside className="no-print sticky top-0 hidden h-dvh overflow-y-auto border-r bg-surface px-3 py-4 lg:block"><div className="mb-4 px-2"><Logo href="/admin" /></div><SideNav groups={groups} label="Admin" />{who}</aside><div className="min-w-0"><header className="no-print sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b bg-page px-4 sm:px-7"><div className="lg:hidden"><Logo href="/admin" /></div><p className="hidden font-display font-medium sm:block">Business admin</p><div className="flex items-center"><ThemeToggle initial={theme} /><MobileNav groups={groups} label="Admin">{who}</MobileNav></div></header><main id="main" className="page-in mx-auto w-full max-w-[80rem] px-4 py-7 sm:px-7">{children}</main></div></div>;
}
