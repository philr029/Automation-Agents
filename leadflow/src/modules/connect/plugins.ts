/** The WordPress plugin family. `state` is what exists in wordpress-plugin/ today; nothing is listed as available before it is built. */
export type PluginInfo = { slug: string; name: string; version?: string; state: "available" | "planned"; phase?: number; summary: string; needs?: string };
export const PLUGINS: PluginInfo[] = [
  { slug: "pr-ai-connect-core", name: "PR AI Connect Core", version: "1.0.0", state: "available", summary: "Shared foundation: signed connection to this platform, settings, diagnostics, caching, error reporting and the API other PR AI plugins build on." },
  { slug: "leadflow-connector", name: "LeadFlow Connector", version: "1.0.0", state: "available", summary: "Read-only access to Flamingo submissions and signed Contact Form 7 events for lead reconciliation. Works on its own." },
  { slug: "pr-ai-course-sync", name: "CRM Course Sync", state: "planned", phase: 2, summary: "Approved course information from Dynamics into posts, pages, custom post types and fields.", needs: "the Course mapping saved under Dynamics 365" },
  { slug: "pr-ai-pricing-sync", name: "Dynamic Pricing Sync", state: "planned", phase: 2, summary: "Approved public prices with previews, approval and history.", needs: "the Price mapping, including the audience column that marks customer-specific prices" },
  { slug: "pr-ai-availability", name: "Course Availability and Booking", state: "planned", phase: 4, summary: "Course dates, places and booking enquiries.", needs: "the Course date and Booking mappings" },
  { slug: "pr-ai-lead-capture", name: "Intelligent Lead Capture", state: "planned", phase: 3, summary: "Captures form submissions from several form plugins with a local retry queue, so nothing is lost when the platform is unreachable." },
  { slug: "pr-ai-content-sync", name: "Website Content Synchronisation", state: "planned", phase: 4, summary: "Approved CRM content into pages with drafts, comparison and rollback." },
  { slug: "pr-ai-course-assistant", name: "AI Course Assistant", state: "planned", phase: 4, summary: "Answers visitors from approved, synchronised course data only.", needs: "an AI provider approved by the organisation" },
  { slug: "pr-ai-customer-portal", name: "Customer Portal", state: "planned", phase: 4, summary: "Signed-in customers see their own bookings and documents.", needs: "a decision on customer sign-in and record-level rules" },
];
