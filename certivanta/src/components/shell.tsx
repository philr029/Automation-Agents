"use client";
import { AlertTriangle, BarChart3, Bell, BookOpen, CalendarDays, CheckSquare, ClipboardList, FileText, Gauge, GraduationCap, Laptop, Layers, LifeBuoy, MessageSquareText, Plug, Search, Settings, Siren, SlidersHorizontal, Sparkles, Truck, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Drawer, isCurrent } from "./client";
import type { NavItem } from "@/lib/nav";
const icons: Record<string, typeof Gauge> = { gauge: Gauge, layers: Layers, clipboard: ClipboardList, search: Search, sliders: SlidersHorizontal, file: FileText, alert: AlertTriangle, check: CheckSquare, book: BookOpen, laptop: Laptop, truck: Truck, siren: Siren, sparkles: Sparkles, cap: GraduationCap, chart: BarChart3, message: MessageSquareText, calendar: CalendarDays, plug: Plug, settings: Settings, life: LifeBuoy, users: Users };
export type Groups = { title: string; items: NavItem[] }[];
export function SideNav({ groups, label }: { groups: Groups; label: string }) {
  const path = usePathname();
  return <nav aria-label={label} className="grid gap-4">{groups.map((g) => <div key={g.title}>{g.title && <p className="mb-1 px-3 text-[0.78rem] text-muted">{g.title}</p>}<ul>{g.items.map((i) => { const I = icons[i.icon] ?? Gauge, on = isCurrent(path, i.href); return <li key={i.href}><Link href={i.href} aria-current={on ? "page" : undefined} className={`flex min-h-9 items-center gap-2.5 rounded-control px-3 font-display text-[0.92rem] max-lg:min-h-11 ${on ? "bg-accent-soft font-medium text-link" : "text-ink hover:bg-sunken"}`}><I size={17} aria-hidden className="flex-none" />{i.label}</Link></li>; })}</ul></div>)}</nav>;
}
export function MobileNav(p: { groups: Groups; label: string; children?: ReactNode }) { return <Drawer label={p.label}><SideNav {...p} />{p.children}</Drawer>; }
export const BellLink = ({ n }: { n: number }) => <Link href="/app/notifications" className="btn btn-quiet relative !px-3" aria-label={`Notifications${n ? `, ${n} unread` : ""}`}><Bell size={19} aria-hidden />{n > 0 && <span className="absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[0.7rem] font-semibold text-page">{n > 9 ? "9+" : n}</span>}</Link>;
