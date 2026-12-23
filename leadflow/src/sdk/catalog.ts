/**
 * Built-in connector catalogue. Each manifest states what exists in this repository today.
 * `verifiedLive` is false everywhere: nothing here has been run against the real service yet
 * (docs/BACKLOG.md, "Not yet verified"). Planned entries have no code behind them.
 */
import { listConnectors, registerConnector, type ManifestInput } from "./index";

const MS = "Microsoft", learn = (path: string) => `https://learn.microsoft.com/${path}`;
const CATALOG: ManifestInput[] = [
  { key: "dataverse", name: "Dynamics 365 (Dataverse)", version: "1.1.0", category: "CRM", vendor: MS, status: "available", auth: ["entra_app"], configuredAt: "/dynamics",
    summary: "Reads leads, tasks, contacts and accounts, discovers the environment's real tables and columns, and proposes lead and task creation for approval.",
    config: [{ key: "environmentUrl", label: "Environment URL", required: true, placeholder: "https://yourorg.crm11.dynamics.com" }],
    triggers: [{ key: "records_changed", label: "Records changed", kind: "poll", description: "Polls leads and tasks created since the last checkpoint." }],
    actions: [
      { key: "discover_schema", label: "Discover tables and columns", effect: "read", description: "Reads table, column, choice and relationship definitions. No record data." },
      { key: "read_records", label: "Read leads, tasks, contacts, accounts", effect: "read", description: "Read-only OData queries." },
      { key: "create_lead", label: "Create lead", effect: "propose", description: "Enters the Approval Centre; runs only after a recorded approval and with the write gates open." },
      { key: "create_task", label: "Create task", effect: "propose", description: "Enters the Approval Centre; runs only after a recorded approval and with the write gates open." },
    ],
    limitations: ["Courses, prices, course dates and bookings are read only after an administrator maps them to discovered tables; no table name is assumed.", "Records are never merged, deleted or disqualified.", "Opportunity, product and campaign mappings can be saved, but nothing reads those records yet."],
    sources: [{ title: "Use the Microsoft Dataverse Web API", url: learn("power-apps/developer/data-platform/webapi/overview") }, { title: "Query table definitions using the Web API", url: learn("power-apps/developer/data-platform/webapi/query-metadata-web-api") }] },
  { key: "wordpress", name: "WordPress", version: "1.0.0", category: "Website", vendor: "WordPress", status: "limited", auth: ["hmac_signature", "application_password"], configuredAt: "/wordpress",
    summary: "Connects WordPress sites through the PR AI Connect Core plugin (signed requests) and reads Flamingo and Contact Form 7 submissions through the LeadFlow Connector plugin.",
    secrets: [{ key: "secret", label: "Site signing secret" }],
    triggers: [{ key: "form_submitted", label: "Form submitted", kind: "webhook", description: "Signed Contact Form 7 submission pushed by the LeadFlow Connector plugin." }, { key: "submissions", label: "Stored submissions", kind: "poll", description: "Flamingo inbound messages read through the plugin's authenticated route." }],
    actions: [{ key: "handshake", label: "Site handshake and status", effect: "read", description: "The site reports its versions; Connect reports API version and capabilities." }, { key: "collect_reports", label: "Collect plugin error reports", effect: "read", description: "Stores problems reported by the site's plugins." }],
    limitations: ["Course, pricing, availability, content, assistant and portal plugins are not built yet (Phases 2 to 4).", "Tested on a local WordPress with SQLite, not on a hosted site.", "WPForms, Gravity Forms, Elementor Forms and Fluent Forms capture is not built."],
    sources: [{ title: "WordPress REST API handbook", url: "https://developer.wordpress.org/rest-api/" }, { title: "WordPress Plugin handbook", url: "https://developer.wordpress.org/plugins/" }] },
  { key: "freshdesk", name: "Freshdesk", version: "1.0.0", category: "Helpdesk", vendor: "Freshworks", status: "available", auth: ["api_key"], configuredAt: "/sources",
    summary: "Polls tickets updated since the last checkpoint and classifies which are sales enquiries.", config: [{ key: "domain", label: "Freshdesk domain", required: true, placeholder: "yourcompany.freshdesk.com" }], secrets: [{ key: "apiKey", label: "API key" }],
    triggers: [{ key: "tickets_updated", label: "Tickets updated", kind: "poll", description: "Tickets changed since the checkpoint, with requester and description." }], actions: [{ key: "list_tickets", label: "List tickets", effect: "read", description: "Read-only." }],
    limitations: ["Read only: tickets are never updated, replied to or closed.", "Rate limits depend on the Freshdesk plan."], sources: [{ title: "Freshdesk API reference", url: "https://developers.freshdesk.com/api/" }] },
  { key: "graph_mail", name: "Outlook / Exchange Online mailbox", version: "1.0.0", category: "Email", vendor: MS, status: "available", auth: ["entra_app"], configuredAt: "/sources",
    summary: "Reads new messages in explicitly authorised shared mailboxes with a delta query, and sends the daily report.", config: [{ key: "mailbox", label: "Mailbox address", required: true }],
    triggers: [{ key: "mail_received", label: "Mail received", kind: "poll", description: "Delta query over one folder of one mailbox." }], actions: [{ key: "send_report", label: "Send report email", effect: "notify", description: "Sends the daily report to the configured recipients." }],
    limitations: ["Messages are never moved, deleted, marked as read or replied to.", "Mailbox access must be restricted in Exchange Online to the authorised mailboxes."], sources: [{ title: "Get incremental changes to messages in a folder", url: learn("graph/delta-query-messages") }] },
  { key: "leadpages", name: "Leadpages", version: "1.0.0", category: "Forms", vendor: "Leadpages", status: "limited", auth: ["shared_secret"], configuredAt: "/sources",
    summary: "Receives form submissions by webhook, by notification email or by CSV export.", secrets: [{ key: "webhookSecret", label: "Webhook secret" }],
    triggers: [{ key: "form_submitted", label: "Form submitted", kind: "webhook", description: "Account webhook for the form-submitted event." }, { key: "csv_export", label: "CSV export", kind: "upload", description: "Leads exported from Leadpages and uploaded." }],
    limitations: ["REST polling is not implemented: the API's address, authentication and fields could not be confirmed from official documentation.", "Webhooks may depend on the Leadpages plan."], sources: [{ title: "Leadpages help centre", url: "https://support.leadpages.com/" }] },
  { key: "teams", name: "Microsoft Teams alerts", version: "1.0.0", category: "Collaboration", vendor: MS, status: "available", auth: ["shared_secret"], configuredAt: "/notifications",
    summary: "Posts alerts to a channel or chat through a Workflows webhook as an Adaptive Card.", secrets: [{ key: "url", label: "Workflow HTTP POST URL" }],
    actions: [{ key: "post_alert", label: "Post alert", effect: "notify", description: "Posts a card with an ENQ reference and a link; no customer details." }],
    limitations: ["Needs a workflow created in Teams by someone in the organisation.", "Office 365 connectors are retired and are not used."], sources: [{ title: "Create incoming webhooks with Workflows for Microsoft Teams", url: learn("microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook") }] },
  { key: "webhook", name: "Generic webhook", version: "1.0.0", category: "Generic", vendor: "PR AI", status: "available", auth: ["hmac_signature"], configuredAt: "/sources",
    summary: "Receives signed JSON from any system, and sends signed JSON to another system from a workflow step.", secrets: [{ key: "signingSecret", label: "Signing secret" }],
    triggers: [{ key: "received", label: "Webhook received", kind: "webhook", description: "HMAC-SHA256 signed, with timestamp tolerance and delivery-id replay protection." }], actions: [{ key: "send", label: "Send signed webhook", effect: "notify", description: "Posts to the configured address from a workflow step; simulated in test runs." }] },
  { key: "rest_api", name: "Generic REST API", version: "1.0.0", category: "Generic", vendor: "PR AI", status: "available", auth: ["none", "api_key", "basic", "oauth2_client_credentials"], configuredAt: "/integrations",
    summary: "Polls a JSON API as a lead source, or lets workflows call it.", config: [{ key: "baseUrl", label: "Base URL", required: true }], secrets: [{ key: "token", label: "Token, API key or password" }],
    triggers: [{ key: "poll", label: "Poll for records", kind: "poll", description: "GET with a configurable path and cursor." }], actions: [{ key: "request", label: "HTTP request", effect: "read", description: "GET from a workflow step. Other methods are proposals for approval." }] },
  { key: "csv", name: "CSV and Excel import", version: "1.0.0", category: "Files", vendor: "PR AI", status: "available", auth: ["none"], configuredAt: "/sources",
    summary: "Imports enquiries from .csv and .xlsx files, and exports enquiries, reports and the audit log as CSV.",
    triggers: [{ key: "file_uploaded", label: "File uploaded", kind: "upload", description: "Columns are mapped by header name; size and row limits apply." }], actions: [{ key: "export_csv", label: "Export CSV", effect: "read", description: "Permission-checked, department-scoped downloads." }] },
  { key: "sharepoint", name: "SharePoint", version: "0.1.0", category: "Files", vendor: MS, status: "planned", auth: ["entra_app"], summary: "Not built. Would read approved documents and lists through Microsoft Graph.", limitations: ["Needs a decision on which sites and libraries, and Sites.Selected consent granted per site."] },
  { key: "power_automate", name: "Power Automate", version: "0.1.0", category: "Collaboration", vendor: MS, status: "planned", auth: ["hmac_signature"], summary: "Not built as a connector. A flow can already post to a Connect generic webhook if it can produce the signature.", limitations: ["The HTTP action in Power Automate is a premium connector, so this depends on licensing.", "Not tested with a real flow."] },
  { key: "microsoft_forms", name: "Microsoft Forms", version: "0.1.0", category: "Forms", vendor: MS, status: "planned", auth: ["none"], summary: "Not built. No supported API for reading form responses directly was confirmed.", limitations: ["The supported route is a Power Automate flow that forwards each response; see Power Automate."] },
  { key: "google_sheets", name: "Google Sheets", version: "0.1.0", category: "Files", vendor: "Google", status: "planned", auth: ["oauth2_client_credentials"], summary: "Not built. Sheets can be exported as CSV and imported today.", limitations: ["Needs a Google Cloud project and service account approved by the organisation."] },
  { key: "ga4", name: "Google Analytics 4", version: "0.1.0", category: "Analytics", vendor: "Google", status: "planned", auth: ["oauth2_client_credentials"], summary: "Not built. Would read campaign and conversion reports for attribution.", limitations: ["Needs a Google Cloud project, a service account and access to the GA4 property."] },
];

let loaded = false;
/** Idempotent: safe to call from any page or test. */
export function connectorCatalog() {
  if (!loaded) { for (const m of CATALOG) registerConnector(m); loaded = true; }
  return listConnectors();
}
export const CATALOG_KEYS = CATALOG.map((m) => m.key);
