# Security

This describes the controls built into LeadFlow and the ones the organisation must supply. It is a
design description, not a certification: an independent review and penetration test are on the
[production readiness checklist](PRODUCTION-READINESS.md).

## Identity and access

| Control | Implementation |
| --- | --- |
| Single-tenant sign-in | Microsoft Entra ID, authorization-code flow with PKCE (`src/lib/entra.ts`). The token's tenant id must equal `ENTRA_TENANT_ID`. |
| No self-registration | Access is granted only by assigning an Entra app role. A user with no LeadFlow role is refused. |
| Roles | Six app roles mapped to permissions *view, review, export, audit, automation, admin*: `LeadFlow.Viewer` (view), `LeadFlow.Reviewer` (+review), `LeadFlow.Manager` (+review, export), `LeadFlow.Auditor` (view, export, audit), `LeadFlow.AutomationAdmin` (+review, automation), `LeadFlow.Admin` (all). Source connections, integration secrets, settings and the Dynamics write switch need *admin*. Department-level restriction is not built. See ADMIN-GUIDE. |
| Server-side authorisation | Every page calls `requireUser`, every server action calls `gate`, every API route checks the session or its own secret. Hiding a button is never the control. |
| Session | Signed (HS256) cookie, `HttpOnly`, `SameSite=Lax`, `Secure` in production, 8 hours. No tokens from Microsoft are stored in the browser. |
| Development sign-in | A role picker, available only when `AUTH_MODE=dev`; start-up fails if that is combined with `LEADFLOW_ENV=production`. |
| CSRF | Server actions are same-origin POSTs checked by Next.js; the session cookie is `SameSite=Lax`; CSP `form-action` is restricted. |

### Application identities (least privilege)

| Identity | Permissions | Notes |
| --- | --- | --- |
| LeadFlow app registration → Microsoft Graph | `Mail.Read` (application) **scoped to the approved mailbox** with Exchange Online RBAC for Applications; `Mail.Send` scoped to the report sender mailbox | Do not grant tenant-wide `Mail.Read` in Entra ID: an unscoped grant overrides the mailbox scope. |
| LeadFlow app registration → Dataverse | Application user with a **custom security role**: read on lead, contact, account, task, user, team; create on lead and task only when approved writes are introduced | Never System Administrator. No delete, merge or assign privileges are needed. |
| Freshdesk | API key of a dedicated agent with the lowest role that can view tickets | |
| WordPress | Service account in the plugin's `LeadFlow Reader` role with an Application Password | The role holds one capability; it cannot log in to do anything else useful. |
| Database | Application login with DML rights on the LeadFlow schema only | |

A Global Administrator account must never be used as a runtime credential. Administrator consent is
needed once, to grant the application permissions above.

## Secrets

- Connector credentials are encrypted with AES-256-GCM before they are stored (`src/lib/crypto.ts`). The
  key (`LEADFLOW_ENCRYPTION_KEY`) is supplied by the platform — in Azure, as a Key Vault reference.
- Secret fields are write-only in the UI: stored values are never sent to the browser.
- The audit log records *which* secret changed, never its value.
- Prefer a certificate credential for the Entra application; a client secret is supported as a fallback.
- Rotation: replace the value in Key Vault / the source's Configure form. Rotating the encryption key
  requires re-entering connector secrets (documented in the runbook).

## Inbound webhooks

Pipeline (`src/lib/webhook.ts`): rate limit → 256 KB size limit → source lookup → authenticity →
replay check → parse → idempotent ingest.

| Source | Authenticity | Replay protection |
| --- | --- | --- |
| Custom webhook, WordPress plugin | `X-LeadFlow-Signature: t=<unix>,v1=<HMAC-SHA256(secret, "t.body")>`, constant-time comparison, ±5 minutes | `X-LeadFlow-Delivery` id stored and refused on reuse |
| Leadpages | HMAC-SHA256 of the body when a secret and header name are configured; otherwise a long random URL token | Idempotent ingest (same submission id is stored once) |
| Freshdesk | Shared secret in a custom header set by the automation rule (Freshdesk does not sign webhooks) | Idempotent ingest (ticket id) |

Failures return a generic 401/404 and the reason is written to the audit log. An unknown source key
and a disabled source both return 404.

## Outbound requests

Administrator-entered hosts pass `assertSafeUrl`: https only, no loopback, link-local or private
ranges. Freshdesk and Azure OpenAI hosts are additionally matched against the vendor's domain. This
check is on the hostname; pair it with egress restrictions at the network layer.

## Untrusted content

Email bodies, form fields and ticket text are attacker-controlled.

- Rendered as text everywhere; no HTML from a source is ever injected into a page. Report emails escape it.
- Links from sources are shown only if they are `https:` and open with `rel="noopener noreferrer"`.
- CSV exports prefix cells starting with `= + - @` to stop spreadsheet formula injection.
- Classification and email parsing are deterministic (patterns and templates); text cannot instruct them.
- **AI (optional, off by default):** enquiry text is sent as delimited data with no tools available.
  The response must match a strict schema with a closed category list; any contact value not present
  verbatim in the source is discarded; markup and links are stripped. The result is a suggestion shown
  to a reviewer. No code path lets AI output create, delete, merge or disqualify a CRM record, change a
  status, or approve an action.

## Dynamics write safety

Reads are the default. A write requires **all** of: a rule that is enabled and not dry-run → a proposed
action → a named reviewer's approval → emergency stop off → in-app write switch on →
`DYNAMICS_WRITE_ENABLED=true` in the environment. Then:

- the action is claimed atomically, so two workers cannot both execute it;
- a lead is re-checked against the latest Dynamics data immediately before creation;
- each rule can propose one action per enquiry, ever (unique idempotency key);
- an attempt whose outcome is unknown is parked as "Outcome unknown" and needs a person to confirm in
  Dynamics before it can be sent again;
- lead creation sends `MSCRM.SuppressDuplicateDetection: false` so Dynamics duplicate rules still apply.

LeadFlow has no code that updates, merges, deletes, reassigns or disqualifies a Dynamics record.

## Mailbox safety

The Graph connector issues GET requests against the configured folders of the approved mailbox only.
It does not move, delete, flag or mark messages as read, and has no code path to do so. Messages that
match no enquiry template are skipped without storing their content.

## Audit log

Append-only table. Each entry stores the hash of the previous entry; the Audit Logs page verifies the
whole chain on every view and reports the first altered or missing entry. For stronger protection,
revoke `UPDATE`/`DELETE` on `audit_log` from the application's database role and export entries to
the organisation's SIEM.

## Data protection (UK GDPR)

| Principle | How it is addressed |
| --- | --- |
| Purpose limitation | Data is used only to verify that enquiries were recorded and followed up. |
| Data minimisation | Only recognised enquiry fields are kept; unrecognised webhook/CSV fields are dropped; Freshdesk custom fields need an allow-list; the WordPress plugin never returns IP addresses, user agents or uploads; Dynamics contacts/accounts are fetched only for emails already present in enquiries; unrelated mailbox messages are not stored. |
| Storage limitation | Configurable retention: enquiries (default 730 days), raw event content (180 days, then reduced to identifiers), Dynamics snapshot (30 days). Applied by a daily job and audited. |
| Integrity and confidentiality | Controls in this document; TLS everywhere; encryption at rest from the Azure platform. |
| Accountability | Audit log; this documentation; data flow diagrams in ARCHITECTURE.md. |
| Data subject requests | Search by email in All Enquiries; delete through the retention job or a controlled database operation (see RUNBOOK). Dynamics remains the system of record. |

The organisation should record LeadFlow in its record of processing activities and complete a DPIA
before production use. Third parties involved: Microsoft (Azure, Microsoft 365, Dynamics 365, and
Azure OpenAI if enabled), Freshworks, Leadpages, and the WordPress hosts — all existing processors;
LeadFlow adds no new one.

## HTTP hardening

`Content-Security-Policy` (self only, no framing, restricted form targets), `Strict-Transport-Security`,
`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
`robots.txt` disallowing all crawling. The policy currently allows inline scripts because the framework
injects them; moving to a nonce-based policy is a listed hardening item.

## Environment separation

**Demo mode** (`LEADFLOW_ENV=demo`) is a fourth, explicit value for a public look-around copy. It
forces an in-memory database (ignoring `DATABASE_URL`), the role-picker sign-in, Dynamics writes off,
and refuses every outbound request in `netFetch` / `assertOutboundAllowed` (`src/lib/http.ts`), the
only place the application calls the network. It never applies by default: an unset value on a
public host is production. A demo deployment is open to anyone with its address and must hold only
the synthetic data it seeds.

`LEADFLOW_ENV` distinguishes development, test and production. Production refuses: development
sign-in, a missing session secret or encryption key, the embedded database, and creation of mock
sources. Use separate Entra app registrations, databases, Key Vaults and a Dynamics **sandbox**
environment for testing.

## Workflows, agents and integrations

| Control | Where |
| --- | --- |
| Workflow pages need `view`; dry runs and tests need `review`; editing, publishing, rollback, live runs, agent and integration changes need `admin`. Checked in every server action | `src/app/suite-actions.ts` |
| Definitions are validated data: no code, no evaluated expressions, no cycles, at most 60 steps | `validate.ts`, `template.ts` |
| Only the production version runs live; draft and testing are forced to dry run server-side | `engine.ts#startRun` |
| Every run has a unique idempotency key; schedule slots, enquiries and webhook deliveries map to one run each | `engine.ts`, `triggers.ts` |
| Workflow webhooks: timestamped HMAC-SHA256 over the raw body (five-minute tolerance), constant-time comparison, delivery-id replay protection, rate limit, rejected when no secret is stored | `triggers.ts#handleWorkflowHook` |
| CRM steps and agent tools only create Review Queue proposals; the existing write gates and approval apply unchanged | `nodes.ts`, `agents/tools.ts`, `automation/engine.ts` |
| Emergency stop blocks new live runs, cancels running ones and stops trigger dispatch and model calls | `engine.ts`, `triggers.ts`, `agents/runtime.ts` |
| Integration secrets encrypted with AES-256-GCM, write-only in the interface, omitted from audit entries (only the names of replaced fields are logged) | `integrations/admin.ts` |
| Outbound integration URLs pass the SSRF guard and must stay on the integration's own origin | `integrations/store.ts`, `lib/http.ts` |
| Untrusted text is fenced; answers are schema-checked, grounded and sanitised; tools are an allow-list intersection | `agents/guard.ts`, `agents/runtime.ts` |
| Model calls happen only when AI is switched on, and never in simulation | `agents/runtime.ts` |
| Mock model and scripted-model tests are refused in production | `integrations/admin.ts`, `testing/runner.ts` |
| Workflow runs and usage records are covered by retention | `jobs/runner.ts` |

Data protection notes for the DPIA: when a model provider is connected and AI is switched on,
enquiry text (which contains personal data) is sent to that provider for the agents that use it.
Record the provider as a processor, confirm the region and retention terms, and prefer a service
inside the organisation's own tenant. With AI off, no enquiry text leaves the suite. Token usage
records contain no message content. Run history stores step inputs and outputs, including contact
details, for the retention period above.

## Known limitations

- **No dynamic security scan was run on this build.** The HawkScan DAST step could not start
  because no StackHawk API key is configured in the build environment. Run it against the test
  deployment before go-live.
- No model provider, MCP server or REST integration has been called for real; their handling of
  errors and unusual responses is tested with stubs only.
- A step interrupted by a process stop is executed again on recovery. Proposals and notifications
  are keyed against duplication; a plain REST call may be repeated.
- The canvas library needs inline styles, which the existing `style-src 'unsafe-inline'` policy
  already allowed. Script policy is unchanged.

- The rate limiter is in-memory and per instance. Put Azure Front Door / Application Gateway WAF limits in front for production.
- CSP allows `'unsafe-inline'` scripts (see above).
- The SSRF guard for integration and webhook URLs (`assertSafeUrl`) checks the address as written and does not resolve DNS; rely on network egress rules as the second layer. The enrichment website check uses a stricter guard that does resolve and pin (below).
- No automated DAST scan has been run against this build (the scanner configured for the build environment had no API key).
- Not yet independently penetration tested.

## Added in the operations increment

- **Stale approvals are refused.** A proposal carries a fingerprint of the enquiry it was based on;
  approval fails if the enquiry has changed, and the refusal is audited.
- **Rules cannot approve Dynamics writes.** A rule's "no approval needed" setting applies only to
  actions that stay inside LeadFlow.
- **Emergency stop** can be engaged by automation administrators; only a system administrator can
  release it. While engaged, read-only monitoring, SLA checks and alerts continue.
- **Alerts carry references, not personal data.** Notification titles, bodies and emails name
  records as ENQ-n and link to the page, which applies the reader's permissions.
- **Export is a separate permission** and every export is audited with its filters and row count.
- **Known gaps**: one Entra app registration serves both interactive sign-in and background access;
  sessions cannot be revoked individually; the audit log is not pruned; rate limits (sign-in,
  intake, scheduler endpoint) are held in memory per instance, so they are weaker on a host that runs
  several instances. All are in BACKLOG.md with owners to be assigned. See also THREAT-MODEL.md.
- **Scheduler endpoint** (`/api/internal/tick`): `POST` needs `WORKER_SECRET`; `GET` (for schedulers
  that cannot post, such as Vercel's) needs `CRON_SECRET` or `WORKER_SECRET`. Secrets under 24
  characters are refused. It returns only a count of jobs run.
- **Unconfigured hosted deployment**: on a host that sets `VERCEL`, an unset `LEADFLOW_ENV` is
  treated as production, so the development sign-in is never served on a public address. Until the
  required settings exist, only `/welcome`, `/welcome/plugins`, `/setup` and brand files are served; `/setup` lists
  setting names, never values (`src/lib/setup.ts`, `src/proxy.ts`).
- No DAST scan has been run. No compliance or certification is claimed.

## Added in the completion increment

- **Sessions are server-side.** The signed cookie carries a session id; every request checks that the
  session row exists, belongs to that user, has not expired and has not been revoked. Administrators
  end sessions on the Administration page. Roles are fixed for the life of a session (8 hours): to
  remove someone's access at once, end their session as well as removing the Entra assignment.
- **Department scope** is applied in the query layer (`src/lib/scope.ts`, `where()` in
  `src/lib/queries.ts`) and re-checked in every action that names an enquiry or proposal. Enquiries
  with no department are visible only to unrestricted roles. Daily reports, their CSV, the audit log
  and Dynamics-wide task findings are not shown to restricted users because they span departments.
- **Interactive and unattended identities are separate** when `ENTRA_SERVICE_*` is set.
- **Website check (enrichment)**: https on port 443 only; host names only; every resolved address
  must be public (private, loopback, link-local, CGNAT, multicast and IPv4-mapped ranges refused);
  the connection is made to the address that was checked, so a second DNS answer cannot redirect it;
  each redirect is validated the same way; 5 seconds and 64 KB at most. Only a plain-text page title
  is kept, and it is never given to a model.
- **Excel import** parses untrusted archives with hard limits and never evaluates content.
- **Administrator-written patterns** are length-limited, refused if they nest repetition or use
  back-references, and run on at most 2,000 characters.
- **Lead Assistant**: read-only look-ups; the asker's scope on every look-up; a model never receives
  contact details or enquiry text; model output is sanitised and discarded if it cites a record that
  was not looked up; the question is not written to the audit log; 20 questions a minute per person.
- **Teams webhook URL** is treated as a secret (encrypted, write-only, never logged).
- **Circuit breaker** only delays scheduled polling. It never re-authenticates, widens permissions or
  switches a control off to recover.
- **Erasure** is administrator-only, needs a typed confirmation and is audited by reference.
- **Still true**: no DAST scan and no penetration test have been run on this build.

## Installable app

- The application can be installed from the browser. Installing changes how it is opened, not what
  it can do: the same sign-in, session, permissions and department scope apply.
- **Nothing is stored on the device.** The service worker (`public/sw.js`) never uses the Cache API,
  IndexedDB, push or background sync; it only shows an offline notice when a page load fails. A test
  fails the build if storage is added.
- `/install`, `/manifest.webmanifest` and `/sw.js` are served without a session and contain the
  application name, icons and instructions only.
- `/welcome` and `/welcome/plugins`, the product website, are also served without a session. It is fixed wording and one
  illustration labelled as an example; it reads no records and has no forms. A test fails the build
  if it gains database, session or server-action access. It is not indexed (`robots: noindex`).
- The worker is sent with `no-store` and its own script policy, so an update takes effect on the
  next visit.
- A lost or shared device is protected by the session (8 hours, revocable by an administrator) and
  by the organisation's device and conditional-access policies, which are outside this application.

## PR AI Connect (phase 1)

- **Websites are kept away from Dynamics.** A WordPress plugin holds one site key. It cannot reach
  Dataverse and never receives Entra credentials or tokens. The site API in this phase returns no
  customer or CRM data at all.
- **Site requests** are signed with HMAC-SHA256 over method, path, timestamp, nonce and body hash;
  accepted within 300 seconds; each nonce once. Checks run in an order that reveals nothing: format,
  key, time, signature, enabled, replay. Failures return only "unauthorised" or "forbidden" and are
  audited with the reason. Failed attempts are rate limited separately so guessing is slowed without
  locking the real site out.
- **Site secrets** are generated server-side, shown once (carried to the page in an encrypted,
  http-only, five-minute cookie), stored with AES-256-GCM, and replaceable. Disabling a site takes
  effect on the next request. A key used from another address is flagged.
- **Schema discovery** uses GET requests to metadata endpoints only, on `*.dynamics.com` hosts, with
  table names validated before they are placed in a request. It reads definitions, not records.
- **Mappings** can only point at discovered columns of a suitable type; "read / propose writes"
  still means a person approves each change.
- **Plugin**: capability and nonce checks on every admin action, output escaped, secret never
  printed, https required, options not autoloaded, everything removed on uninstall.
- **Limitations**: a site secret saved in the WordPress database is readable by anyone with that
  database (use the `wp-config.php` constants); nonces are a database row per request; not
  penetration tested; no DAST scan has been run.

## PR AI Connect (phases 2 to 5)

- **Publication is approved by a person.** Websites receive only `published_items`. Approval needs the
  `admin` permission and the number of changes typed in; it is refused if the data changed after the
  preview. Rollback needs a reason and applies to the latest approval only. All are audited.
- **Confidential prices.** A price is eligible only when its mapped audience equals Public, it is
  approved, in date, and its course is published. With the audience column unmapped no price is
  published. Customer-specific and corporate prices are visible to staff on the Sync & Publishing page only.
- **Bookings.** The API never answers "confirmed". A request is stored only after a fresh read of the
  mapped course-date table; if that read fails the answer is `unverified` and nothing is stored.
- **Enquiries.** Validated, size-limited, stored as text, idempotent per site and key. They pass
  through the same ingestion as every other source, so email content rules and duplicate detection apply.
- **Assistant.** No language model and no data sent to an AI provider. Per-site rate limit. Questions are not stored.
- **Portal.** Off per site by default. The site asserts the signed-in user's email address; Connect
  returns that address's own requests, plus an organisation's only where staff granted it. Each view
  is audited. Residual risk: a WordPress site that lets people register with an unverified address
  could expose that address's requests. Verify addresses before granting portal access.
- **Not assessed:** no penetration test or DAST scan has been run on these routes.
