# Threat model

Assets, trust boundaries, actors and threats for the PR AI — Dynamics Automation Suite (LeadFlow),
with the control that exists in the code and what risk remains.

**What this is and is not.** A design-level analysis drawn from [SECURITY](SECURITY.md),
[RISK-REGISTER](RISK-REGISTER.md) and the source. It is not a certification or a statement of
compliance. The build has **not** been independently reviewed or penetration tested, **no dynamic
(DAST) scan was run**, and no integration has been exercised against a live system. Controls are
cited by file so they can be checked; anything not built is listed as a gap, not as a control.

## Assets

| Asset | Where it lives | Why it matters |
| --- | --- | --- |
| Enquiry personal data (names, emails, phone numbers, enquiry text, consent values) | PostgreSQL: `enquiries`, `source_events`, `event_refs`, `actions`, `reports`, workflow run history | Confidentiality; UK GDPR |
| Snapshot of Dynamics leads, tasks, contacts, accounts, owners | PostgreSQL: `crm_records` | Customer and staff data |
| Integrity of Dynamics 365 | External | Wrong or duplicate records damage the system of record |
| Connector and integration credentials | Encrypted in `sources` and `integrations` | Access to mailboxes, tickets, websites, APIs |
| Platform secrets: `SESSION_SECRET`, `LEADFLOW_ENCRYPTION_KEY`, `WORKER_SECRET`, Entra certificate key, database URL | Environment (Key Vault references) | Session forgery, secret decryption, job control, identity |
| Audit log | PostgreSQL: `audit_log` | Accountability and incident evidence |
| Accuracy of reported figures | Derived | A false "nothing missing" hides lost enquiries |

## Trust boundaries

| # | Boundary | Crossing it |
| --- | --- | --- |
| B1 | Browser ↔ application | Entra sign-in; signed session cookie; server-side permission on every page, action and route |
| B2 | Internet ↔ webhook endpoints (`/api/webhooks/*`, `/api/workflows/hooks/*`) | Unauthenticated network; authenticity by signature, token or shared header |
| B3 | Timer ↔ `/api/internal/tick` | Bearer `WORKER_SECRET` |
| B4 | Application ↔ source systems (Graph, Freshdesk, WordPress, REST APIs) | Outbound https with stored credentials; **content returned is untrusted** |
| B5 | Application ↔ Dataverse | App-only token; reads by default; writes gated |
| B6 | Application ↔ AI provider (optional, off by default) | Enquiry text leaves the suite only when AI is on |
| B7 | Application ↔ database and Key Vault | Platform-managed |

## Actors

| Actor | Capability assumed |
| --- | --- |
| Anonymous internet user | Can submit any form, send any email to the enquiries mailbox, and call any public URL |
| Sender of a forged webhook | Knows or guesses a webhook URL; may have captured an earlier delivery |
| Signed-in viewer or reviewer | Legitimate access; may try actions above their role |
| Administrator | Can configure sources, rules, switches and settings; a mistake or a compromised account is in scope |
| Compromised or changed vendor system | Returns unexpected or hostile responses |
| Database administrator or host operator | Can read and alter stored data outside the application |

## Threats, controls and residual risk

STRIDE: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of
service, **E**levation of privilege.

| # | Threat | STRIDE | Control in the code | Residual risk / gap |
| --- | --- | --- | --- | --- |
| 1 | **Prompt injection** in an email, form or ticket steers classification, extraction or an agent | T, E | Classification and email parsing are deterministic (`src/engine/classify.ts`, `src/engine/emailParse.ts`). AI is off by default; output must pass `validateAiOutput` (`src/ai/assist.ts`): strict schema, closed category list, contact values not present verbatim in the source discarded, markup and links stripped. Agents: untrusted text fenced, grounding, score change capped at 15 points, tool allow-list intersection, propose-only tools (`src/modules/agents/guard.ts`, `runtime.ts`, `tools.ts`) | These reduce the risk; they do not make model output trustworthy. Tested with a scripted model only — **no real model call was made**. A reviewer may still be persuaded by a plausible suggestion |
| 2 | **Stored script or markup** in customer text reaches a reviewer's browser or a report email | T, E | Customer text is rendered as text (no `dangerouslySetInnerHTML`); report emails escape it; source links shown only if `https:`; CSP and other headers in `next.config.ts` | CSP still allows `'unsafe-inline'` scripts; a nonce-based policy is a listed hardening item |
| 3 | **Spreadsheet formula injection** through exported CSV | T | Cells starting `= + - @` are prefixed (`src/connectors/loose.ts`, `toCsv`) | Low |
| 4 | **SSRF**: an administrator-entered host points at an internal address | I, E | `assertSafeUrl` (`src/lib/http.ts`): https only; no loopback, link-local or private ranges; redirects refused (`redirect: "error"`). Freshdesk and Dataverse hosts matched to the vendor domain; REST path must stay on the configured origin (`src/connectors/restApi.ts`, `src/modules/integrations/store.ts`) | The guard checks the **hostname only and does not resolve DNS**; a public name resolving to a private address is not caught. Network egress rules are needed as the second layer and are not part of this repository |
| 5 | **Webhook forgery** | S, T | `src/lib/webhook.ts` pipeline. Custom webhook and WordPress plugin: timestamped HMAC-SHA256, constant-time comparison (`src/lib/crypto.ts`). Missing secret → refused. Unknown or disabled source → 404. Generic error responses; reason written to the audit log | **Leadpages**: signature header name unconfirmed ⚠; until confirmed it relies on a long random URL token, which can leak through logs or referrers. **Freshdesk**: shared secret in a header, not a signature. Rotate both periodically |
| 6 | **Webhook replay** | T | ±5 minute timestamp tolerance; `X-LeadFlow-Delivery` id stored in `webhook_deliveries` and refused on reuse; ingest is idempotent per source record | Delivery ids are kept 7 days (`src/jobs/runner.ts`); after that only the timestamp check and idempotent ingest apply. Leadpages and Freshdesk have no replay check beyond idempotent ingest |
| 7 | **Webhook or sign-in flooding** | D | Fixed-window rate limit (`src/lib/ratelimit.ts`): 120/min webhooks, 60/min workflow hooks, 20/min sign-in start; 256 KB body limit | The limiter is **in-memory and per instance**, and trusts `X-Forwarded-For`. A WAF or gateway limit in front is required and is not provided here |
| 8 | **Credential leakage** from the database, logs, audit or browser | I | AES-256-GCM before storage (`src/lib/crypto.ts`); write-only secret fields (`src/app/actions.ts`, `saveSource`); the audit log records which secret changed, never its value; `httpJson` does not log headers or bodies; no Microsoft token is stored in the browser | One key (`LEADFLOW_ENCRYPTION_KEY`) protects every stored secret; there is no key versioning, so rotation means re-entering secrets. A client secret is still accepted as a fallback to a certificate. Platform log content has not been reviewed on a real deployment |
| 9 | **Session forgery or theft** | S, E | HS256-signed cookie, issuer and audience checked, `HttpOnly`, `SameSite=Lax`, `Secure` over https, 8 hours (`src/lib/session.ts`); PKCE and state check on sign-in; tenant id must match (`src/lib/entra.ts`, `src/app/api/auth/callback/route.ts`) | No server-side session revocation: a removed user keeps access until the cookie expires (up to 8 hours) or `SESSION_SECRET` is rotated. Entra sign-in **not exercised against a real tenant** |
| 10 | **Privilege escalation**: a viewer or reviewer performs an administrator action | E | `requireUser(permission)` on every page, `gate(permission)` in every server action, session or secret check in every route (`src/lib/session.ts`, `src/app/actions.ts`, `src/app/suite-actions.ts`). `src/proxy.ts` is only an optimistic redirect, not the control. Roles come only from Entra app roles | Depends on correct role assignment in Entra and on *Assignment required* being set |
| 11 | **Development sign-in reachable in production** | S, E | `AUTH_MODE=dev` throws when `LEADFLOW_ENV=production` (`src/lib/env.ts`); `devSignIn` refuses unless in dev mode | A deployment mislabelled `test` or `development` and exposed to a network would offer the role picker. Environment labelling is an operational control |
| 12 | **Over-privileged application identity** (tenant-wide mail, admin role in Dataverse) | E, I | The code requests only what it uses (see [GRAPH-PERMISSIONS](GRAPH-PERMISSIONS.md), [DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md)) | **Not enforceable in code.** The actual grants must be verified by the security team before go-live |
| 13 | **Unattended or unwanted CRM writes** | T, E | Single write path, `executeAction` (`src/automation/engine.ts`); `writeGate`: emergency stop, enabled connection, in-app switch, `DYNAMICS_WRITE_ENABLED`; only `approved` actions run; atomic claim; pre-write re-check; unique idempotency key; duplicate detection not suppressed; workflow and agent CRM steps only propose | The rule that create-lead and create-task rules always need approval is enforced in the **server action** (`setRuleFlag`), not inside `proposeActions`: a rule row altered directly in the database with approval off and dry-run off would be auto-approved. The four `writeGate` checks would still apply. Approved writes were tested against the mock connector only |
| 14 | **Reviewer approves a harmful proposal** (social engineering through enquiry content) | T | Every proposal shows its explanation and evidence; approvals are named and audited | Human judgement; needs reviewer training ([RISK-REGISTER](RISK-REGISTER.md) item 18) |
| 15 | **Mailbox content altered or deleted** | T | The Graph connector issues `GET` only; no code path moves, deletes or marks messages (`src/connectors/graphMail.ts`) | `Mail.Send` could be misused to send internal email if the application were compromised; scope it to the sender mailbox |
| 16 | **Synthetic data entering production**, or mock results mistaken for real ones | T | Mock sources cannot be created when `LEADFLOW_ENV=production` (`saveSource`); mock seeding runs only outside production (`src/instrumentation.ts`); the mock model is refused in production (`src/modules/integrations/admin.ts`, `src/modules/agents/providers.ts`); "MOCK DATA" banner; synthetic test leads are never stored as enquiries | The block is on **creation**. A database copied or migrated from a test environment could carry mock sources and synthetic enquiries into production; the go-live checklist asks for this to be confirmed by hand. In `test` and `development`, seeding is on unless `LEADFLOW_SEED_MOCK=false` |
| 17 | **A failed source read as "nothing missing"** | T | Connectors throw `ConnectorError`, never return empty for a failure; `source_unavailable` status; counts shown as unknown; report marked Incomplete | No platform alerting is built; an external availability test and alerts are outstanding |
| 18 | **Audit log tampering** | R, T | Hash chain; verified on every view of Audit Logs (`src/lib/store.ts`, `verifyAuditChain`) | Detects, does not prevent. The application's database role can still update or delete rows until `UPDATE`/`DELETE` are revoked; no SIEM forwarding is built |
| 19 | **Worker endpoint abused** to trigger processing | D, E | Bearer `WORKER_SECRET`, at least 24 characters, constant-time comparison (`src/app/api/internal/tick/route.ts`) | No rate limit on this route; restrict it at the network layer. It triggers scheduled work only and accepts no input |
| 20 | **Personal data sent to an unapproved AI provider** | I | AI off by default; no provider configured by default; model calls only when AI is switched on and never in simulation (`src/modules/agents/runtime.ts`) | Once enabled, enquiry text containing personal data is sent to the provider. Provider approval, region and DPIA are organisational steps |
| 21 | **Workflow definition used to run code or reach unintended hosts** | E, T | Definitions are validated data: no code, no evaluated expressions, no cycles, at most 60 steps; only production runs live (`src/modules/workflows/`) | A REST step interrupted mid-call may be repeated; target APIs should be idempotent |
| 22 | **WordPress plugin exposes submissions** | I | Dedicated capability, 401/403, read-only routes, allow-listed fields, no IP addresses or uploads (`wordpress-plugin/leadflow-connector/leadflow-connector.php`) | **Never run on a WordPress site**; behaviour with security plugins and hosts is unverified. With no `LEADFLOW_ALLOWED_FIELDS` set, every non-internal form field is returned |
| 23 | **Dependency vulnerability** | T, E | Small dependency set; `npm audit` in CI | Automated dependency updates not enabled |
| 24 | **Confidential price published to a website** | I | Audience must equal Public and be mapped; approval by a person with a preview; site routes read `published_items` only (`src/modules/connect/catalog.ts`) | Depends on the audience column being filled in correctly in Dynamics |
| 25 | **Booking shown as confirmed when no place exists** | T | API never confirms; fresh availability read before a request is stored and again before acceptance | Two requests in the same moment are both held for review, where a person sees the place count |
| 26 | **Customer sees another organisation's bookings** | I | Portal off by default; own email only; organisation set by staff; no caching on the site | Trusts the WordPress account's email address |
| 27 | **Assistant invents or leaks information, or is steered by a visitor** | I, T | Rule-based over published data; no model; rate limited | Answers are limited to what the rules cover |
| 28 | **Website enquiry lost during an outage, or duplicated by a retry** | D | Plugin stores before acknowledging and retries; platform accepts each key once | Queue lives on the WordPress site; losing that database loses undelivered enquiries |

## Gaps, stated plainly

1. No independent security review, penetration test or DAST scan has been carried out.
2. No connector, the Entra sign-in flow, or any model provider has run against a live system.
3. Rate limiting is per instance and in memory; no WAF is included.
4. The SSRF guard for integration and webhook URLs does not resolve DNS (the enrichment website check
   does, and pins the address); egress filtering is not included.
5. CSP allows inline scripts.
6. Roles and departments are read at sign-in and held for the 8-hour session; ending the session is a
   manual step for an administrator.
7. (Closed) Approval for CRM-write actions is forced in the proposal engine whatever a rule says.
8. No platform alerting or SIEM forwarding is built.
9. Audit retention is off until a period is set. Reviewers' free-text notes in audit entries survive
   an enquiry's erasure (see [DATA-RETENTION](DATA-RETENTION.md#requests-from-individuals)).
10. Least privilege for the application identity depends on grants made outside the code.

11. New surfaces added in the completion increment, with their controls in
    [SECURITY](SECURITY.md#added-in-the-completion-increment): uploaded Excel archives (zip bombs,
    malformed XML), the outbound website check (SSRF, DNS rebinding, redirect to internal hosts),
    administrator-written regular expressions (denial of service), the Lead Assistant (prompt
    injection through enquiry text, data leaving to a model, cross-department disclosure) and the
    Teams webhook URL (a leaked URL lets anyone post to the channel). Each control is unit-tested;
    none has been attacked by a tester.

Each should be closed, or accepted in writing by the risk owner, before production use. See the
go-live checklist in [PRODUCTION-READINESS](PRODUCTION-READINESS.md).
