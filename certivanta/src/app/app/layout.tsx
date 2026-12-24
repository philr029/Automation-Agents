import { cookies } from "next/headers";
import Link from "next/link";
import { logout } from "@/app/(auth)/actions";
import { ThemeToggle } from "@/components/client";
import { BellLink, MobileNav, SideNav } from "@/components/shell";
import { DemoTag, Logo } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { appNav } from "@/lib/nav";
import { orgRoles } from "@/lib/roles";
export const metadata = { title: { default: "Workspace", template: "%s | Certivanta Cloud" }, robots: { index: false } };
export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requireOrg(), theme = (await cookies()).get("theme")?.value ?? "system", [n] = await dbFor(s, (q) => q("select count(*) as n from notifications where read_at is null"));
  const groups = appNav.map((g) => ({ ...g, items: g.items.filter((i) => !i.hide?.includes(s.org.role)) })).filter((g) => g.items.length);
  const who = <div className="mt-5 border-t pt-4"><p className="font-display text-[0.92rem] font-medium">{s.name}</p><p className="small">{orgRoles[s.org.role]}</p><div className="mt-1 flex flex-wrap gap-x-4"><Link className="link inline-flex min-h-9 items-center text-[0.88rem]" href="/account/security">Security</Link><Link className="link inline-flex min-h-9 items-center text-[0.88rem]" href="/account/organisations">Switch</Link>{s.platformRole && <Link className="link inline-flex min-h-9 items-center text-[0.88rem]" href="/admin">Admin</Link>}<form action={logout}><button className="link min-h-9 text-[0.88rem]">Sign out</button></form></div></div>;
  return <div className="app min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
    <aside className="no-print sticky top-0 hidden h-dvh overflow-y-auto border-r bg-surface px-3 py-4 lg:block"><div className="mb-4 px-2"><Logo href="/app" /></div><SideNav groups={groups} label="Workspace" />{who}</aside>
    <div className="min-w-0"><header className="no-print sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b bg-page px-4 sm:px-7"><div className="flex min-w-0 items-center gap-3"><div className="lg:hidden"><Logo href="/app" /></div><p className="hidden truncate font-display font-medium sm:block">{s.org.name}</p>{s.org.isDemo && <span className="hidden md:inline"><DemoTag>Fictional demo organisation</DemoTag></span>}</div><div className="flex items-center"><ThemeToggle initial={theme} /><BellLink n={n!.n} /><MobileNav groups={groups} label="Workspace">{who}</MobileNav></div></header>
      <main id="main" className="page-in mx-auto w-full max-w-[80rem] px-4 py-7 sm:px-7">{children}</main></div></div>;
}
