# PR AI — Connect

*Connect. Automate. Synchronise.* Formerly "PR AI — Dynamics Automation Suite"; the lead automation
suite is unchanged and Connect adds the integration platform around it (see `docs/CONNECT.md`).

An internal automation platform for Microsoft Dynamics 365. It began as **LeadFlow**, the
Omnichannel Lead Automation & Reconciliation Centre, which is now the suite's lead automation
module. Around it the suite adds a workflow builder and execution engine, specialist AI agents, an
Integration Centre, an automation health dashboard and a Testing Centre. The folder, package and
some internal identifiers (cookie, header and environment-variable names) keep the `leadflow` name
so existing deployments and integrations do not break.

The lead module collects every enquiry from every channel, works out which records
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
| Lead automation steps: extraction, classification, validation, de-duplication, qualification and scoring, assignment | Built, tested |
| Workflow builder (drag-and-drop canvas, conditions, templates, description-to-draft) and engine (background runs, retries with back-off, dead-letter queue, idempotency, cancellation, dry run, simulation) | Built, tested |
| Draft → testing → production with immutable versions and rollback; manual, schedule, webhook, lead and email triggers; approval checkpoints | Built, tested |
| Eight specialist AI agents with per-agent tool permissions; propose-only CRM tools; prompt-injection defences | Built, tested with built-in rules and a scripted model; **no real model call was made** |
| Integration Centre: Microsoft Graph, Dataverse, OAuth 2.0, REST, MCP, outbound webhook, Claude, OpenAI, Azure OpenAI, Gemini | Built; request handling tested with stubbed responses; **not run against any live service** |
| Automation health dashboard, AI token and API usage metering | Built, tested |
| Testing Centre: synthetic leads, 17-case regression pack, mock responses, failure simulation, agent evaluation, connectivity checks | Built, tested |
| PR AI design tokens, light and dark themes, responsive navigation | Built; logo files are placeholders until the official assets are supplied |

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
in any of the six roles. Delete `.data/` to start again.

```bash
npm test             # 203 tests, in-memory database, no network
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
src/modules/       the suite's modules, each independent of the others' internals:
  workflows/         definition types, validation, step handlers, engine, versions, triggers, templates, generator
  agents/            agent roles, tool registry, runtime, model providers, injection guard
  integrations/      Integration Centre kinds, encrypted store, connectivity checks, MCP client
  leads/             lead pipeline: extract, classify, validate, de-duplicate, score, assign
  testing/           synthetic lead generator, regression cases, test runner
  seed.ts            creates built-in agents, template workflows and test cases at start-up
src/lib/           sessions, crypto, audit log, HTTP + SSRF guard, webhook pipeline, queries
src/app/           Next.js pages, server actions (actions.ts, suite-actions.ts) and API routes
wordpress-plugin/  read-only companion plugin for Flamingo / Contact Form 7
tests/             scenario, security, automation, workflow and platform tests
docs/              architecture, security, integrations, deployment, runbook and more
```

## Documentation

| Document | For |
| --- | --- |
| [BACKLOG](docs/BACKLOG.md) | **Readiness tracker**: built, partial, mock-only, awaiting credentials; prioritised backlog |
| [CHANGELOG](docs/CHANGELOG.md) | What changed in each increment |
| [AUTOMATION-RULES](docs/AUTOMATION-RULES.md) | Rules, SLA policies, calendar, allocation, approvals, alerts, schedules |
| [USER-GUIDE](docs/USER-GUIDE.md) | Day-to-day use for lead processing staff |
| [API](docs/API.md) | The HTTP endpoints and how each is authenticated |
| [DATA-RETENTION](docs/DATA-RETENTION.md) | What is stored, for how long, and what deletes it |
| [DATA-FLOWS](docs/DATA-FLOWS.md) | Data flow diagrams |
| [THREAT-MODEL](docs/THREAT-MODEL.md) | Threats and controls |
| [BACKUP-RECOVERY](docs/BACKUP-RECOVERY.md) | Backup, restore and rollback procedures |
| [ENTRA-APP-REGISTRATION](docs/ENTRA-APP-REGISTRATION.md) · [GRAPH-PERMISSIONS](docs/GRAPH-PERMISSIONS.md) · [DATAVERSE-PERMISSIONS](docs/DATAVERSE-PERMISSIONS.md) | Microsoft setup guides |
| [DYNAMICS-TRIAL-SETUP](docs/DYNAMICS-TRIAL-SETUP.md) | Setting up a development Dynamics environment |
| [SOURCE-CONNECTORS](docs/SOURCE-CONNECTORS.md) | Setting up each lead source |
| [ROADMAP](docs/ROADMAP.md) | What is built, what comes next, and what needs credentials, licences or infrastructure |
| [WORKFLOWS](docs/WORKFLOWS.md) | Building, publishing, running and rolling back workflows |
| [AI-AGENTS](docs/AI-AGENTS.md) | What agents may do, when a model is used, injection defences |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How it fits together, data flows, hosting options |
| [SECURITY](docs/SECURITY.md) | Controls, data protection, threat model |
| [INTEGRATIONS](docs/INTEGRATIONS.md) | Each platform: what was verified, permissions, setup |
| [DATA-MAPPING](docs/DATA-MAPPING.md) | Field mappings from each source to the enquiry model and Dynamics |
| [RECONCILIATION-RULES](docs/RECONCILIATION-RULES.md) | Matching, statuses and thresholds |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Azure deployment, configuration, rollback |
| [DEPLOYMENT-VERCEL](docs/DEPLOYMENT-VERCEL.md) | Vercel settings step by step (prepared, not tested) |
| [RUNBOOK](docs/RUNBOOK.md) | Day-to-day operation and incident handling |
| [ADMIN-GUIDE](docs/ADMIN-GUIDE.md) | Using the application |
| [TESTING](docs/TESTING.md) | Test coverage and how to test against real systems |
| [RISK-REGISTER](docs/RISK-REGISTER.md) | Known risks and mitigations |
| [PRODUCTION-READINESS](docs/PRODUCTION-READINESS.md) | Go-live checklist and phased plan to January 2027 |
