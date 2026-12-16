"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ClipboardCheck, Copy, FileText, Gauge, GitCompare, Inbox, ListChecks, Plug, ScrollText, Settings, ShieldCheck, SearchX, Workflow } from "lucide-react";

const ITEMS = [
  { href: "/", label: "Overview", icon: Gauge },
  { href: "/enquiries", label: "All Enquiries", icon: Inbox },
  { href: "/reconciliation", label: "Lead Reconciliation", icon: GitCompare },
  { href: "/missing-leads", label: "Missing Leads", icon: SearchX },
  { href: "/tasks", label: "Dynamics Tasks", icon: ListChecks },
  { href: "/duplicates", label: "Duplicate Detection", icon: Copy },
  { href: "/validation", label: "Validation Centre", icon: ShieldCheck },
  { href: "/review", label: "Review Queue", icon: ClipboardCheck, badge: true },
  { href: "/automation", label: "Automation Rules", icon: Workflow },
  { href: "/sources", label: "Source Connections", icon: Plug },
  { href: "/monitoring", label: "Monitoring", icon: Activity },
  { href: "/reports", label: "Daily Reports", icon: FileText },
  { href: "/audit", label: "Audit Logs", icon: ScrollText },
  { href: "/admin", label: "Administration", icon: Settings },
];

export function Nav({ pending }: { pending: number }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
      {ITEMS.map(({ href, label, icon: Icon, badge }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm ${active ? "bg-white/15 font-medium text-white" : "text-slate-300 hover:bg-white/10 hover:text-white"}`}>
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">{label}</span>
            {badge && pending > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-xs font-semibold text-slate-900">{pending}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
