# Architecture

## Overview

LeadFlow is one Next.js application backed by PostgreSQL. Connectors pull or receive records from
each platform and normalise them into *source events*. The engine groups events into *enquiries*,
compares each enquiry with a snapshot of Dynamics 365, and assigns a status with an explanation and
evidence. Automation rules turn exceptions into *proposed actions* that people approve.

```mermaid
flowchart LR
  subgraph Sources
    LP[Leadpages<br/>webhook · CSV · email]
    WP[WordPress<br/>Flamingo · CF7 plugin]
    FD[Freshdesk<br/>API · webhook]
    M365[Microsoft 365<br/>shared mailbox]
    WH[Custom webhooks]
    CSV[CSV import]
  end
  subgraph LeadFlow
    C[Connectors<br/>normalise + verify]
    ES[(Source events<br/>unique per source record)]
    CO[Correlate<br/>group into enquiries]
    R[Reconcile + decide<br/>status · explanation · evidence]
    A[Automation rules<br/>proposed actions]
    Q[Review queue<br/>human approval]
    X[Gated executor<br/>idempotent]
    REP[Daily report]
    AUD[(Audit log<br/>hash chained)]
  end
  D365[(Dynamics 365<br/>Dataverse)]
  LP & WP & FD & M365 & WH & CSV --> C --> ES --> CO --> R
  D365 -- read: leads, contacts, accounts, tasks, owners --> R
  R --> A --> Q --> X
  X -- create lead / task, only when every gate is open --> D365
  R --> REP -- Graph sendMail --> M365
  C & R & Q & X --> AUD
```

## Components

| Component | Location | Responsibility |
| --- | --- | --- |
| Connector contract | `src/connectors/types.ts` | `sync`, `verifyWebhook`, `parseWebhook`, `describe`. Adding a source means adding one file and a registry entry. |
| Event store | `source_events`, `event_refs` | One row per source record, unique on `(source_id, source_record_id)`: re-delivery and re-polling cannot create duplicates. |
| Correlation | `src/engine/ingest.ts`, `scoring.ts` | Groups events into enquiries; chooses the *original* source (a notification email never overrides the form it reports). |
| CRM snapshot | `crm_records` | Minimal copy of the Dynamics records needed for matching, refreshed each cycle and expired by retention. |
| Reconciliation | `src/engine/reconcile.ts`, `decide.ts` | Batch matching with one-lead-per-enquiry assignment; pure decision function. |
| Automation | `src/automation/engine.ts` | Rules → actions; approval; write gates; exactly-once execution. |
| Jobs | `src/jobs/runner.ts`, `jobs` table | Scheduling, retries with backoff, crash recovery. |
| Web | `src/app` | Pages, server actions, webhook and worker endpoints. |

## Reconciliation flow

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant Src as Source connector
  participant DB as Database
  participant CRM as Dataverse
  S->>Src: sync(from checkpoint)
  Src-->>S: events + new checkpoint (or ConnectorError)
  S->>DB: store new events, group into enquiries
  S->>DB: save checkpoint (only after events are stored)
  S->>CRM: leads/tasks since lookback, contacts/accounts for known emails
  CRM-->>S: snapshot (or ConnectorError → "source unavailable")
  S->>DB: match, decide, write status + explanation + evidence
  S->>DB: evaluate rules → proposed actions (pending / dry-run)
```

Checkpoints are written after the events they cover, so a crash repeats work instead of skipping
records; the unique key makes the repeat harmless.

## Running without staff devices

All processing is server-side. Three interchangeable ways to drive the scheduler:

1. **In-process** (`LEADFLOW_INPROCESS_WORKER=true`): the web process ticks every 30 s. Requires one
   always-on instance.
2. **Stand-alone worker** (`npm run worker`): a second container using the same database.
3. **External timer**: anything that can POST to `/api/internal/tick` with the worker secret each minute.

Jobs are claimed with `FOR UPDATE SKIP LOCKED`, and scheduling uses time-bucketed de-duplication
keys, so running more than one driver is safe.

## Hosting options considered

| Option | Fit | Notes |
| --- | --- | --- |
| **Azure App Service (Linux) or Container Apps + Azure Database for PostgreSQL** — recommended | Good | One always-on instance runs web and scheduler; managed identity, Key Vault references, Easy private networking. Simple to operate and to roll back (deployment slots / revisions). |
| App Service + Azure Functions timer | Good | Use when the web tier must scale to zero or to several instances; the Function calls `/api/internal/tick`. |
| Azure Functions only | Poor | The review workspace is an interactive web application; splitting it into functions adds complexity without benefit. |
| Power Platform (Power Automate + model-driven app) | Partial | Strong for simple "form → lead" flows inside Dynamics, and worth using for the *creation* of leads at source. Weak for cross-system correlation, evidence-based reconciliation, replay protection and automated testing. Licensing per flow/connector also applies. LeadFlow can coexist: it verifies what those flows did. |
| Staff desktop / scheduled task on a laptop | Rejected | Must run when laptops are off. |

## Technology

Next.js 16 (App Router, server components and actions), TypeScript, Tailwind CSS, Drizzle ORM on
PostgreSQL (embedded PGlite for development and tests), MSAL Node for Entra ID, Microsoft Graph and
Dataverse Web API over `fetch`, Vitest. UI primitives are small local components in the style of
shadcn/ui rather than the generated library, to keep the dependency surface small.

## Design decisions worth knowing

- **Snapshot, not live lookups.** Matching runs against a local snapshot so one reconciliation cycle is
  consistent, cheap on Dataverse service-protection limits, and testable. Contacts and accounts are
  fetched only for email addresses that appear in enquiries (data minimisation).
- **Greedy one-to-one assignment.** Each lead may account for one enquiry. A repeat customer's second
  enquiry is therefore reported as missing instead of being hidden behind their first lead.
- **Statuses are derived, never typed in.** People resolve, reopen or reclassify; the status itself is
  recomputed every cycle from evidence.
- **One table for proposals and execution log.** `actions` carries the idempotency key, approval, attempts
  and result, so there is a single history per action.

## Suite modules (PR AI — Dynamics Automation Suite)

The suite was added to this application rather than built beside it, so there is one database, one
job queue, one sign-in, one audit log and one Review Queue. Reasons: the lead module already had
the hard-won safety machinery (write gates, idempotent actions, emergency stop), and a second
service would have needed its own copy.

```
            triggers (manual · schedule · signed webhook · new enquiry)
                                   │
   Workflow definition ──► startRun ──► workflow_runs ──► job queue ──► advanceRun
   (draft / version N)      │ snapshot, mode, idempotency key              │ one step at a time
                            │                                               ▼
                            │                    step handlers (src/modules/workflows/nodes.ts)
                            │                    ├─ lead pipeline        (src/modules/leads)
                            │                    ├─ agent runtime        (src/modules/agents) ─► model provider (optional)
                            │                    ├─ integrations         (src/modules/integrations) ─► REST · MCP · webhook
                            │                    └─ CRM / approval / notify ─► actions (Review Queue)
                            ▼                                               │
                  workflow_run_steps (history)          reviewer approves ─► executeAction ─► Dynamics (gated)
                                                                            │
                                                        settleWaitingRuns resumes the run
```

| Module | Owns | Depends on |
| --- | --- | --- |
| `leads` | Extraction, classification, validation, duplicate scoring, qualification, assignment | Lead engine and settings |
| `workflows` | Definitions, validation, engine, versions, triggers, templates, generator | Job queue, Review Queue, other modules through step handlers |
| `agents` | Roles, tool registry, runtime, providers, guard | `integrations` for model credentials, `leads` for built-in rules |
| `integrations` | Kinds, encrypted store, checks, MCP client, usage metering | Crypto, SSRF guard |
| `testing` | Synthetic leads, cases, runner | `workflows`, `agents`, `leads` in simulation |

New tables: `workflows`, `workflow_versions`, `workflow_runs`, `workflow_run_steps`, `agents`,
`integrations`, `usage_events`, `test_cases` (migration `drizzle/0001_*`). `enquiries` gained
`score` and `score_reasons`.

Changes to existing behaviour, each necessary for the suite:

| Change | Why |
| --- | --- |
| Product renamed in the interface to PR AI — Dynamics Automation Suite; LeadFlow becomes the lead module | Requested. Internal identifiers were kept to avoid breaking deployments |
| New action type `workflow_approval`; `executeAction` records it and returns | Approval checkpoints reuse the Review Queue instead of a second approval system. It performs no write |
| `decide`, the `execute_action` job and every tick call `settleWaitingRuns` | Resumes runs waiting on a reviewer |
| Source sync and tick dispatch workflow triggers | Lead, email and schedule triggers |
| Retention also deletes workflow runs (the enquiry period, capped at 180 days) and usage events (400 days) | Data minimisation |
| A lead with no usable email or phone is capped at a score of 30 | Found by the regression pack: an uncontactable enquiry was scoring as qualified |
| New lead source kind `rest_api` | Custom REST APIs as lead sources |
| Styles moved to PR AI design tokens with light and dark themes | Requested; shared with the WealthOS design system |
| Dependencies added: `@xyflow/react` (canvas), `@anthropic-ai/sdk` (Claude), `@modelcontextprotocol/sdk` (MCP client) | |
