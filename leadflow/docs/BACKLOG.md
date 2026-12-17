# Development backlog and readiness tracker

The single place that says what is built, what is partly built, what runs only on mock data, and what
is waiting for credentials or a decision. Update it in the same change as the feature it describes.

Last reviewed: 17 December 2026.

**Nothing in this application has been run against a live Leadpages, Freshdesk, WordPress, Microsoft
Graph, Dataverse or AI provider account.** Everything marked "Built" below is exercised by automated
tests and browser checks on synthetic data only. See "Not yet verified" at the end.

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
| One Entra app registration does both user sign-in and background access | Open — see backlog item 3 |
| `audit_log` is not pruned by retention | Open — decision needed (item 9) |
| Sessions last 8 hours and cannot be revoked individually | Open (item 10) |
| `/api/internal/tick` has no rate limit (it does require a 24+ character secret) | Open (item 11) |
| Mock sources are blocked at creation in production, not at run time | Open (item 12) |
| Older tables label times "UTC"; newer pages show UK time | Open (item 13) |

## Readiness by specification section

| § | Area | Status | Notes |
| --- | --- | --- | --- |
| 3 | Connector registry (sources) | Built | `/sources`; kinds in `src/connectors/registry.ts` |
| 3 | Leadpages, Freshdesk, WordPress/Flamingo/CF7, shared mailbox, Dataverse, webhook, REST, CSV | Mock only | Live connectors follow vendor documentation recorded in INTEGRATIONS.md; none run live |
| 3 | Excel import | Not built | CSV import works. Export the sheet as CSV meanwhile |
| 3 | Microsoft Teams | Awaiting | See "Teams" below |
| 3 | Referral partners | Partial | Arrive through the signed webhook or CSV; no partner-specific connector |
| 4 | Command Centre | Built | Observed/estimate labels, date range, source and department filters, drill-down, per-day chart, incomplete-data warning |
| 4 | Remaining command-centre metrics (conversion, revenue, per-owner performance) | Not built | Need Dynamics opportunity data and agreed definitions |
| 5 | Universal ingestion | Built | Idempotent events, grouping, checkpoints, failed source ≠ zero |
| 6 | Email processing | Partial | Read-only mailbox connector, parser rules, original source kept separate from channel. No attachment handling, no thread view |
| 7–9 | Leadpages / Freshdesk / WordPress | Mock only | Freshdesk tickets are classified; not every ticket is treated as a sales enquiry. WordPress plugin source is in `wordpress-plugin/`, never installed |
| 10 | Dynamics / Dataverse | Mock only | Read-only by default; metadata inspection page; writes behind four gates |
| 11 | Unified enquiry model | Built | |
| 12 | Reconciliation engine | Built | |
| 13 | Duplicate detection | Built | Never merges or deletes CRM records |
| 14 | Validation engine | Partial | Fixed set of checks with explanation and evidence. Administrators cannot add or edit validation rules without code |
| 15 | Missed Lead Recovery | Built | Recovered count tracked from this release onward (`everMissingAt`) |
| 16 | Dynamics task automation | Partial | Missing/overdue task findings, approval-gated task creation. No task templates, no task-quality scoring |
| 17 | Lead allocation | Built (recommendation only) | Rules, round robin / fewest open leads, fallback owner, reasons shown. Does not check owner absence or capacity limits |
| 18 | Lead journey | Built | Observed, inferred, expected and missing steps are labelled |
| 19 | SLA and escalation | Built | UK working hours, bank holidays entered by an administrator, policy per department/source/priority, grace, at-risk warning. No multi-level escalation chain |
| 20 | Automation rules | Built (simple) | Condition → proposed action, dry run by default, SLA triggers. No conflict detection, no replay against history |
| 21 | AI lead intelligence | Mock only | Classification and scoring validated and labelled as suggestions; no live model call made |
| 22 | AI Lead Assistant | Not built | Phase 3 |
| 23 | Lead enrichment | Not built | Phase 3. Must include SSRF protection before any website check is added |
| 24 | Approval Centre | Built | Current vs proposed values, bulk decisions with per-item checks, expiry, reopen, stale-record refusal, notes |
| 25 | Integration reliability | Partial | Retries with backoff, dead-letter queue, health page, failure alerts. No circuit breaker, no incident timeline |
| 26 | Scheduled automation | Built | UK time, DST-safe, no overlapping jobs, history. No administrator-editable schedule beyond source intervals and report hour |
| 27 | Daily reports | Built | Email delivery never exercised |
| 28 | Executive reporting | Partial | Time-saved estimate with formula and net figure on the Command Centre. No separate executive report or trend export |
| 29 | Notification Centre | Partial | In-app built; Outlook email written, never sent; Teams awaiting |
| 30 | Testing Lab | Built | Synthetic leads are never stored as enquiries |
| 31 | Security architecture | Partial | See SECURITY.md and THREAT-MODEL.md. Open items 3, 9–12 |
| 32 | Roles | Partial | Six roles enforced on the server. **Department-level restriction is not built**: every signed-in user sees all departments |
| 33 | Audit | Built | Hash-chained; visible to auditors and administrators |
| 35–36 | Design and navigation | Built | Five menu groups. No global search, no saved views |
| 37 | Testing | Built | 106 automated tests. No automated browser suite in CI |
| 38 | Cloud readiness | Partial | Dockerfile and deployment guide written; image never built or deployed |
| 40 | Documentation | Built | Index in README |

## Prioritised backlog

### Phase 1 — needed for January launch (read-only monitoring)

| # | Item | Blocked by |
| --- | --- | --- |
| 1 | Connect each source to a non-production account and run the live checks in TESTING.md | Credentials for Leadpages, Freshdesk, WordPress admin, a test shared mailbox |
| 2 | Connect to the development Dynamics environment, inspect metadata, confirm field mapping | Application user in the dev environment (DYNAMICS-TRIAL-SETUP.md) |
| 3 | Split the Entra app registration: one for interactive sign-in, one for unattended Graph/Dataverse access | Entra administrator; code change to read two client ids |
| 4 | Restrict Graph mailbox access to the named mailboxes and prove it with a denied read | Exchange administrator |
| 5 | Agree SLA targets, working hours and bank holidays; enter them | Business owner. Shipped targets (2 h lead, 4 h task) are placeholders |
| 6 | Department-level access restriction | Decision on how departments map to Entra groups |
| 7 | Build and deploy the container to approved hosting; run the scheduler from the platform timer | Hosting decision |
| 8 | Confirm the daily report email with a real mailbox | Mail.Send consent for the sender mailbox |
| 9 | Decide the audit-log retention period and implement pruning or archiving | Security / data-protection owner |
| 10 | Session revocation (server-side session list) | — |
| 11 | Rate-limit `/api/internal/tick` | — |
| 12 | Refuse to run a mock source when `LEADFLOW_ENV=production` (today refused only at creation) | — |
| 13 | Show UK time on the remaining tables that still say "UTC" | — |
| 14 | Replace placeholder logo with the approved asset | Brand owner |
| 15 | Run a DAST scan (HawkScan is configured in this workspace but has no API key) | StackHawk API key |

### Phase 2 — controlled automation

| # | Item | Blocked by |
| --- | --- | --- |
| 16 | Approved lead and task creation in the dev Dynamics environment; verify duplicate-detection behaviour | Item 2, write authorisation |
| 17 | Validate allocation rules against real owner lists; add absence and capacity limits | Business rules |
| 18 | Teams alerts through a Workflows webhook | See "Teams" |
| 19 | Multi-level escalation (second alert to a manager after N working minutes) | Agreed escalation path |
| 20 | Administrator-editable validation rules | — |
| 21 | Task templates per department | Business input |
| 22 | Rule conflict detection and replay of a rule against past enquiries | — |
| 23 | Excel (.xlsx) import | — |
| 24 | Circuit breaker per source and an incident timeline | — |

### Phase 3 — intelligence

| # | Item | Blocked by |
| --- | --- | --- |
| 25 | AI Lead Assistant (read-only tools, user's permissions, links to records) | Approved AI provider |
| 26 | Enrichment (domain checks with SSRF protection; never proof a mailbox exists) | Approval of data sources |
| 27 | Executive report with trends | Agreed measures |
| 28 | Global search and saved views | — |

## Teams

Checked against Microsoft Learn on 16 December 2026:

- Sending a channel message through Microsoft Graph with application permissions is supported only
  for data migration (`Teamwork.Migrate.All`), so an unattended service cannot post alerts that way.
- Office 365 connectors and their incoming webhooks are retired.
- The supported route is a Teams **Workflows** (Power Automate) flow with the trigger "When a Teams
  webhook request is received", which accepts an HTTPS POST.

Teams delivery is therefore **not built**. It needs someone to create the flow in the tenant, and the
exact payload it accepts has to be confirmed against that flow before code is written.

## Not yet verified

- No connector has called a live service. No Dynamics record has been read or written.
- OpenAI, Azure OpenAI and Gemini request formats were written from memory, not from current
  documentation. The Claude integration uses the official SDK but has not been run with a key.
- The gov.uk bank-holiday JSON layout accepted by the SLA page was written from memory; gov.uk was
  not reachable from the build environment. Pasting plain dates always works.
- Entra sign-in, report email, notification email and the Docker image have not been exercised.
- The WordPress plugin has never been installed on a site.
- The Mermaid diagrams in DATA-FLOWS.md have not been rendered.
- No DAST scan has been run.
- UK GDPR and Cyber Essentials: the design takes them into account. No assessment has been made and
  no compliance is claimed.
