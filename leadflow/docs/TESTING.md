# Testing

## Automated tests

`npm test` — 207 tests in eleven files, run against an in-memory PostgreSQL-compatible database with
mock connectors. No network, no credentials.

### `tests/catalog.test.ts` — Connect publishing, website intake, bookings, assistant, portal (20 tests)

Row reads against documented Dataverse response shapes; sync, eligibility, preview, approval,
stale-preview refusal, outage, rollback and rejection; fail-closed behaviour with unmapped columns;
enquiry idempotency; availability and booking requests including an outage; portal record-level
access; the rule-based assistant including an instruction-style question; the signed catalogue
routes; data-quality findings and the time estimate. All on synthetic records.

### `tests/connect.test.ts` — PR AI Connect (27 tests)

Connector manifests (every catalogue entry valid, none claiming to be verified live, no write effect,
planned entries empty); Dataverse discovery against documented response shapes (GET only, hostile
table names and non-Dynamics hosts refused); mapping validation and drift detection; signed site
requests (tampering, stale and future timestamps, replay, unknown and malformed keys, disabled site,
cross-site secret, rotation); handshake address mismatch; report validation; the PHP signer producing
the same signature as the platform (skipped with a warning if `php` is absent); the session-free path
limited to `/api/connect/v1/`; dead-letter backoff, replay and set-aside with an intact audit chain.

### `tests/scenarios.test.ts` — reconciliation (14 tests)

The synthetic scenario in `src/mock/scenarios.ts` is fed through the real ingestion, correlation,
reconciliation and rule engine.

| Requirement | Covered by |
| --- | --- |
| Leadpages submission missing from Dynamics | one enquiry from webhook + notification email, reported missing, original source stays Leadpages |
| Flamingo submission without an email notification | flagged `no_email_notification` / `mail_failed` |
| Freshdesk sales enquiry without a CRM record; non-sales tickets | sales ticket missing; support, complaint, spam not leads; ambiguous → manual review |
| One WordPress submission in Flamingo, Outlook, Freshdesk and Dynamics | four events, one reconciled enquiry |
| Dynamics lead without a task | `missing_dynamics_task` with a create-task recommendation |
| Two legitimate enquiries from the same customer | kept separate; the second is not hidden by the first lead |
| Incorrect lead assignment; unassigned lead | `incorrect_assignment`, `unassigned_lead` |
| Overdue task; wrong field values; existing customer; incomplete submission | respective statuses with evidence |
| Duplicate webhook delivery | stored once |
| Delayed CRM processing | `awaiting_processing`, then reconciled when the lead appears |
| Expired credentials | source failed, checkpoint untouched, never counted as zero |
| Idempotent re-run | no new events, enquiries or proposals |
| Routine enquiries | reconcile with no false positives |
| Rules | produce pending / dry-run proposals only; nothing is written |

### `tests/security.test.ts` — security and authorisation (15 tests)

Session forgery and tampering; permission matrix; webhook signature, altered body, stale timestamp,
missing delivery id, replay, unknown source, missing secret, oversize body; secret encryption and
tamper detection; SSRF guard; rate limiter; CSV formula injection and parsing; audit chain
verification after edit and delete; AI output validation (prompt-injected values discarded, schema
violations rejected, markup stripped).

### `tests/automation.test.ts` — automation, outages, reporting, jobs (13 tests)

Approval alone does not write; each write gate blocks; exactly-once execution and idempotent
proposals; rejected actions never execute; no lead created if one appeared since the proposal;
temporary outage stays retryable while a hard failure becomes a synchronisation failure; emergency
stop halts proposals; Dynamics outage yields `source_unavailable` (never "missing") and recovers;
throttling backs off without failing authentication; daily report content, incomplete marking,
escaping, storage and audit; job de-duplication, retry with backoff and parking; retention deletion
and payload redaction.

### `tests/operations.test.ts` — SLA, calendar, alerts, allocation, approvals, roles (27 tests)

UK time across both clock changes; working-minute arithmetic over evenings, weekends and holidays;
holiday parsing with unreadable lines counted; SLA states including *unknown* when Dynamics is
unavailable; policy selection; allocation strategies and skipped owners; journey step labelling;
alert grouping and cooldown; stale approval refused; rules unable to approve Dynamics writes;
approval expiry; failing-source alerts; report scheduling by UK hour; old settings migrated; role
permissions.

### `tests/workflows.test.ts` — workflow engine (20 tests)

Validation (cycles, missing trigger, unknown steps, wrong branch labels); templates validate and
simulate end to end with no side effects; draft and testing never run live; run-key idempotency;
a live run pauses for approval, creates Dynamics records only through the Review Queue and resumes
(inline and from the background queue); retry with back-off, dead-lettering and re-queue;
cancellation withdraws the pending review item; emergency stop; versions, promotion, rollback and
refusal to publish an invalid draft; schedule slots and once-per-slot dispatch; one lead-triggered
run per enquiry; signed webhook accepted once, forgeries and replays rejected; description-to-draft
generation, and an invalid model draft falling back to the built-in generator.

### `tests/platform.test.ts` — agents, integrations, REST source, Testing Centre (17 tests)

Built-in logic unless a model is configured and AI is on; tools outside the agent's, step's or
enquiry's scope refused; agents propose and never write, idempotently; injected instructions
detected and fenced; a model that fabricates contact details or inflates a score is overruled;
model errors, refusals and junk fall back to rules; token metering; credentials only in headers,
never in the prompt; secrets encrypted and never returned or logged; internal addresses and
off-host requests refused; REST, OAuth 2.0 and Dataverse `WhoAmI` checks with stubbed responses;
the REST lead source polls read-only, resumes from its checkpoint and treats a malformed or failed
response as a failure rather than zero enquiries; synthetic leads are repeatable and cannot be real
people; the whole regression pack passes without touching the Review Queue.

### `tests/enterprise.test.ts` — completion increment (39 tests)

Allocation absence and capacity; validation rules (unsafe patterns refused, evidence without customer
text, detected/resolved times, status never changed); task templates; circuit-breaker timing, incident
timeline and paused polling; mock source refused in production; SLA escalation (once per enquiry, no
customer details); Teams card shape, delivery threshold, failure without leaking the URL; Excel
reader (shared and inline strings, dates, sparse rows, encrypted and oversized files refused); SSRF
guard (private ranges, non-https, credentials, private DNS answers, redirect to an internal host,
redirect limit, address pinning); enrichment (no network unless switched on, MX is not proof of a
mailbox, markup in a title dropped, enquiry unchanged); sessions (expiry, revocation, wrong user);
department scope in lists, counts, detail and actions; audit pruning with anchors and refusal on a
broken chain; erasure (tombstones hold no contact details, not re-imported); rule overlap and replay;
Lead Assistant (planning, links, scope, model never sees contact details, invented records and
unknown tools rejected, follow-up proposed once); executive report (labels, period bounds, mock and
incomplete-data flags, scope).

### Testing Centre (in the application)

`/testing` runs the same engine in simulation: 17 built-in cases (10 workflow regression including
two failure simulations, 4 agent output evaluations, 3 duplicate detection), custom cases with mock
responses per step, a seeded synthetic lead generator with batch runs, and connectivity checks.
Run it after changing a workflow and before publishing.

### Also run in CI

Type check, ESLint, production build, PHP syntax check of the WordPress plugin, `npm audit` on
production dependencies.

## Manual checks performed on this build

With the development server and mock data, in a headless browser: all 14 pages render for an
administrator; approving a "create lead" action with the write switch on creates the (mock) lead and
the enquiry reconciles; rejecting; generating a report and downloading its CSV; resolving an enquiry;
emergency stop on/off; metadata inspection; audit integrity check; a viewer sees no approve buttons
and is turned away from admin pages; an anonymous export request gets 401.

## Browser checks performed on the suite build

Headless Chromium against the development server with mock data: every page loads without server
or console errors; a workflow was generated from a description, a step dragged from the palette
onto the canvas, connected, configured, saved, published, promoted and run in simulation, dry run
and live; live runs were picked up by the background worker and paused at the Review Queue with a
proposal; the regression pack and a synthetic batch were run from the Testing Centre; an
integration was saved and its secret confirmed absent from the returned page; its connectivity
check failed honestly because the host was unreachable; light and dark themes; no sideways
scrolling at 390 px on nine pages.

## Not tested — be clear about this

- **No real model call** (Claude, OpenAI, Azure OpenAI, Gemini), **no real MCP server**, **no real
  REST or OAuth 2.0 endpoint** and **no real Dataverse `WhoAmI`** was made. The OpenAI, Azure
  OpenAI and Gemini request formats were written from memory of their documentation, which could
  not be opened from the build environment — see [INTEGRATIONS](INTEGRATIONS.md#integration-centre).
- **No DAST scan**: the StackHawk API key was not available.
- Approving a workflow proposal through to a Dynamics write was tested against the mock connector only.

| Area | Why | How to close |
| --- | --- | --- |
| Every live connector (Graph, Dataverse, Freshdesk, WordPress plugin, Leadpages webhook) | No credentials or test tenants were available | Steps below |
| Entra ID sign-in against a real tenant | Same | Sign in with a user in each role and one with no role |
| Email delivery of the daily report | Same | Generate with "Also email it" in the test environment |
| Azure OpenAI call | Same; optional feature | Enable in test only, after security approval |
| Container image build and Azure deployment | Not available in the build environment | CI build; deploy to test |
| DAST scan, penetration test, load test | Scanner had no API key; out of scope for the build | Run in test before go-live |
| Accessibility audit | Semantic HTML and labels are used, but no formal audit | Run an automated and manual check |

## Testing against real systems

Use authorised **test** environments only. Keep `DYNAMICS_WRITE_ENABLED=false` throughout steps 1–6.

1. **Dataverse sandbox.** Add the source; *Inspect metadata* shows all expected columns; *Check now* is healthy; compare lead and task counts for a day with an Advanced Find in Dynamics.
2. **Mailbox.** Point at a test shared mailbox; run `Test-ServicePrincipalAuthorization`; send sample notification emails from each form; confirm each becomes an event with the right fields, and that unrelated mail is ignored. Confirm the app **cannot** read another mailbox (expect 403).
3. **WordPress staging.** Install the plugin; anonymous request to `/wp-json/leadflow/v1/submissions` returns 401; a subscriber's Application Password returns 403; the service account returns submissions. Submit a form: one enquiry with Flamingo + CF7 push + email events.
4. **Freshdesk.** Use a sandbox or a filtered view; confirm paging, the 429 behaviour, and classification on real tickets with the support lead.
5. **Leadpages.** Send a test webhook; record the signature header name and payload keys; update the source and, if needed, the field patterns; import a CSV export.
6. **Parallel run.** Run read-only for at least two weeks. Each day compare the daily report with the team's manual check. Tune thresholds; record false positives and negatives.
7. **Approved writes (sandbox only).** Enable the write gates in test; approve a create-lead and a create-task; verify the records, owner, regarding link and duplicate-detection behaviour in Dynamics; kill the process mid-execution and confirm "Outcome unknown" handling.
8. **Failure rehearsal.** Revoke a credential, block a host, exhaust a rate limit; confirm the alerts and that nothing is reported as zero.

## Browser checks (17 December 2026, mock data, headless Chromium)

Run by hand, not in CI. Command Centre, SLA Monitoring (save holidays, add a policy), Notification
Centre (acknowledge), Scheduled Jobs, Allocation, Approval Centre (comparison table, bulk reject of
two items), enquiry journey and service level; at 1440px as administrator and 390px as viewer with no
sideways scrolling and no console errors. Viewer and automation administrator are redirected from
Audit and Administration; auditor can open Audit but not Administration; a reviewer's CSV export
request returns 403. Two defects were found and fixed (invalid field pattern; table overflow on phones).

Not run: DAST scan (no StackHawk API key in the build environment); any check against a live system.

## Browser checks (17 December 2026, completion increment)

Headless Chromium against the production build (`next build`, `next start`) on mock data.

- Seventeen pages as administrator at 1366 px and as reviewer at 390 px: all returned 200, none
  scrolled sideways, no console errors.
- Exercised: asking the assistant; adding a validation rule (and an unsafe pattern being refused);
  adding a task template; saving a search; marking an owner away; sending a test alert; rule replay;
  executive and audit CSV; enrichment; erasure with a wrong and then a correct confirmation (the
  enquiry page then returned 404).
- A reviewer limited to "Commercial" saw 2 of 30 enquiries, was turned away from Daily Reports and
  Administration, and received 403 from the audit and executive exports. Ending that session from
  Administration sent the browser to the sign-in page at its next request.
- Without a session the audit export returned 401.
- Under `next dev` only, React logged an intermittent hydration warning on first load of two pages.
  It did not appear in the production build and was not traced to application code.

Not checked in a browser: Entra sign-in, real Teams or email delivery, model mode, live connectors.

## Installable app (17 December 2026)

`tests/app-install.test.ts` (4 tests): the manifest is a standalone app whose icons exist at the
stated sizes; it holds no external addresses; the service worker source contains no storage, push
or sync calls; `/install`, the manifest and the worker are reachable without a session while every
other path still redirects to sign-in.

Headless Chromium against the production build on mock data: Chrome reported no installability
errors and no manifest errors; the worker registered; the Cache API was empty after browsing; with
the network off a page load showed the offline notice and recovered when back online; at 390 px the
bottom bar showed on `/`, `/enquiries` and `/review` with no sideways scroll and navigated correctly.

Not tried: a real iPhone, Android device, Windows or Mac; Microsoft sign-in inside the installed app.


## PR AI Connect, phase 1 (17 December 2026)

Local only, synthetic data. See `docs/WORDPRESS-PLUGINS.md` for the WordPress procedure.

- **Real WordPress**: 6.8.13 on PHP 8.3.6 with the SQLite integration. Core plugin installed from
  its ZIP, activated, deactivated, reactivated; settings saved in the admin screen; the secret is
  absent from the page afterwards; Site Health lists the plugin's test. Handshake accepted with a
  matching address, flagged with a mismatched one, refused with a wrong secret. With the platform
  stopped: cached status returned marked stale, direct request reported unreachable, report stayed
  queued; after restart the report was delivered and status was fresh.
- **Browser (headless Chromium, 1366 px and 390 px)**: Marketplace, Dynamics 365 (discover → read
  columns → map Course to `nfx_programme` → Valid), WordPress Plugins (one-time secret card appears,
  survives a reload, disappears on dismissal and is absent from later responses), Error Management.
  No console errors; no sideways scroll at 390 px. Viewer and reviewer cannot open Dynamics 365 or
  Error Management and see no action buttons elsewhere; auditors can read Error Management.
- **Defects found this way and fixed**: success notices shown as "failed: NEXT_REDIRECT"; one-time
  secret cookie not set on a plain-http development address; automation administrators unable to
  open Error Management.
- **Not tested**: live Dataverse discovery; a hosted WordPress site; MySQL; multisite; PHP below
  8.3; Error Management with a real failed job in the browser (covered by automated tests only).
