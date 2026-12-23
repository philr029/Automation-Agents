"use client";
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu as MenuIcon, Moon, Plus, Search, Settings, Sun, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useMe } from "@/lib/me";
import { cx } from "@/lib/format";
import { CREATE, ITEMS, NAV } from "@/lib/nav";
import { getTheme, setTheme } from "@/lib/theme";
import { Lockup, Mark } from "../logo";
import { Button, Dialog, IconButton, Menu } from "../ui";
import { Notifications } from "./notifications";
import { Palette } from "./palette";

const active = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
function NavList({ closed, onPick }: { closed?: boolean; onPick?: () => void }) {
  const path = usePathname();
  return <>{NAV.map((g, i) => <div key={i} className="mb-4">{g.group && <p className={cx("mb-1 px-3 text-cap text-ink-3", closed && "lg:sr-only")}>{g.group}</p>}<ul>{g.items.map((n) => { const on = active(path, n.href); return <li key={n.href}><Link href={n.href} onClick={onPick} aria-current={on ? "page" : undefined} title={closed ? n.label : undefined} className={cx("relative flex h-9 items-center gap-3 rounded-md px-3 text-label pointer-coarse:h-11", on ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover/60 hover:text-ink", closed && "lg:justify-center lg:px-0")}>{on && <span aria-hidden className="absolute left-0 h-4 w-[3px] rounded-full bg-cyan" />}<n.icon size={17} aria-hidden className="shrink-0" /><span className={closed ? "lg:sr-only" : ""}>{n.label}</span></Link></li>; })}</ul></div>)}</>;
}
export function Shell({ children }: { children: ReactNode }) {
  const me = useMe(), router = useRouter(), path = usePathname(), qc = useQueryClient();
  const [closed, setClosed] = useState(false), [drawer, setDrawer] = useState(false), [palette, setPalette] = useState(false), [bell, setBell] = useState(false), [help, setHelp] = useState(false), [dark, setDark] = useState(true), [offline, setOffline] = useState(false);
  useEffect(() => { setClosed(localStorage.getItem("bf-nav") === "closed"); const look = () => setDark(document.documentElement.dataset.theme !== "light"), os = matchMedia("(prefers-color-scheme: light)"), follow = () => { if (getTheme() === "system") setTheme("system"); }; look(); addEventListener("bf-theme", look); os.addEventListener("change", follow); const on = () => setOffline(!navigator.onLine); on(); addEventListener("online", on); addEventListener("offline", on); return () => { removeEventListener("bf-theme", look); os.removeEventListener("change", follow); removeEventListener("online", on); removeEventListener("offline", on); }; }, []);
  useEffect(() => { if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  const toggleNav = useCallback(() => setClosed((c) => { localStorage.setItem("bf-nav", c ? "open" : "closed"); return !c; }), []);
  const flip = useCallback(() => { const t = getTheme() === "light" || document.documentElement.dataset.theme === "light" ? "dark" : "light"; setTheme(t); }, []);
  const go = useRef(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") { e.preventDefault(); toggleNav(); return; }
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']")) return;
      if (e.key === "/") { e.preventDefault(); setPalette(true); return; }
      if (e.key === "?") { setHelp(true); return; }
      if (e.key.toLowerCase() === "g") { go.current = Date.now(); return; }
      if (Date.now() - go.current < 1200) { const n = ITEMS.find((i) => i.keys?.slice(2).toLowerCase() === e.key.toLowerCase()); go.current = 0; if (n) { e.preventDefault(); router.push(n.href); } }
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [router, toggleNav]);
  const logout = async () => { await fetch("/api/auth/logout", { method: "POST" }).catch(() => {}); qc.clear(); location.assign("/login"); };
  const here = ITEMS.find((i) => active(path, i.href));
  return (
    <div className="min-h-dvh lg:flex">
      <a href="#main" className="print:hidden fixed left-3 top-3 z-[100] -translate-y-20 rounded-md bg-cyan px-3 py-2 text-on-accent focus:translate-y-0">Skip to content</a>
      <nav aria-label="Main" data-chrome className={cx("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 lg:flex", closed ? "w-[60px]" : "w-[236px]")}>
        <Link href="/" className={cx("flex h-14 shrink-0 items-center", closed ? "justify-center" : "px-4")} aria-label="BLACKFORGE command centre">{closed ? <Mark size={26} /> : <Lockup />}</Link>
        <div className="flex-1 overflow-y-auto px-2 pt-2 [scrollbar-width:thin]"><NavList closed={closed} /></div>
        <div className={cx("border-t border-line p-2", closed && "grid place-items-center")}><IconButton icon={closed ? ChevronsRight : ChevronsLeft} label={closed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggleNav} /></div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header data-chrome className="sticky top-0 z-40 flex h-14 items-center gap-1.5 border-b border-line bg-[var(--bf-glass)] px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-5" style={{ height: "calc(56px + env(safe-area-inset-top))" }}>
          <Link href="/" className="lg:hidden" aria-label="BLACKFORGE command centre"><Mark size={26} /></Link>
          <span className="ml-2 min-w-0 truncate text-label font-medium lg:hidden">{here?.label ?? ""}</span>
          <button type="button" onClick={() => setPalette(true)} className="hidden h-9 w-full max-w-md items-center gap-2.5 rounded-md border border-line px-3 text-label text-ink-3 hover:border-line-strong sm:max-lg:ml-4 sm:flex"><Search size={16} aria-hidden /><span className="flex-1 text-left">Search records, pages and tools</span><kbd aria-hidden className="data">⌘K</kbd></button>
          <div className="ml-auto flex items-center gap-0.5">
            <IconButton icon={Search} label="Search" className="sm:hidden" onClick={() => setPalette(true)} />
            <Menu trigger={<button type="button" aria-label="Create" className="grid size-9 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink pointer-coarse:size-11"><Plus size={18} /></button>} items={CREATE.map((c) => ({ label: c.label, onSelect: () => router.push(c.href) }))} />
            <span className="max-sm:hidden"><IconButton icon={dark ? Sun : Moon} label={dark ? "Use light theme" : "Use dark theme"} onClick={flip} /></span>
            <span className="relative"><IconButton icon={Bell} label={me.unread ? `Notifications, ${me.unread} unread` : "Notifications"} onClick={() => setBell(true)} />{me.unread > 0 && <span aria-hidden className="pointer-events-none absolute right-1 top-1 min-w-4 rounded-full bg-cyan px-1 text-center text-[11px] font-semibold leading-4 text-on-accent">{me.unread > 9 ? "9+" : me.unread}</span>}</span>
            <Menu trigger={<button type="button" aria-label="Account" className="grid size-9 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink pointer-coarse:size-11"><UserRound size={18} /></button>} items={[{ label: "Settings", icon: Settings, onSelect: () => router.push("/settings") }, { label: dark ? "Light theme" : "Dark theme", icon: dark ? Sun : Moon, onSelect: flip }, { label: "Sign out", icon: LogOut, onSelect: () => void logout() }]} />
          </div>
        </header>
        {offline && <p role="status" className="border-b border-line bg-raised px-5 py-2 text-label text-warn">You’re offline. Records can’t load or save until you reconnect.</p>}
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none max-lg:pb-16">{children}</main>
      </div>
      <nav aria-label="Quick" data-chrome className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-[var(--bf-glass)] pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
        {[ITEMS[0], ITEMS[3], ITEMS[2], ITEMS[10]].map((n) => { const on = active(path, n.href); return <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={cx("relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px]", on ? "text-ink" : "text-ink-3")}>{on && <span aria-hidden className="absolute top-0 h-[3px] w-6 rounded-full bg-cyan" />}<n.icon size={20} aria-hidden />{{ "/": "Command", "/soc": "Operations", "/toolkit": "Toolkit", "/academy": "Academy" }[n.href] ?? n.label}</Link>; })}
        <button type="button" onClick={() => setDrawer(true)} className="flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] text-ink-3"><MenuIcon size={20} aria-hidden />More</button>
      </nav>
      <D.Root open={drawer} onOpenChange={setDrawer}><D.Portal><D.Overlay className="bf-fade fixed inset-0 z-50 bg-[var(--bf-scrim)]" /><D.Content aria-describedby={undefined} className="bf-in fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-lg border-t border-line-strong bg-surface p-3 pb-[max(16px,env(safe-area-inset-bottom))]"><D.Title className="px-3 py-2 text-title">All areas</D.Title><div className="sm:columns-2"><NavList onPick={() => setDrawer(false)} /></div></D.Content></D.Portal></D.Root>
      <Palette open={palette} onClose={() => setPalette(false)} onTheme={flip} onHelp={() => setHelp(true)} />
      <Notifications open={bell} onClose={() => setBell(false)} />
      <Dialog open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts" footer={<Button onClick={() => setHelp(false)}>Close</Button>}><dl className="grid gap-x-8 sm:grid-cols-2">{[["Search and commands", "⌘K or Ctrl K"], ["Search", "/"], ["Collapse sidebar", "⌘\\ or Ctrl \\"], ["This list", "?"], ...ITEMS.map((i) => [i.label, i.keys!])].map(([l, k]) => <div key={l} className="flex justify-between gap-3 border-b border-line py-2 text-label"><dt className="text-ink-2">{l}</dt><dd className="data">{k}</dd></div>)}</dl></Dialog>
    </div>
  );
}
