# Development backlog and readiness tracker

The single place that says what is built, what is partly built, what runs only on mock data, and what
is waiting for credentials or a decision. Update it in the same change as the feature it describes.

Last reviewed: 17 December 2026.

**Nothing in this application has been run against a live Leadpages, Freshdesk, WordPress, Microsoft
Graph, Dataverse or AI provider account.** Everything marked "Built" below is exercised by automated
tests and browser checks on synthetic data only. Everything that could be built without the
organisation's credentials, tenant or decisions has now been built; what remains is listed under
"Still open" and is blocked on one of those. See "Not yet verified" at the end.

## How to read the status column

| Status | Meaning |
| --- | --- |
| **Built** | Working code, covered by tests, checked in a browser on mock data |
| **Partial** | Some of the requirement works; the gap is stated |
| **Mock only** | Works against a labelled mock connector; the live connector is written but has never been run against the real service |
| **Awaiting** | Needs credentials, a licence, a business decision or authorisation before it can be built or switched on |
| **Not built** | No code yet |

## Inspection findings (December 2026)

Working before this increment: ingestion and deduplication, reconciliation with 16 explained statuses,
approval-gated Dynamics writes with idempotency, job queue, daily report, audit hash chain, workflow
builder, AI agents with tool allow-lists, integration registry, Testing Centre.

Gaps and risks found, and what was done:

| Finding | Action |
| --- | --- |
| No service-level measurement or escalation | Built (SLA engine, working calendar, alerts) |
| Failures were only visible by opening the right page | Built (Notification Centre with grouping and cooldown) |
| Schedules and the report day used UTC, wrong by an hour in summer | Built (Europe/London, DST-safe) |
| Three roles; anyone signed in could export personal data | Built (six roles; export, audit and automation are separate permissions) |
| An approval could be applied after the enquiry had changed | Built (stale-record refusal) |
| An automation rule could mark a Dynamics write as pre-approved | Fixed: rules can never approve a Dynamics write |
| Stored daily reports were never deleted by retention | Fixed |
| One Entra app registration does both user sign-in and background access | Built: optional second registration (`ENTRA_SERVICE_*`). Creating it is an Entra administrator task |
| `audit_log` is not pruned by retention | Built: `retention.auditDays` with hash anchors. Default is still "keep": the period is a decision |
| Sessions last 8 hours and cannot be revoked individually | Built: server-side sessions, ended from Administration |
| `/api/internal/tick` has no rate limit (it does require a 24+ character secret) | Built: 12 requests a minute per address |
| Mock sources are blocked at creation in production, not at run time | Built: a mock source fails its sync in production |
| Older tables label times "UTC"; newer pages show UK time | Built: UK time throughout, except the usage-by-day table on Automation Health, which groups by UTC day and says so |

## Readiness by specification section

| § | Area | Status | Notes |
| --- | --- | --- | --- |
| 3 | Connector registry (sources) | Built | `/sources`; kinds in `src/connectors/registry.ts` |
| 3 | Leadpages, Freshdesk, WordPress/Flamingo/CF7, shared mailbox, Dataverse, webhook, REST, CSV | Mock only | Live connectors follow vendor documentation recorded in INTEGRATIONS.md; none run live |
| 3 | Excel import | Built | `.xlsx` only (first worksheet, values only). `.xls` and `.xlsb` are refused with a message |
| 3 | Microsoft Teams | Built, unverified | Alerts post an Adaptive Card to a Workflows webhook. Never run against a tenant — see "Teams" below |
| 3 | Referral partners | Partial | Arrive through the signed webhook or CSV; no partner-specific connector |
| 4 | Command Centre | Built | Observed/estimate labels, date range, source and department filters, drill-down, per-day chart, incomplete-data warning |
| 4 | Remaining command-centre metrics (conversion, revenue, per-owner performance) | Not built | Need Dynamics opportunity data and agreed definitions |
| 5 | Universal ingestion | Built | Idempotent events, grouping, checkpoints, failed source ≠ zero |
| 6 | Email processing | Partial | Read-only mailbox connector, parser rules, original source kept separate from channel. No attachment handling, no thread view (both would store more personal data and need a decision) |
| 7–9 | Leadpages / Freshdesk / WordPress | Mock only | Freshdesk tickets are classified; not every ticket is treated as a sales enquiry. WordPress plugin source is in `wordpress-plugin/`, never installed |
| 10 | Dynamics / Dataverse | Mock only | Read-only by default; metadata inspection page; writes behind four gates |
| 11 | Unified enquiry model | Built | |
| 12 | Reconciliation engine | Built | |
| 13 | Duplicate detection | Built | Never merges or deletes CRM records |
| 14 | Validation engine | Built | Built-in checks plus administrator rules on `/validation` (rule id, severity, fields, evidence, recommended action, detected and resolved times). Custom rules flag; they never change a status |
| 15 | Missed Lead Recovery | Built | Recovered count tracked from this release onward (`everMissingAt`) |
| 16 | Dynamics task automation | Built (recommendation only) | Findings, approval-gated creation, task templates with working-hours due times. No task-quality scoring |
| 17 | Lead allocation | Built (recommendation only) | Rules, round robin / fewest open leads, fallback owner, reasons shown, per-rule limit on open leads, owners marked as away by hand. Does not read calendars or out-of-office status |
| 18 | Lead journey | Built | Observed, inferred, expected and missing steps are labelled |
| 19 | SLA and escalation | Built | UK working hours, bank holidays entered by an administrator, policy per department/source/priority, grace, at-risk warning, one escalation level per policy with extra recipients. No longer chain than that |
| 20 | Automation rules | Built (simple) | Condition → proposed action, dry run by default, SLA triggers, overlap and unreachable-rule warnings, replay against open enquiries of the last 30 days. Replay uses each enquiry's current state, not its past state |
| 21 | AI lead intelligence | Mock only | Classification and scoring validated and labelled as suggestions; no live model call made |
| 22 | AI Lead Assistant | Built (built-in engine); model mode mock only | `/assistant`. Read-only look-ups under the asker's permissions and department, links to records, follow-ups go to the Approval Centre. Model mode has only been run with a fake provider in tests |
| 23 | Lead enrichment | Built | Domain classification; optional MX look-up and SSRF-guarded website check, both off by default and never run against the internet from this build. Suggestions only |
| 24 | Approval Centre | Built | Current vs proposed values, bulk decisions with per-item checks, expiry, reopen, stale-record refusal, notes |
| 25 | Integration reliability | Partial | Retries with backoff, dead-letter queue, health page, failure alerts, circuit breaker on scheduled polling, incident timeline. Status reads "Partial" only because no live service has failed against it |
| 26 | Scheduled automation | Built | UK time, DST-safe, no overlapping jobs, history. No administrator-editable schedule beyond source intervals and report hour |
| 27 | Daily reports | Built | Email delivery never exercised |
| 28 | Executive reporting | Built | `/executive`: period against previous period, observed/estimate labels, incomplete-data warnings, CSV. No revenue or conversion figures (no data to count them from) |
| 29 | Notification Centre | Partial | In-app built; Outlook email and Teams written, neither ever delivered to a real tenant. "Send a test alert" is there to check them |
| 30 | Testing Lab | Built | Synthetic leads are never stored as enquiries |
| 31 | Security architecture | Partial | See SECURITY.md and THREAT-MODEL.md. Remaining gaps are external: penetration test, DAST scan, WAF, mailbox scoping |
| 32 | Roles | Built | Six roles plus department restriction from Entra app roles, enforced on every page, export and action. Off until `access.departmentRoles` is filled in |
| 33 | Audit | Built | Hash-chained; visible to auditors and administrators; CSV export; optional retention with anchors |
| 35–36 | Design and navigation | Built | Five menu groups, enquiry search, private saved views |
| 37 | Testing | Built | 145 automated tests. No automated browser suite in CI |
| 38 | Cloud readiness | Partial | Dockerfile and deployment guide written; image never built or deployed |
| 40 | Documentation | Built | Index in README |

## Still open

Everything here is waiting on something outside the code. Items the earlier list numbered 3, 6, 9–13
and 17–28 are built and have moved to the tables above.

### Needed before a read-only launch

| # | Item | Blocked by |
| --- | --- | --- |
| 1 | Connect each source to a non-production account and run the live checks in TESTING.md | Credentials for Leadpages, Freshdesk, WordPress admin, a test shared mailbox |
| 2 | Connect to the development Dynamics environment, inspect metadata, confirm field mapping | Application user in the dev environment (DYNAMICS-TRIAL-SETUP.md) |
| 3 | Create the second (service) Entra registration and set `ENTRA_SERVICE_*` | Entra administrator |
| 4 | Restrict Graph mailbox access to the named mailboxes and prove it with a denied read | Exchange administrator |
| 5 | Agree SLA targets, escalation delays, working hours and bank holidays; enter them | Business owner. Shipped targets (2 h lead, 4 h task) are placeholders |
| 6 | Create department app roles in Entra, map them in `access.departmentRoles`, assign people | Decision on who sees which department |
| 7 | Build and deploy the container to approved hosting; run the scheduler from the platform timer | Hosting decision |
| 8 | Confirm report and alert email with a real mailbox | Mail.Send consent for the sender mailbox |
| 9 | Decide the audit-log retention period and set `retention.auditDays` | Security / data-protection owner |
| 10 | Replace placeholder logo with the approved asset | Brand owner |
| 11 | Run a DAST scan and a penetration test | StackHawk API key; a tester |

### Needed before controlled automation

| # | Item | Blocked by |
| --- | --- | --- |
| 12 | Approved lead and task creation in the dev Dynamics environment; verify duplicate-detection behaviour | Item 2, write authorisation |
| 13 | Validate allocation rules, limits and task templates against real owner lists | Business rules |
| 14 | Create the Teams Workflows flow, add its URL in the Integration Centre, send a test alert | Someone with rights to create the flow |

### Needs data or a decision that does not exist yet

| # | Item | Blocked by |
| --- | --- | --- |
| 15 | Conversion, revenue and per-owner performance measures | Dynamics opportunity data and agreed definitions |
| 16 | Model-worded assistant answers and AI classification on real enquiries | An approved AI provider and its key |
| 17 | MX look-ups and website checks for enrichment | Approval for outbound DNS and HTTPS from the host |
| 18 | Email attachments and thread view | Data-protection decision (more personal data stored) |
| 19 | Unattended low-risk Dynamics writes | Explicit business authorisation per rule; deliberately not possible today |
| 20 | Browser test suite in CI | — (browser checks are run by hand and recorded in TESTING.md) |

## Teams

Checked against Microsoft Learn on 16–17 December 2026 (sources in INTEGRATIONS.md):

- Sending a channel message through Microsoft Graph with application permissions is supported only
  for data migration, so an unattended service cannot post alerts that way.
- Office 365 connectors and their incoming webhooks are retired.
- The supported route is a Teams **Workflows** flow with the trigger "When a Teams webhook request is
  received", which accepts an HTTPS POST of an Adaptive Card message.

Teams delivery is **built to that documented payload and has never been run against a tenant**. The
flow has to be created by someone in the organisation; its URL is stored encrypted as a
"Microsoft Teams (Workflows webhook)" connection. Use "Send a test alert" on the Notification Centre
to confirm it. Cards carry the alert title, text and a link — never customer details.

## Installable app (added 17 December 2026)

| Item | Status |
|---|---|
| Web app manifest, icons, shortcuts | Built (icons are renderings of the placeholder mark) |
| `/install` page with one-tap install and per-device steps | Built |
| Bottom navigation bar on small screens | Built |
| Offline notice (storage-free service worker) | Built |
| Tried on real iPhone, Android, Windows and Mac | Not done — needs the application hosted on HTTPS |
| Microsoft sign-in inside the installed app | Not verified — needs the Entra registration |
| Push notifications to devices | Not built — needs a decision; alerts already go by email and Teams |
| App-store or managed-device distribution (Intune) | Not built — organisation's decision |

## PR AI — Connect (added 17 December 2026)

Full table in `docs/CONNECT.md`. Open items:

| Item | Status | Blocked by |
| --- | --- | --- |
| Run schema discovery against the dev Dynamics environment | Needs credentials | Entra app registration with read access to table definitions |
| Map Course, Price, Course date and Booking for the real environment | Needs the above | An administrator who knows the tables |
| Install Core on a staging WordPress site (MySQL, real cron, https) | Needs access | A staging site and the hosted platform |
| Course Sync and Dynamic Pricing plugins, with preview, approval and rollback | Built on mock data; tested on a local WordPress | Real mappings and a staging site to verify |
| Intelligent Lead Capture plugin with local queue and retry | Built; tested locally | Capture from Contact Form 7, Gravity Forms and others is not built |
| Availability and Booking, Content Sync, Course Assistant, Customer Portal | Built on mock data; tested locally | Confirm which table is the authoritative booking system; decide how customer accounts are verified |
| Write accepted bookings to Dynamics and email the customer | Not built | Booking mapping in write mode and explicit authorisation |
| AI-written mode for the Course Assistant | Not built | An approved AI provider; the rule-based mode stays as the default |
| Apply data-quality corrections from Connect | Not built | Would be a Dynamics write; needs authorisation |
| SharePoint, Power Automate, Microsoft Forms, Google Sheets, GA4 connectors | Planned | Power Automate HTTP action needs a premium licence; Google needs a service account |
| Leadpages REST polling | Not built | API details not confirmed from official documentation |
| Shared store for rate limits and nonces if more than one instance runs | Open | Hosting decision |
| Translation files for the plugin | Open | Strings are English and escaped but not yet wrapped for translation |

## Product website (added 17 December 2026)

| Item | Status |
|---|---|
| `/welcome` page from the Figma design, phone to desktop, light and dark | Built, viewed locally |
| Official PR AI logo on the page | Uses the placeholder wordmark until logo files are supplied |
| The "Status" section wording | Fixed text; update it by hand when the test record in `docs/CONNECT.md` changes |
| Additional pages (documentation) | Not built |
| Plugins page (`/welcome/plugins`) | Implemented, viewed locally; not yet seen on the live address |
| A page per plugin, common questions, phone menu, link previews | Implemented, viewed locally; previews not yet checked on a live address |
| Demo mode (`LEADFLOW_ENV=demo`) | Implemented, tested locally on a production build; not yet tried on Vercel |
| WordPress screenshots on the plugin pages | Planned: needs pictures from a real WordPress site |
| Official PR AI logo and link-preview picture | Needs the official files; placeholders in `public/brand/` |

## Phone home screen (added 17 December 2026)

| Item | Status |
|---|---|
| Today screen with role-aware queues, in the phone tab bar | Built, tested, viewed locally |
| Approving or declining directly from Today | Not built: it opens the existing page, which holds the safeguards (typed counts, re-checks) |
| Push notifications | Not built: the service worker stores nothing and has no push, by rule 29 |
| App-store (native) app | Not built; needs Apple and Google developer accounts |
| Tried on a real iPhone or Android device | Not yet |

## Vercel hosting (added 17 December 2026)

| Item | State |
|---|---|
| Schedule file and `GET` scheduler entry point | Implemented, tested locally |
| Five-minute timer from GitHub Actions (free Vercel plan allows daily only) | Implemented; not yet run against a live address; timing is best-effort |
| Step-by-step guide | Written; Vercel specifics unverified against Vercel's documentation |
| A deployment on Vercel with hosted PostgreSQL and Entra sign-in | Not done: needs the owner's accounts and approval of costs |
| Shared (not per-instance) rate limiting for serverless hosts | Planned |

## Not yet verified

- No connector has called a live service. No Dynamics record has been read or written.
- OpenAI, Azure OpenAI and Gemini request formats were written from memory, not from current
  documentation. The Claude integration uses the official SDK but has not been run with a key.
- The gov.uk bank-holiday JSON layout accepted by the SLA page was written from memory; gov.uk was
  not reachable from the build environment. Pasting plain dates always works.
- Entra sign-in, report email, notification email and the Docker image have not been exercised.
- The LeadFlow Connector plugin has never been installed on a site. The Connect Core plugin has been
  installed on a local WordPress only (see below).
- The Mermaid diagrams in DATA-FLOWS.md have not been rendered.
- No DAST scan has been run.
- Teams delivery, the Lead Assistant's model mode, MX look-ups and the website check have run only
  against test doubles. The website check's DNS pinning has not been exercised against the internet.
- The Excel reader was tested with workbooks built in the test suite, not with files saved by Excel,
  Numbers or Google Sheets.
- Department restriction and the second Entra registration have not been exercised with real tokens.
- UK GDPR and Cyber Essentials: the design takes them into account. No assessment has been made and
  no compliance is claimed.
