# Changelog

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
