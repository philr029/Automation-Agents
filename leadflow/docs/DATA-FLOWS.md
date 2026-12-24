# Data flows

How data moves through the application, where personal data is stored, and for how long. Diagrams
are Mermaid flowcharts. They describe the code as written; **no flow has been exercised against a
live system** ([INTEGRATIONS](INTEGRATIONS.md)).

## 1. Ingestion to gated Dynamics write

```mermaid
flowchart TD
  subgraph Sources
    M365["Microsoft 365 mailbox - Graph delta, read only"]
    FD["Freshdesk - API poll"]
    WP["WordPress plugin - poll and signed push"]
    LP["Leadpages - webhook"]
    WH["Custom webhook - signed"]
    REST["Custom REST API - GET poll"]
    CSV["CSV import - authenticated upload"]
  end

  M365 --> N
  FD --> N
  WP --> N
  LP --> N
  WH --> N
  REST --> N
  CSV --> N

  N["Normalise: one common event shape, recognised fields only"] --> ES[("source_events - one row per source record")]
  ES --> CO["Correlate: group events into enquiries"]
  CO --> ENQ[("enquiries")]
  D365[("Dynamics 365 - Dataverse")] -- "read: leads, tasks, contacts, accounts, owners" --> SNAP[("crm_records snapshot")]
  ENQ --> REC["Reconcile and decide: status, explanation, evidence"]
  SNAP --> REC
  REC --> RULES["Automation rules and workflow CRM steps"]
  RULES -- "dry run" --> LOG["Logged only"]
  RULES -- "proposal" --> Q[("actions - Review Queue, pending")]
  Q -- "reviewer rejects" --> REJ["Rejected - never executed"]
  Q -- "reviewer approves" --> G{"Every gate open?"}
  G -- "no" --> WAIT["Approved, but not executed"]
  G -- "yes" --> X["executeAction: atomic claim, pre-write re-check"]
  X -- "create lead or create task only" --> D365
  X --> AUD[("audit_log - hash chained")]
```

Gates checked at "Every gate open?": emergency stop off; an enabled Dynamics connection; the in-app
write switch on; `DYNAMICS_WRITE_ENABLED=true`. See
[DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md#gates-that-must-all-be-open-before-a-write).

Points to note:

- A failed source raises an error; it never yields an empty result. Its checkpoint is saved only
  after its events are stored.
- Mailbox messages that match no email template are dropped at normalisation and not stored.
- Unrecognised webhook, REST and CSV fields are dropped at normalisation.
- Contacts and accounts are read from Dynamics only for email addresses already in enquiries.
- Nothing flows back to a source system. Nothing in Dynamics is updated, merged or deleted.

## 2. Inbound webhook

```mermaid
flowchart TD
  S["Sender: WordPress plugin, custom system, Leadpages, Freshdesk rule"] --> R["POST /api/webhooks/key"]
  R --> RL{"Rate limit ok?"}
  RL -- "no" --> E429["429"]
  RL -- "yes" --> SZ{"Body within 256 KB?"}
  SZ -- "no" --> E413["413"]
  SZ -- "yes" --> SRC{"Known, enabled source?"}
  SRC -- "no" --> E404["404"]
  SRC -- "yes" --> SIG{"Authentic?"}
  SIG -- "no" --> E401["401 generic; reason to audit log as webhook.rejected"]
  SIG -- "yes" --> RP{"Delivery id seen before?"}
  RP -- "yes" --> DUP["200 - acknowledged, nothing done"]
  RP -- "no" --> P{"Body parses?"}
  P -- "no" --> E400["400"]
  P -- "yes" --> ING["Idempotent ingest into source_events"]
  ING --> OK["202"]
  ING --> J["Queue reconciliation job"]
```

| Source | "Authentic?" means |
| --- | --- |
| Custom webhook, WordPress plugin | `X-LeadFlow-Signature: t=<unix>,v1=<HMAC-SHA256(secret, "t.body")>`, constant-time comparison, timestamp within 5 minutes, plus a required `X-LeadFlow-Delivery` id |
| Leadpages | HMAC-SHA256 of the body when a header name and secret are configured (⚠ header name unconfirmed); otherwise the long random `?token=` value |
| Freshdesk | Shared secret in the `X-LeadFlow-Token` header (Freshdesk does not sign) |

A source with no verification configured answers 503 and ingests nothing. The delivery-id replay
check applies only where a delivery id is supplied; Leadpages and Freshdesk rely on idempotent
ingest. Workflow webhooks (`/api/workflows/hooks/{key}`) use the same signature scheme and start a
workflow run instead of ingesting an enquiry.

## 3. Daily report

```mermaid
flowchart TD
  T["Scheduler tick, after reports.sendHourUtc"] --> JOB["daily_report job for the previous UTC day"]
  JOB --> BUILD["Build figures and outstanding exceptions from enquiries, sources, actions"]
  BUILD --> STORE[("reports - stored")]
  STORE --> C{"Sender mailbox set and mailbox source live?"}
  C -- "no" --> MOCK["Stored only; no email leaves the application"]
  C -- "yes" --> SEND["Graph sendMail from reports.senderMailbox"]
  SEND --> RCPT["reports.recipients - internal"]
  STORE --> UI["Daily Reports page"]
  UI --> CSVX["CSV download - signed-in users"]
  JOB --> AUD[("audit_log")]
```

The report lists each outstanding exception with the contact name and company (or the email
address), its reason and the recommended action. If any source failed, the subject and body say
**Incomplete**. Customer text is escaped in the email.

## 4. Optional AI (off by default)

```mermaid
flowchart LR
  ENQ[("enquiry text")] --> SW{"AI switched on, provider enabled, emergency stop off, not a simulation?"}
  SW -- "no" --> RULES["Built-in deterministic rules; no text leaves the suite"]
  SW -- "yes" --> PROV["Approved model provider"]
  PROV --> VAL["Schema check, grounding, sanitising"]
  VAL --> SUG["Suggestion shown to a reviewer"]
  RULES --> SUG
```

AI output cannot create, change or approve anything. No real model call has been made in testing.

## What personal data is stored, and for how long

Retention is applied by a daily job (`retention` handler in `src/jobs/runner.ts`) using
`retention.*` settings (`src/domain/settings.ts`). Each run is audited as `retention.applied`.

| Store | Personal data held | Kept for | Setting / source |
| --- | --- | --- | --- |
| `enquiries` | Contact name, email, phone, company, enquiry text, consent values, campaign values, matched Dynamics ids, reviewer decisions | 730 days from submission by default (minimum 30), then deleted with their events, references and actions | `retention.enquiryDays` |
| `source_events` (payload) | The normalised record as received from each source | 180 days by default (minimum 7), then reduced to identifiers only; normalised email and phone cleared | `retention.eventPayloadDays` |
| `event_refs` | Cross-system identifiers (ticket number, submission id, form hash) | Deleted with the enquiry | — |
| `actions` | Proposal payloads: name, email, phone, company, description excerpt | Deleted with the enquiry | — |
| `crm_records` | Minimal copy of leads, tasks, contacts, accounts, owners | 30 days since last seen by default (minimum 1) | `retention.crmSnapshotDays` |
| `webhook_deliveries` | Delivery ids only | 7 days | Fixed in code |
| `sync_runs` | Synchronisation history; no enquiry content | 90 days | Fixed in code |
| `jobs` (finished or dead) | Job parameters and results | 30 days | Fixed in code |
| `workflow_runs`, `workflow_run_steps` | Step inputs and outputs, which can include contact details and enquiry text | The enquiry period, capped at 180 days | Fixed in code |
| `usage_events` | Token and API usage; no message content | 400 days | Fixed in code |
| `reports` | Stored daily reports, including contact names in the exceptions list | **Not removed by the retention job** | Gap |
| `audit_log` | Actor (email or id), action, and details such as enquiry ids | **Not removed by the retention job** (append-only by design) | Gap |
| `sources`, `integrations` | Encrypted credentials; no customer data | Until changed or removed | — |
| Session cookie (browser) | User id, name, email, roles, signed | 8 hours | `src/lib/session.ts` |

Not stored at all: mailbox messages that match no template; unrecognised webhook, REST and CSV
fields; Freshdesk custom fields outside the allow-list; IP addresses, user agents and uploads from
WordPress; Microsoft tokens in the browser.

Outside the application: the daily report email sits in recipients' mailboxes, and CSV exports sit
wherever the user saves them. Database backups hold the same data for the backup retention period.
None of these is governed by the retention job.

### Before production

- Agree the retention periods with the DPO and complete the DPIA
  ([SECURITY](SECURITY.md#data-protection-uk-gdpr)).
- Decide how stored reports and the audit log are to be retained; the code does not prune them.
- Erasure requests are handled by a controlled database operation, not a button
  ([RUNBOOK](RUNBOOK.md#data-subject-requests)).
