# Implementation roadmap — PR AI — Dynamics Automation Suite

The suite extends the LeadFlow lead reconciliation application in place. LeadFlow is now the
**lead automation module** of the suite; nothing it did was removed. This roadmap says what is
built, what must happen before each stage goes live, and what comes next. Dates follow the
January 2027 readiness target in [PRODUCTION-READINESS](PRODUCTION-READINESS.md).

Status words used here: **Built** = implemented and covered by automated tests on synthetic data.
**Unverified live** = written from documentation and never run against the real system.

## Stage 0 — Lead reconciliation core (done, unchanged)

Unified enquiry model, correlation, reconciliation against Dynamics, task monitoring, Review Queue,
gated and idempotent Dynamics writes, daily report, source monitoring, audit log. See the README.

## Stage 1 — Suite foundations (this change; Built)

| Capability | State | Notes |
| --- | --- | --- |
| Lead automation steps: extract, classify, validate, deduplicate, qualify and score, assign | Built | Deterministic rules; an agent can assist extraction when a model is connected |
| Workflow engine: persisted runs, background execution, per-step retry with exponential back-off, dead-letter queue, idempotent run keys, cancellation, dry-run and simulation | Built | Runs on the existing database job queue, independent of any user's device |
| Workflow builder: drag-and-drop canvas, conditions and branches, templates, description-to-draft generation | Built | Generation works without AI; an AI model is optional and its draft is validated |
| Triggers: manual, schedule, signed webhook, lead received, email lead received | Built | |
| Environments and versions: draft → testing → production, immutable versions, rollback | Built | Only production can run live |
| Human approval checkpoints; CRM lead and task creation through the Review Queue | Built | No new Dynamics write path was added |
| Agent orchestration: eight specialist agents, per-agent tool allow-lists, propose-only tools | Built | Without a model each agent uses built-in rules |
| Integration Centre: Graph, Dataverse, OAuth 2.0, REST, MCP, outbound webhook, Claude, OpenAI, Azure OpenAI, Gemini, mock model | Built; **every external call unverified live** | See [INTEGRATIONS](INTEGRATIONS.md#integration-centre) |
| Generic REST API lead source (read-only polling) | Built; unverified live | |
| Automation health dashboard, token and API usage metering, failure notification | Built | |
| Testing Centre: synthetic leads, regression pack, mock responses, failure simulation, agent evaluation, duplicate tests, connectivity checks | Built | 17 built-in cases |
| PR AI design tokens, light and dark themes, responsive shell | Built | Logo files are placeholders until the official PR AI assets are supplied |

## Stage 1b — Operations increment (December 2026; Built on mock data)

SLA and escalation, Notification Centre, lead journey, allocation recommendations, approval
safeguards, six roles, UK-time scheduling, Command Centre measures. The live status of every
specification area, and the prioritised backlog, are in [BACKLOG](BACKLOG.md); that file is the
tracker of record from now on.

## Stage 2 — Prove it against a sandbox (next; needs access)

Nothing in this stage is software to write first; it is access and verification.

1. Dynamics **sandbox** environment and application user → run the Dataverse check, metadata
   inspection, then the lead-intake workflow in *testing* (dry run) against sandbox data.
2. Test mailbox, Freshdesk key, WordPress staging, Leadpages test webhook → the existing
   connector verification list in [TESTING](TESTING.md#testing-against-real-systems).
3. Decide the organisation-approved AI service. Add it in the Integration Centre, run its
   connectivity check, then run the agent evaluation cases with the model attached.
4. Close each ⚠ in [INTEGRATIONS](INTEGRATIONS.md), including the provider request formats marked unverified.
5. Place the official PR AI logo files in `public/brand/`.

Exit: every connection the organisation intends to use shows *healthy* from a real check, and the
regression pack passes with production-like configuration.

## Stage 3 — Controlled production use

1. Promote the lead-intake workflow to production with Dynamics writes still off: runs propose,
   reviewers see proposals, nothing is written. Compare with the parallel-run findings.
2. Enable approved task creation in the sandbox, then production, by change control (the existing
   three gates still apply).
3. Add alerting on the health dashboard's signals in the hosting platform (dead-letter count,
   failing connections, scheduler inactivity).
4. Independent security review and DAST scan of the deployed test environment.

## PR AI — Connect (started December 2026)

Runs alongside the stages here. Phase 1 (integration engine, schema discovery and mapping, WordPress
Core plugin) is built; phases 2–5 (course and pricing sync, lead capture plugin, booking, content
sync, course assistant, customer portal, wider marketplace) are planned. Plan, prerequisites and
verification status: `docs/CONNECT.md`.

## Stage 4 — Further modules (not started)

The module boundary (`src/modules/<name>` + workflow steps registered in the node catalogue) lets
new business automations be added without touching the lead module. Candidates, in no fixed order:
customer-communication drafting with approval, support-ticket triage, data-quality sweeps of
Dynamics, per-department reporting. Each needs its own requirements and data-protection review.

Deliberately not planned: subscription pricing or billing, public registration, autonomous CRM
writes, merging or deleting Dynamics records.

## What needs credentials, licences or infrastructure

| Item | Needed for | Who provides it |
| --- | --- | --- |
| Entra app registration, admin-consented application permissions, app roles | Sign-in, Graph, Dataverse, Azure OpenAI via Entra | Entra administrator |
| Dynamics 365 sandbox + application user with a least-privilege role | All Dataverse reads and (later) approved writes | Dynamics owner |
| Exchange Online application access policy / RBAC scope for the shared mailbox | Mail ingestion and report sending | Exchange administrator |
| Freshdesk API key (plan must allow API access) | Freshdesk source | Freshdesk administrator |
| WordPress administrator to install the companion plugin; Flamingo and Contact Form 7 installed | WordPress source | Web team |
| Leadpages plan that includes webhooks | Leadpages source | Marketing systems owner |
| An approved AI service: Anthropic API key, or Azure OpenAI resource and deployment, or OpenAI / Gemini key | Any model-assisted agent or AI workflow generation. Optional: everything works without it | Security / procurement |
| URL and credential for each custom REST API or MCP server | REST and MCP integrations | The API's owner |
| PostgreSQL, an always-on host (or a scheduler calling the tick endpoint), Key Vault | Production hosting | Platform team |
| StackHawk API key | DAST scanning; could not be run during this build | Security |
