"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Activity, Bot, Cable, ClipboardCheck, Copy, FileText, FlaskConical, Gauge, GitCompare, HeartPulse, Inbox, ListChecks, Menu, Plug, ScrollText, Settings, ShieldCheck, SearchX, SlidersHorizontal, Workflow, X } from "lucide-react";

/** Navigation is grouped by module. A new automation module adds one group here and its pages under src/app/(app). */
const GROUPS = [
  { label: "Overview", items: [{ href: "/", label: "Overview", icon: Gauge }, { href: "/health", label: "Automation Health", icon: HeartPulse }] },
  { label: "Lead automation", items: [
    { href: "/enquiries", label: "All Enquiries", icon: Inbox }, { href: "/reconciliation", label: "Lead Reconciliation", icon: GitCompare }, { href: "/missing-leads", label: "Missing Leads", icon: SearchX },
    { href: "/tasks", label: "Dynamics Tasks", icon: ListChecks }, { href: "/duplicates", label: "Duplicate Detection", icon: Copy }, { href: "/validation", label: "Validation Centre", icon: ShieldCheck },
  ] },
  { label: "Automation", items: [
    { href: "/workflows", label: "Workflows", icon: Workflow }, { href: "/agents", label: "AI Agents", icon: Bot }, { href: "/review", label: "Review Queue", icon: ClipboardCheck, badge: true },
    { href: "/automation", label: "Automation Rules", icon: SlidersHorizontal }, { href: "/testing", label: "Testing Centre", icon: FlaskConical },
  ] },
  { label: "Connections", items: [{ href: "/integrations", label: "Integration Centre", icon: Cable }, { href: "/sources", label: "Lead Sources", icon: Plug }, { href: "/monitoring", label: "Monitoring", icon: Activity }] },
  { label: "Governance", items: [{ href: "/reports", label: "Daily Reports", icon: FileText }, { href: "/audit", label: "Audit Logs", icon: ScrollText }, { href: "/admin", label: "Administration", icon: Settings }] },
];

export function Nav({ pending, onNavigate }: { pending: number; onNavigate?: () => void }) {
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
                    {"badge" in rest && pending > 0 && <span className="rounded-full bg-warning-soft px-1.5 text-xs font-semibold text-warning">{pending}<span className="sr-only"> awaiting review</span></span>}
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
export function MobileNav({ pending, children, footer }: { pending: number; children: React.ReactNode; footer: React.ReactNode }) {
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
          <Nav pending={pending} onNavigate={() => setOpen(false)} />
          {footer}
        </div>
      )}
    </div>
  );
}
