# Changelog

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
