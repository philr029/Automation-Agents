# PR AI — Connect: audit, plan and status

*Connect. Automate. Synchronise.* This is the working document for extending the application into an
integration platform. It records what was found, what is planned, and what state each part is in.
Status words mean exactly this:

| Word | Meaning |
| --- | --- |
| **Built** | Code exists and has automated tests. |
| **Tested locally** | Also exercised for real on this development machine (stated how). |
| **Mock** | Works only against synthetic data or a simulated service. |
| **Needs credentials** | Cannot be verified until the organisation supplies access. |
| **Needs a licence** | Depends on a paid product or plan. |
| **Planned** | No code. |

Nothing in Connect has been verified against a live Dynamics 365 environment, a hosted WordPress
site or any third-party service.

## 1. Audit of the existing application (December 2026)

The application was already an integration platform in all but name, so Connect is an extension of
it, not a new system. Stack kept unchanged: Next.js (server components and server actions),
TypeScript, PostgreSQL through Drizzle, zod validation, no new dependencies.

### Reused as they are

| Need in the Connect specification | Existing component |
| --- | --- |
| Queues, retries, exponential backoff, scheduled sync | `jobs` table and `src/jobs/runner.ts` (1, 2, 4, 8 minute backoff, `SKIP LOCKED`, status `dead` after the last attempt) |
| Webhooks with signatures and replay protection | `src/lib/webhook.ts`, `webhookDeliveries` |
| Secrets management | AES-256-GCM `encryptJson` in `src/lib/crypto.ts`; secrets never reach a page |
| Rate limiting | `src/lib/ratelimit.ts` |
| Safe outbound HTTP (SSRF, redirects, private networks) | `src/lib/safeFetch.ts`, `src/lib/http.ts` |
| Circuit breaker and incidents | `src/engine/sync.ts`, Integration Health page |
| Audit history | hash-chained `auditLog` |
| Role-based access | six roles, six permissions, department scope |
| Dynamics 365 authentication | Entra ID client credentials with certificate, `src/lib/entra.ts`; read-only by default, writes are proposals needing approval |
| Lead automation, duplicates, scoring, routing, SLA | existing lead modules (unchanged) |
| Visual builder | existing workflow editor and engine (unchanged) |
| Mock connectors and test lab | `src/mock`, Testing Lab |

### Gaps found (and what Phase 1 did)

| Gap | Phase 1 |
| --- | --- |
| No common description of a connector; capabilities were implied by code | Connector SDK with a validated manifest (`src/sdk`) and a Marketplace page |
| Dynamics tables were fixed in code (`leads`, `tasks`, …); nothing for courses, prices or bookings | Dataverse schema discovery and administrator-configured mappings; no table name is assumed |
| Failed jobs were visible only as an alert | Error Management page: dead-letter queue with replay and set-aside, both by a person and audited |
| WordPress could only be polled (Flamingo) or push form events | Signed site API and the PR AI Connect Core plugin |
| No per-site credentials for WordPress | Per-site key and secret, shown once, stored encrypted, revocable |

### Weaknesses and risks noted

- **Rate limiting and the worker lock are per process.** Fine for one instance; a second instance
  needs a shared store. Already recorded in BACKLOG.md.
- **The mock sign-in exists for development.** It is refused in production mode; keep it that way.
- **Replay protection for site requests uses a database row per request**, pruned after 24 hours.
  Adequate for the expected volume (a few sites, hourly checks, cached reads); revisit if public
  traffic is ever proxied through signed calls.
- **A site's secret in the WordPress database is readable by anyone with database access to that
  site.** The plugin supports `wp-config.php` constants instead and says so in its diagnostics. The
  blast radius is one site's key, which carries no Dynamics access and can be revoked.
- **Found and fixed during this phase**: success messages on the new pages were reported as
  failures (redirect caught by an error handler); the one-time secret cookie was marked
  secure-only on a plain-http development address; automation administrators could replay a job
  but could not open the page listing them.

## 2. Architecture

```
WordPress site ──signed HTTPS──▶ Connect API v1 ──▶ platform database ◀── scheduled sync jobs ──▶ Dynamics 365
 (plugins, cache)                (per-site key)       (mappings, cache)      (Entra app, read-only)
```

- Websites talk to the platform, never to Dynamics. A plugin holds one site key; it never holds
  Entra or Dataverse credentials.
- The platform answers a site from data it has already synchronised and approved, so a Dynamics
  outage does not take course pages down. The plugin keeps the last good answer for 30 days and
  marks it stale.
- Everything runs on the hosted platform and its worker. Nothing depends on a personal computer.

## 3. Phase plan

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Audit; integration engine (SDK, marketplace, dead-letter queue); Dynamics authentication; Dataverse schema discovery and mapping; WordPress Core plugin; test environment | **Built.** See section 4. |
| 2 | Course Sync and Dynamic Pricing plugins; sync monitoring; approval, preview and rollback | **Built against the mock schema.** See section 6. |
| 3 | Intelligent Lead Capture plugin (queue-and-retry forms); Freshdesk, Leadpages and Outlook through the SDK; duplicate detection reuse | **Built** (own form only). Enquiries enter the existing ingestion, duplicate detection and reconciliation unchanged. |
| 4 | Availability and Booking; Content Sync; Course Assistant; Customer Portal | **Built against the mock schema**, with the limits in section 6. |
| 5 | Wider marketplace, more connectors, analytics, hardening | **Partly built**: Data Quality page and a labelled time-saved estimate. The five extra connectors remain not built. |

## 4. Phase 1 status in detail

| Item | State | Evidence or what is missing |
| --- | --- | --- |
| Connector SDK and manifests | Built | `tests/connect.test.ts`; every catalogue entry validates |
| Connector Marketplace page | Built, tested locally | Browser check; planned connectors are labelled "Not built" and none claims to be verified live |
| Dynamics authentication | Built earlier; **needs credentials** | Never run against a real tenant |
| Dataverse schema discovery (live) | Built; **needs credentials** | Requests and parsing tested against the response shapes in Microsoft's documentation, not against Dataverse |
| Dataverse schema discovery (mock) | Mock, tested locally | Synthetic schema with deliberately unguessable custom table names |
| Field mapping with validation | Built, tested locally | Refuses unknown columns and unsuitable types; flags mappings when the schema changes |
| Connect API v1 (handshake, status, reports) | Built, tested locally | Real WordPress 6.8.13 on PHP 8.3 called the locally running platform |
| PR AI Connect Core plugin 1.0.0 | Built, tested locally | Installed from its ZIP, activated, configured and exercised; **not** tried on a hosted site, on MySQL, on multisite or on PHP 7.4 |
| PHP and TypeScript sign identically | Built | Contract test runs the plugin's signer |
| Dead-letter queue | Built, tested | Replay and set-aside are tested; the page was checked empty only |
| SharePoint, Power Automate, Microsoft Forms, Google Sheets, GA4 connectors | Planned | Listed as not built. Power Automate's HTTP action **needs a licence** (premium connector) |
| Leadpages REST polling | Not built | API details could not be confirmed from official documentation; signed webhooks are the supported route |

## 5. What phase 1 deliberately did not do

- No write to Dynamics, no write to WordPress content, no booking, no pricing publication.
- No customer data crosses the site API yet: it carries versions, health and error reports only.
- No billing, subscriptions or public registration.
- No change to brand artwork: only the product name and tagline text changed.

## 6. Phases 2 to 5: status in detail (17 December 2026)

Everything here was developed and tested with **synthetic records** (`src/mock/dataverseRecords.ts`)
and a **local WordPress**. Nothing has read a real Dynamics row or run on a hosted site.

How data moves: Dynamics → `catalog_records` (held in Connect) → eligibility rules → a proposed
publication with a preview → a person approves → `published_items` → websites. Websites only ever
receive `published_items`.

| Item | State | Evidence or what is missing |
| --- | --- | --- |
| Row reads from Dataverse (live) | Built; **needs credentials** | GET only, mapped columns only, paging followed; tested against documented response shapes, never against Dataverse |
| Row reads (mock) | Mock, tested | Synthetic programmes, tariffs and events, including unapproved, retired, corporate, customer-specific and expired records |
| Hourly catalogue sync, with per-data-type result | Built, tested | A failed read keeps the last good copy and is shown as failed, never as "nothing there" |
| Eligibility (fail closed) | Built, tested | A course needs the mapped "approved for web" column to be true; a price needs the mapped audience to be Public. With either column unmapped nothing is published |
| Preview, approval, rejection, rollback | Built, tested in tests and browser | Approval requires typing the number of changes; it is refused if the data changed after the preview; only the latest approval can be rolled back, with a reason |
| Sync & Publishing page | Built, tested locally | Desktop and 390 px; roles checked |
| Course Sync plugin 1.0.0 | Built, tested locally | Created three course posts from the approved catalogue |
| Dynamic Pricing Sync plugin 1.0.0 | Built, tested locally | Showed "Price on request" before approval and the public prices after; corporate and customer prices never left the platform |
| Lead Capture plugin 1.0.0 | Built, tested locally | Platform stopped: enquiry kept in the queue; platform restarted: delivered once. Other form plugins are **not** captured |
| Availability and Booking plugin 1.0.0 | Built, tested locally | Request placed only after an authoritative check; shown as "not yet a confirmed booking"; accepted by a person on the Booking Requests page |
| Authoritative availability | **Mock** | "Authoritative" means a fresh read of the mapped course-date table. Whether that table is your true booking system is a decision for you |
| Booking written to Dynamics, customer emailed | **Not built** | Staff do both; Connect records the decision only |
| Content Sync plugin 1.0.0 | Built, tested locally | Linked page updated and undone; unlinked page untouched. The edit-screen box was not exercised in a browser |
| Course Assistant plugin 1.0.0 | Built, tested locally | Rule-based, published data only. **No AI mode is built** |
| Customer Portal plugin 1.0.0 | Built, tested locally | Own requests by email; organisation-wide only when staff grant it. Trusts the WordPress account's email address. Documents are not shown |
| Data Quality page | Built, tested | Findings only. **Corrective actions are not applied**: Connect does not write to Dynamics |
| Time-saved figure | Built | An estimate: observed counts × assumed minutes, both shown on the page |
| SharePoint, Power Automate, Microsoft Forms, Google Sheets, GA4 connectors | **Planned** | Not built; cannot be verified without accounts. Power Automate's HTTP action needs a premium licence |
| Hosted WordPress, MySQL, multisite, PHP 7.4–8.2, real WP-Cron | **Not tested** | Needs a staging site |
