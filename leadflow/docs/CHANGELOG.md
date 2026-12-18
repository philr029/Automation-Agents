# Changelog

## Unreleased — demo mode and website additions (18 December 2026)

- **Demo mode** (`LEADFLOW_ENV=demo`): one setting turns a deployment into a look-around copy with no
  database, Entra or Dynamics needed. Data is synthetic and held in memory, sign-in is the role picker
  ("Open the demo"), Dynamics writes are off, and every outbound request is refused at one guarded
  `netFetch`. An amber "DEMO" banner stays on every page. It must be chosen: an unset value on a public
  host is still production. Checked locally on a production build (all 34 pages open, no errors);
  **not yet tried on Vercel**, where each server instance would hold its own temporary data.
- **A page for each plugin** (`/welcome/plugins/<slug>`): what it adds, where its settings are, what
  it stores, what happens when Connect is unavailable, how to check it and what deleting removes.
  All restated from each plugin's readme; a test checks shortcode names against the plugin code.
  There are no WordPress screenshots: none have been taken on a real site.
- **Common questions** on the plugins page, a **phone menu** on the website, and **link previews**
  (title, description and `public/brand/social-preview.png`, generated from the placeholder wordmark
  by `scripts/social-preview.cjs`; regenerate it when the official logo arrives).
- The app address now falls back to the Vercel address when `APP_BASE_URL` is unset.
- Fixed a test that depended on the calendar (retention), which began failing on 18 December.
- 214 tests in twelve files. Website pages viewed locally at 390, 768 and 1440 px, light and dark.

## Unreleased — plugins page on the product website (17 December 2026)

- **`/welcome/plugins`**: a public page for the WordPress plugins, designed in the Figma file
  "PR AI — Connect website" (frame "PR AI — Connect / Plugins (1440)") and built from it. Connect Core
  first, then what each add-on does and needs, then the four install steps. Wording only: no records,
  no forms and no downloads; the ZIP files stay with the administrator.
- The website header and footer are now shared (`src/app/welcome/site.tsx`). The overview links to
  the new page, and it is also open while a deployment is waiting for its settings.
- Viewed in a browser locally at desktop and phone width, light and dark. 1 new test.
- **Polish pass, designed in Figma first**: the plugins page gains a "How a request travels" panel
  beside the heading, a tile that completes the add-on grid and points to the install steps, aligned
  "Needs" rows, a closing band, and a marked current page in the header. The set-up page is redrawn to
  match the website (frame "PR AI — Connect / Set-up needed (1440)"): three steps, then the missing
  setting names. Still names only, never values. Viewed locally at 390, 768 and 1440 px, light and
  dark: no console errors and no sideways scrolling.

## Unreleased — set-up page for an unconfigured deployment (17 December 2026)

- A deployment on a public host with no settings used to crash on start, so nothing was visible.
  It now serves a **set-up page** (`/setup`) listing the names of the missing settings. The product
  page `/welcome` stays open; every other page shows the set-up page and every API answers 503.
- **Safety fix:** on a host that sets `VERCEL`, an unset `LEADFLOW_ENV` now means production. Before,
  such a deployment would have been in development mode (role-picker sign-in, known session secret).
- Checked locally with a production build started as an unconfigured hosted deployment. 3 new tests.

## Unreleased — Vercel free plan (17 December 2026)

- Vercel's free plan refused the five-minute schedule at deploy time. `vercel.json` now asks for one
  call a day, which that plan accepts.
- A GitHub Actions workflow (`.github/workflows/connect-scheduler.yml`) makes the five-minute call
  instead. It does nothing until the repository secrets `CONNECT_BASE_URL` and
  `CONNECT_WORKER_SECRET` are set. Not yet run against a live address.

## Unreleased — prepared for Vercel (17 December 2026)

- `vercel.json` asks Vercel to call the scheduler endpoint every five minutes. The endpoint now also
  answers `GET` with `CRON_SECRET` (at least 24 characters), because Vercel's scheduled jobs send
  `GET`. `POST` with `WORKER_SECRET` is unchanged. No valid secret, no work.
- Migration files are kept in the traced build output, so a serverless host ships them.
- [DEPLOYMENT-VERCEL](DEPLOYMENT-VERCEL.md): step-by-step settings, plan limits to confirm and what
  behaves differently from an always-on host.
- **Not deployed and not tested on Vercel.** Vercel's behaviour was not checked against its
  documentation. 4 new tests cover the endpoint's authorisation and the schedule file.

## Unreleased — phone home screen (17 December 2026)

- **Today** (`/today`): a one-column home screen for phones. Shows what is waiting for the signed-in
  person — approvals, website publications, booking requests and alerts — plus four counts that
  need attention. It is the first tab of the phone tab bar and an installed-app shortcut.
- Each section follows the permission and department scope of the page it opens. Booking rows show
  the reference, course and places only. It never says "all clear" while a connection is failing.
- Decisions are still made on the existing pages; Today links to them. No push notifications.
- Viewed in a phone-sized browser locally (administrator and viewer, light and dark). 2 new tests.

## Unreleased — product website (17 December 2026)

- **`/welcome`**: a product website for Connect, built from the Figma file "PR AI — Connect website".
  Open without sign-in; wording only, no records. Works from 390 px to desktop, light and dark.
  Linked from the sign-in page. Plugin versions on it come from the plugin list. Icons are the
  app's own icon set; the same icons are components in the Figma file.
- Viewed in a browser locally only. No pricing, sign-up or contact form, by design.

## Unreleased — PR AI Connect, phases 2 to 5 (17 December 2026)

Built and tested on synthetic records and a local WordPress only. Status table: `docs/CONNECT.md` section 6.

### Added

- **Sync & Publishing**: hourly read of mapped courses, prices and course dates into Connect;
  eligibility rules that fail closed; preview, approval, rejection and rollback of what websites receive.
- **Booking Requests** page (requests re-checked before acceptance; never confirmed by the API),
  customer-portal access per email address, and **Data Quality** page with a labelled time-saved estimate.
- Connect API routes: `catalog/courses`, `catalog/prices`, `catalog/sessions`, `leads`,
  `availability/check`, `bookings`, `assistant/ask`, `portal/bookings`.
- Seven WordPress plugins at 1.0.0 (Course Sync, Pricing Sync, Lead Capture, Availability, Content
  Sync, Course Assistant, Customer Portal) and Core 1.1.0 with the add-on base class.
- Migration `0005`. Retention: catalogue sync records 90 days, booking requests one year.
- 20 new automated tests (196 in total).

### Not built

- Writing bookings to Dynamics, emailing customers, an AI mode for the assistant, capture from
  third-party form plugins, applying data-quality corrections, and the SharePoint, Power Automate,
  Microsoft Forms, Google Sheets and GA4 connectors.

## PR AI Connect, phase 1 (17 December 2026)

The product is now **PR AI — Connect** ("Connect. Automate. Synchronise."). Existing lead automation
is unchanged. Tested on synthetic data and a local WordPress only; nothing was run against a live
Dynamics environment or hosted site. Audit, plan and status: `docs/CONNECT.md`.

### Added

- **Connector SDK** (`src/sdk`): a validated manifest per connector, a catalogue of 14 (9 built, 5
  listed as not built), test helpers and an example. **Connector Marketplace** page.
- **Dataverse schema discovery and field mapping** (Dynamics 365 page): lists the environment's
  tables, reads columns, choices and relationships on request, and lets an administrator map
  Course, Price, Course date, Booking, Product, Price list, Campaign and Opportunity to whichever
  tables and columns actually hold them. Mappings are validated and flagged if the schema changes.
- **Connect site API v1** (`/api/connect/v1`): signed per-site requests with replay protection.
  OpenAPI description in `docs/openapi/connect-v1.yaml`.
- **PR AI Connect Core** WordPress plugin 1.0.0: settings, signed client, hourly check, Site Health
  test, diagnostics, stale-tolerant cache, queued error reporting, API for later plugins.
  `npm run build:plugins` produces installable ZIPs.
- **WordPress Plugins** page: register sites, issue and rotate keys, disable a site, see versions
  and reported errors.
- **Error Management** page: dead-letter queue with replay and set-aside by a person.
- Migration `0004`; retention for nonces (24 hours), site reports (90 days), set-aside jobs (30 days).
- 27 new automated tests (176 in total), including a PHP-to-TypeScript signature contract test.

### Changed

- Product name and tagline text. No artwork was changed.
- CI lints and packages both plugins.

### Fixed (found while testing this change)

- Success notices on the new pages read "failed: NEXT_REDIRECT".
- The one-time secret was not shown on a plain-http development address.
- Automation administrators could not open Error Management.

### Not built, by design

Billing, subscriptions, public registration, any write to Dynamics or to website content.

## Unreleased — installable app (17 December 2026)

### Added

- **Install as an app** on phones, tablets and computers. `/install` is the address to give staff: it
  has a one-tap install button where the browser offers one and written steps for iPhone and iPad,
  Android, Windows and Mac. Web app manifest with icons and shortcuts to the Approval Centre,
  All Enquiries, Notifications and Search.
- **App-style navigation on small screens**: a five-item bar at the foot of the screen (Home,
  Enquiries, Approvals, Alerts, Search) with pending and alert counts, clear of the notch and home
  indicator. The full menu is unchanged.
- **Offline notice**: a service worker that shows "You are offline" when a page cannot load. It
  stores nothing on the device (new rule 29 in `leadflow/CLAUDE.md`).

### Not verified

- Installation was checked in headless Chromium only. It has not been tried on a real iPhone,
  Android device, Windows or Mac, and Microsoft sign-in inside an installed app has not been tried
  at all. Installing needs HTTPS, so it can only be tried for real once the application is hosted.
- Icons are renderings of the placeholder mark.

## Unreleased — completion increment (17 December 2026)

Builds every backlog item that did not need the organisation's credentials, tenant or decisions.
Tested on synthetic data only: 145 automated tests and browser checks. BACKLOG.md lists what is still
open and why.

### Added

- **Lead Assistant** (`/assistant`): answers questions from application data through six read-only
  look-ups, under the asker's permissions and department, with links to the records used. A follow-up
  can be proposed into the Approval Centre. Optional model mode sends a model counts, statuses and
  ENQ references only, and discards an answer that names a record that was not looked up.
- **Configurable validation rules** (`/validation`): administrators add checks (required, pattern,
  length, blocked domain) with severity, message and recommended action. Findings carry rule id,
  evidence, detection and resolution times. Unsafe patterns are refused.
- **Task templates** (`/tasks`): wording, priority and a working-hours due time for proposed tasks.
- **Rule analysis** (`/automation`): warnings for overlapping and unreachable rules; replay of a rule
  against open enquiries of the last 30 days without proposing anything.
- **Department-level access**: Entra app roles map to departments; lists, counts, exports, enquiry
  pages, approvals, alerts, the assistant and reports are limited accordingly.
- **Server-side sessions**: a session row backs each cookie; administrators can end a session.
- **Separate service identity**: optional `ENTRA_SERVICE_*` registration for unattended access.
- **Reliability**: scheduled polling of a failing connection backs off (circuit breaker); each outage
  is recorded as an incident with a timeline; a mock source refuses to run in production.
- **SLA escalation**: one second-level alert per breach after a per-policy delay, with extra recipients.
- **Microsoft Teams alerts** through a Workflows webhook (Adaptive Card), with a test-alert button.
- **Allocation**: per-rule limit on open leads; owners can be marked as away.
- **Excel import**: `.xlsx` files through the existing import, with archive size and entry limits.
- **Enrichment**: email-domain classification, optional MX look-up and website check behind an SSRF
  guard that resolves DNS, refuses private addresses, pins the connection and re-checks redirects.
- **Erasure**: an administrator can erase one enquiry; source events become identifier-only tombstones.
- **Audit retention** with hash anchors, and CSV export of the audit log for auditors.
- **Executive report** (`/executive`) with previous-period comparison and CSV; **Search** with saved views.

### Changed

- Every table now shows UK time (Europe/London). The usage-by-day table on Automation Health still
  groups by UTC day and is labelled.
- `/api/internal/tick` is limited to 12 requests a minute per address.
- Saving a validation rule re-checks open enquiries straight away.

### Not done, and why

- Nothing has run against a live service; Teams, email, model mode, MX and website checks included.
- No revenue or conversion measures: the application holds no data to count them from.
- No DAST scan: the scanner in the build environment has no API key.

## Unreleased — operations increment (December 2026)

Tested on synthetic data only. See BACKLOG.md for what is partial, mocked or waiting.

### Added

- **SLA and escalation**: working calendar (Europe/London, administrator-entered bank holidays),
  policies by department, source and priority, states with explanations, 15-minute checks,
  `SLA at risk` and `SLA breached` rule triggers, SLA Monitoring page.
- **Notification Centre**: in-app alerts for SLA, failing sources, dead jobs, failed actions and
  expired approvals, with grouping, acknowledgement and cooldown. Optional Outlook email (off by
  default, never exercised).
- **Lead journey** on each enquiry: observed, inferred, expected and missing steps.
- **Allocation** recommendations with configurable rules, reasons and a preview of what the rules
  would recommend.
- **Approval Centre**: current vs proposed values, bulk decisions, expiry and reopen, refusal when the
  enquiry changed after the proposal was made.
- **Command Centre**: observed/estimate labels, service-level figures, recovered enquiries, open
  alerts, per-day chart, net time-saved estimate with its formula, incomplete-data warning.
- **Scheduled Jobs** page with timetable and history.
- **Roles**: automation administrator, department manager and auditor join administrator, reviewer
  and viewer. Entra app roles `LeadFlow.AutomationAdmin`, `LeadFlow.Manager`, `LeadFlow.Auditor`.
- Documentation: backlog and readiness tracker, automation rules, HTTP interface, data retention,
  Entra / Graph / Dataverse guides, trial environment setup, source connectors, threat model, backup
  and recovery, data flows, user guide.

### Changed

- Scheduling and the daily report use UK time. `reports.sendHourUtc` is replaced by
  `reports.sendHourLocal`; an existing value is carried over as the same clock hour.
- CSV export now needs the export permission (manager, auditor, administrator). Viewers and reviewers
  can no longer export.
- The audit log is visible to auditors as well as administrators.
- Rules, workflows, agents and test cases are managed by automation administrators. Source
  connections, integrations, settings and the Dynamics write switch stay with system administrators.
- Navigation is grouped into Operations, Intelligence, Automation, Reporting and Administration.

### Fixed

- An automation rule could mark a Dynamics write as pre-approved. Rules can no longer approve writes.
- Stored daily reports were not removed by retention.
- Form fields with a pattern rejected valid input in current browsers.
- The approval comparison table caused sideways scrolling on phones.

### Database

- Migration `0002`: `enquiries.ever_missing_at`, `enquiries.sla`, `actions.basis`, table
  `notifications`. Forward-only.

## 0.2 — Dynamics Automation Suite

Workflow builder, AI agents, integration registry, Automation Health, Testing Centre.

## 0.1 — LeadFlow

Ingestion, reconciliation, approval-gated automation, daily report, audit log.
