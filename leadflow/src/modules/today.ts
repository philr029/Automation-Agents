import { desc, eq } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { dashboard, parseFilters } from "@/lib/queries";
import { filterByEnquiryScope, scopeFor } from "@/lib/scope";
import type { SessionUser } from "@/domain/types";
import { can } from "@/lib/session";

/**
 * The phone home screen: what is waiting for this person, and nothing they could not open themselves.
 * Each section follows the permission and department scope of the page it links to. Booking rows
 * carry the reference, course and places only; contact details stay on the Booking Requests page.
 */
export type TodayItem = { id: string; title: string; detail: string; at: Date | null; tone?: "bad" | "warn" };
export type TodaySection = { key: "approvals" | "publications" | "bookings" | "alerts"; title: string; href: string; count: number; items: TodayItem[]; empty: string };
const TOP = 5, SEVERITY: Record<string, number> = { critical: 0, warning: 1, info: 2 };

export async function todayQueue(db: Db, user: SessionUser) {
  const scope = await scopeFor(db, user), sections: TodaySection[] = [];

  const pending = await filterByEnquiryScope(db, scope, await db.select().from(schema.actions).where(eq(schema.actions.status, "pending")).orderBy(desc(schema.actions.createdAt)).limit(500));
  sections.push({ key: "approvals", title: "Approvals", href: "/review", count: pending.length, empty: "No actions are waiting for approval.",
    items: pending.slice(0, TOP).map((a) => ({ id: a.id, title: a.summary, detail: a.dryRun ? "Dry run — nothing will be written" : "Will write when approved", at: a.createdAt })) });

  if (can(user, "automation")) {
    const pubs = await db.select().from(schema.publications).where(eq(schema.publications.status, "pending")).orderBy(desc(schema.publications.createdAt)).limit(50);
    sections.push({ key: "publications", title: "Website publications", href: "/publishing", count: pubs.length, empty: "No course or price changes are waiting to be published.",
      items: pubs.slice(0, TOP).map((p) => ({ id: p.id, title: `${p.kind === "price" ? "Prices" : "Courses"}: ${p.changes.length} change${p.changes.length === 1 ? "" : "s"}`, detail: "Preview and approve before websites see it", at: p.createdAt })) });
  }

  if (can(user, "review")) {
    const reqs = await db.select().from(schema.bookingRequests).where(eq(schema.bookingRequests.status, "pending_review")).orderBy(desc(schema.bookingRequests.createdAt)).limit(200);
    sections.push({ key: "bookings", title: "Booking requests", href: "/bookings", count: reqs.length, empty: "No booking requests are waiting for a decision.",
      items: reqs.slice(0, TOP).map((r) => ({ id: r.id, title: `${r.reference} · ${r.courseTitle ?? "Course date"}`, detail: `${r.places} place${r.places === 1 ? "" : "s"} requested — not a confirmed booking`, at: r.createdAt })) });
  }

  // Alerts with no department are system alerts and carry no customer details (same rule as the Notification Centre).
  const alerts = (await db.select().from(schema.notifications).where(eq(schema.notifications.status, "open")).orderBy(desc(schema.notifications.lastAt)).limit(300))
    .filter((n) => scope === null || !n.department || scope.includes(n.department)).sort((a, b) => (SEVERITY[a.severity] ?? 3) - (SEVERITY[b.severity] ?? 3));
  sections.push({ key: "alerts", title: "Alerts", href: "/notifications", count: alerts.length, empty: "No open alerts.",
    items: alerts.slice(0, TOP).map((n) => ({ id: n.id, title: n.title, detail: n.count > 1 ? `Raised ${n.count} times` : n.severity === "critical" ? "Critical" : n.severity === "info" ? "For information" : "Warning", at: n.lastAt, tone: n.severity === "critical" ? "bad" as const : n.severity === "warning" ? "warn" as const : undefined })) });

  const d = await dashboard(db, { ...parseFilters({}, { days: 30 }), scope }), s = (k: string) => d.byStatus[k] ?? 0;
  const watch = [
    { label: "Overdue follow-ups", value: s("overdue_follow_up"), href: "/enquiries?status=overdue_follow_up&days=30", tone: "bad" as const },
    { label: "Missing Dynamics records", value: s("missing_dynamics_record"), href: "/enquiries?status=missing_dynamics_record&days=30", tone: "bad" as const },
    { label: "Unassigned leads", value: s("unassigned_lead"), href: "/enquiries?status=unassigned_lead&days=30", tone: "warn" as const },
    { label: "SLA breached", value: d.sla.counts.breached ?? 0, href: "/enquiries?sla=breached&days=30", tone: "bad" as const },
  ];
  const waiting = sections.reduce((n, x) => n + x.count, 0);
  /** A failing source means enquiries may be missing, so the screen must never say everything is clear. */
  return { sections, watch, waiting, failing: d.failing.map((f) => f.name), clear: waiting === 0 && watch.every((w) => w.value === 0) && d.failing.length === 0 };
}
