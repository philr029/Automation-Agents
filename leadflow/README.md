# LeadFlow — Omnichannel Lead Automation & Reconciliation Centre

An internal application that collects every enquiry from every channel, works out which records
describe the same enquiry, and checks that each one has been recorded and followed up in
Microsoft Dynamics 365. It reports what is missing, unassigned, overdue or uncertain, and
recommends the next step. People approve anything that would write to Dynamics.

Internal use only: there is no public registration, pricing or billing.

## What works today

| Area | State |
| --- | --- |
| Unified enquiry model, de-duplication and correlation across channels | Built, tested |
| Reconciliation against Dynamics leads, contacts, accounts and tasks (16 statuses, each with explanation and evidence) | Built, tested |
| Task monitoring, missing-lead and missing-task detection | Built, tested |
| Review queue, approvals, idempotent execution, dry-run, emergency stop | Built, tested |
| Daily report (stored, HTML email body, CSV export, history) | Built, tested |
| Source monitoring, background jobs, checkpoints, retries, historical reconciliation | Built, tested |
| Entra ID sign-in, roles, audit log with integrity check, encrypted credentials | Built, tested (Entra flow not exercised against a real tenant) |
| Connectors: Microsoft Graph mail, Dataverse, Freshdesk, WordPress (via companion plugin), Leadpages webhook, custom webhook, CSV | Written against official documentation; **not yet run against live systems** — no credentials were available |
| Mock connectors and synthetic data | Built; labelled MOCK everywhere they appear |
| Optional AI suggestions (Azure OpenAI) | Built, off by default; output validation tested, live call not exercised |

Everything shown by a fresh development install comes from **mock connectors with synthetic
data**. The yellow "MOCK DATA" banner stays on screen while any mock source is enabled. See
[docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md) for what remains before go-live.

## Run it locally

Requires Node.js 22.

```bash
cd leadflow
npm ci
npm run dev          # http://localhost:3000
```

No configuration is needed: an embedded PostgreSQL-compatible database is created in `.data/`,
mock sources are seeded, and the scheduler runs in-process. Sign in through the development page
as Administrator, Reviewer or Viewer. Delete `.data/` to start again.

```bash
npm test             # 42 tests, in-memory database, no network
npm run typecheck
npm run lint
npm run build
```

## Where things are

```
src/domain/        types, the 16 statuses, validated settings
src/db/            schema (Drizzle) and client (PostgreSQL, or embedded PGlite for dev/test)
src/connectors/    one file per platform + registry; types.ts is the connector contract
src/mock/          MOCK connectors and the synthetic scenario
src/engine/        ingest → correlate → reconcile → decide; email parsing; classification; task monitor
src/automation/    rules → proposed actions → approval → gated, idempotent execution
src/jobs/          database-backed job queue and scheduler
src/reports/       daily report
src/ai/            optional, validated AI suggestions
src/lib/           sessions, crypto, audit log, HTTP + SSRF guard, webhook pipeline, queries
src/app/           Next.js pages, server actions and API routes
wordpress-plugin/  read-only companion plugin for Flamingo / Contact Form 7
tests/             scenario, security and automation tests
docs/              architecture, security, integrations, deployment, runbook and more
```

## Documentation

| Document | For |
| --- | --- |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How it fits together, data flows, hosting options |
| [SECURITY](docs/SECURITY.md) | Controls, data protection, threat model |
| [INTEGRATIONS](docs/INTEGRATIONS.md) | Each platform: what was verified, permissions, setup |
| [DATA-MAPPING](docs/DATA-MAPPING.md) | Field mappings from each source to the enquiry model and Dynamics |
| [RECONCILIATION-RULES](docs/RECONCILIATION-RULES.md) | Matching, statuses and thresholds |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Azure deployment, configuration, rollback |
| [RUNBOOK](docs/RUNBOOK.md) | Day-to-day operation and incident handling |
| [ADMIN-GUIDE](docs/ADMIN-GUIDE.md) | Using the application |
| [TESTING](docs/TESTING.md) | Test coverage and how to test against real systems |
| [RISK-REGISTER](docs/RISK-REGISTER.md) | Known risks and mitigations |
| [PRODUCTION-READINESS](docs/PRODUCTION-READINESS.md) | Go-live checklist and phased plan to January 2027 |
