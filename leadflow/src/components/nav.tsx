"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Activity, BarChart3, MessageCircleQuestion, Search, Bot, Cable, ClipboardCheck, Copy, FileText, FlaskConical, Bell, CalendarClock, Timer, Users, Gauge, GitCompare, HeartPulse, Inbox, ListChecks, Menu, Plug, ScrollText, Settings, ShieldCheck, SearchX, SlidersHorizontal, Workflow, X } from "lucide-react";

/** Navigation is grouped by what people come to do. A new page adds one item here and its folder under src/app/(app). */
const GROUPS = [
  { label: "Operations", items: [
    { href: "/", label: "Command Centre", icon: Gauge }, { href: "/enquiries", label: "All Enquiries", icon: Inbox }, { href: "/search", label: "Search", icon: Search }, { href: "/missing-leads", label: "Missed Lead Recovery", icon: SearchX },
    { href: "/review", label: "Approval Centre", icon: ClipboardCheck, badge: "pending" }, { href: "/tasks", label: "Dynamics Tasks", icon: ListChecks }, { href: "/sla", label: "SLA Monitoring", icon: Timer },
    { href: "/notifications", label: "Notifications", icon: Bell, badge: "alerts" },
  ] },
  { label: "Intelligence", items: [
    { href: "/reconciliation", label: "Lead Reconciliation", icon: GitCompare }, { href: "/duplicates", label: "Duplicate Detection", icon: Copy }, { href: "/validation", label: "Validation Centre", icon: ShieldCheck },
    { href: "/allocation", label: "Lead Allocation", icon: Users }, { href: "/assistant", label: "Lead Assistant", icon: MessageCircleQuestion }, { href: "/agents", label: "AI Agents", icon: Bot },
  ] },
  { label: "Automation", items: [
    { href: "/automation", label: "Automation Rules", icon: SlidersHorizontal }, { href: "/workflows", label: "Workflows", icon: Workflow }, { href: "/schedules", label: "Scheduled Jobs", icon: CalendarClock },
    { href: "/testing", label: "Testing Lab", icon: FlaskConical },
  ] },
  { label: "Reporting", items: [{ href: "/executive", label: "Executive Report", icon: BarChart3 }, { href: "/reports", label: "Daily Reports", icon: FileText }, { href: "/health", label: "Automation Health", icon: HeartPulse }, { href: "/monitoring", label: "Integration Health", icon: Activity }] },
  { label: "Administration", items: [
    { href: "/sources", label: "Lead Sources", icon: Plug }, { href: "/integrations", label: "Integration Centre", icon: Cable }, { href: "/audit", label: "Audit Logs", icon: ScrollText }, { href: "/admin", label: "Settings", icon: Settings },
  ] },
];

export function Nav({ pending, alerts = 0, onNavigate }: { pending: number; alerts?: number; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 pb-3">
      {GROUPS.map((g) => (
        <div key={g.label}>
          <div className="nav-group">{g.label}</div>
          <ul className="space-y-0.5">
            {g.items.map(({ href, label, icon: Icon, ...rest }) => {
              const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
              return (
                <li key={href}>
                  <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm ${active ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink"}`}>
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{label}</span>
                    {"badge" in rest && (rest.badge === "alerts" ? alerts : pending) > 0 && <span className="rounded-full bg-warning-soft px-1.5 text-xs font-semibold text-warning">{rest.badge === "alerts" ? alerts : pending}<span className="sr-only">{rest.badge === "alerts" ? " open alerts" : " awaiting review"}</span></span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Small screens: the same navigation in a drawer opened from the top bar. */
export function MobileNav({ pending, alerts = 0, children, footer }: { pending: number; alerts?: number; children: React.ReactNode; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-glass px-4 py-2 backdrop-blur">
        {children}
        <button type="button" className="btn btn-sm" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(!open)}>
          {open ? <X className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />}<span>{open ? "Close" : "Menu"}</span>
        </button>
      </div>
      {open && (
        <div id="mobile-nav" className="fixed inset-x-0 top-[49px] bottom-0 z-20 flex flex-col overflow-y-auto border-b border-line bg-surface">
          <Nav pending={pending} alerts={alerts} onNavigate={() => setOpen(false)} />
          {footer}
        </div>
      )}
    </div>
  );
}
