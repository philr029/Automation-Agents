# Source connectors

One section per connection: what it needs, how to configure it, mock and live modes, how to test
it, and its honest status. The detail and the official-documentation findings behind each are in
[INTEGRATIONS](INTEGRATIONS.md); field mappings are in [DATA-MAPPING](DATA-MAPPING.md).

## Status at a glance

**No connector has been run against a live system.** No credentials or test tenants were available
during the build. Treat every "live" connector as untested code until
[TESTING](TESTING.md#testing-against-real-systems) is complete.

| Connector | Direction | Status |
| --- | --- | --- |
| Microsoft 365 mailbox | Read only; send report | Implemented, unit-tested against mocks; never exercised live |
| Dynamics 365 (Dataverse) | Read; create lead/task behind approval and gates | Implemented, unit-tested against mocks; never exercised live |
| Freshdesk | Read only | Implemented, unit-tested against mocks; never exercised live |
| WordPress / Flamingo / Contact Form 7 | Read only | Implemented, unit-tested against mocks; never exercised live. The plugin passes a PHP syntax check but has not been run on a WordPress site |
| Leadpages | Receive only | Webhook implemented, never exercised live. **REST polling is not implemented** |
| Custom webhook | Receive only | Built and tested (signature, replay and ingest tests) |
| Custom REST API | Read only (`GET`) | Built, tested with stubbed responses; unverified live |
| CSV import | Import | Built and tested |

## Common to every source

**Adding one.** Source Connections (the *Lead Sources* item in the navigation) → add (administrator). Give it a key, a name, a kind, a mode, a
polling interval in minutes (1 to 1440, default 15) and optionally a department.

**Mock and live.**

| Mode | Meaning |
| --- | --- |
| Live | The real connector calls the real system |
| Mock (synthetic data) | A labelled mock connector supplies synthetic data and can simulate expired credentials, an outage or throttling. The "MOCK DATA" banner stays on screen while any mock source is enabled. **Mock sources cannot be created when `LEADFLOW_ENV=production`** |

Inbound webhooks and CSV uploads always go through the real, verifying code, even on a mock source.

**Secrets** are write-only: leaving a secret field blank keeps the stored value; stored values are
encrypted and never shown again.

**Testing a connection.** Source Connections → *Check now* (reviewer or administrator), then
Monitoring: the connection should be *healthy* with a recent "last success".

**Failure is never zero.** A failed connection is marked degraded or failed, its checkpoint does
not move, and its count shows **unknown**. Disabling a source keeps its checkpoint.

**Outbound hosts** must be https and must not be loopback, link-local or private addresses.

---

## Microsoft 365 mailbox

| | |
| --- | --- |
| Needs | The application identity (`ENTRA_*` settings) with `Mail.Read` granted through Exchange Online RBAC for Applications, limited to this mailbox — see [GRAPH-PERMISSIONS](GRAPH-PERMISSIONS.md). No secret is stored on the source |
| Configure | Mailbox address (the approved, usually shared, mailbox); Folder ids — comma-separated ids or well-known names, default `inbox` |
| Also set | Administration → Settings → `emailTemplates`, so notification emails are recognised |
| Behaviour | Reads new messages with a delta query. Messages matching no template are ignored and not stored. The email is a **channel**; the enquiry's original source stays the form, page or ticket it reports |
| Read-only | Never moves, deletes, marks or replies to messages |
| Test | `Test-ServicePrincipalAuthorization`; send sample notifications from each form; confirm unrelated mail is ignored; confirm another mailbox returns 403 |
| ⚠ Confirm | Your forms' notification formats; folder ids |

## Dynamics 365 (Dataverse)

| | |
| --- | --- |
| Needs | The application identity added as an application user with a custom least-privilege role — see [DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md). No secret is stored on the source |
| Configure | Environment URL (https, `*.dynamics.com`). Keep exactly one Dynamics source |
| Behaviour | Not an enquiry source: it supplies the snapshot of leads, tasks, contacts, accounts and owners that enquiries are checked against |
| Writes | Create lead and create task only, each behind approval and every gate |
| Test | Administration → *Inspect metadata*, then *Check now*. Full procedure: [DYNAMICS-TRIAL-SETUP](DYNAMICS-TRIAL-SETUP.md) |
| ⚠ Confirm | Custom lead-form columns; task `category` usage; option-set values for lead and task state |

## Freshdesk

| | |
| --- | --- |
| Needs | The API key of a dedicated agent with the least role that can view tickets. The plan must allow API access |
| Configure | Freshdesk domain (`yourcompany.freshdesk.com`); Custom fields to keep (comma-separated; all others are discarded). Secrets: API key; optionally a webhook shared secret |
| Behaviour | Polls `GET /api/v2/tickets?updated_since=…` with Basic authentication, 100 per page, up to 300 pages. The first poll covers the last 30 days. 429 and `Retry-After` are honoured |
| Classification | Not every ticket is a lead. Only sales categories are reconciled; the rest are "Not a sales lead"; uncertain tickets go to manual review |
| Optional webhook | A Freshdesk automation rule can POST to the source's webhook address. Freshdesk does not sign these, so the rule must send the header `X-LeadFlow-Token: <secret>`. Body format: [INTEGRATIONS](INTEGRATIONS.md#freshdesk) |
| Test | Use a sandbox or a filtered view; confirm paging, 429 behaviour and classification on real tickets with the support lead |
| ⚠ Confirm | Placeholder names available on your plan; whether automation webhooks are included in your subscription; the plan's API rate limit; the page limit for `updated_since` listings (documented as 300 pages — load a large backlog in date ranges with historical reconciliation) |

## Leadpages

| | |
| --- | --- |
| Needs | A Leadpages plan that includes webhooks (may be restricted to certain plans — check your subscription) |
| Paths | Account webhook ("form submitted" event): implemented. Leads CSV export: through CSV import. Lead notification emails: through the mailbox connector. **REST API polling: not implemented** — its base URL, authentication and response fields could not be confirmed |
| Configure | Signature header name (blank = URL token only). Secrets: Leadpages webhook secret key; URL token |
| Verification | With a header name and secret: HMAC-SHA256 of the body. Otherwise the long random `?token=` value appended to the webhook address. With neither, deliveries are refused |
| Set up | Copy the webhook address from Source Connections and add it in Leadpages account settings |
| Test | Send a test webhook; record the signature header name and payload keys; update the source; import a CSV export |
| ⚠ Confirm | The signature header name; the payload field names (adjust `src/connectors/loose.ts` if they differ) |

## WordPress, Flamingo and Contact Form 7

Flamingo and Contact Form 7 offer no supported API for reading stored submissions, so each site
needs the companion plugin in `wordpress-plugin/leadflow-connector`.

| | |
| --- | --- |
| Needs | A WordPress administrator to install the plugin; Flamingo and Contact Form 7 installed; WordPress 5.6+ and HTTPS (Application Passwords); PHP 7.4+ |
| Plugin routes | `GET /wp-json/leadflow/v1/submissions` and `GET /wp-json/leadflow/v1/health`. Read-only. Both require a signed-in user holding the capability `leadflow_read_submissions` (anonymous → 401, others → 403) |
| What it returns | Allow-listed form fields only. Never IP addresses, user agents or uploads |
| Optional push | A signed event on each accepted Contact Form 7 submission (`mail_sent` or `mail_failed`) |
| Configure | Site host (https only); whether forms on the site send an email notification (true/false). Secrets: service account username; Application Password; webhook signing secret |

Setup, per site:

1. Install and activate the plugin (upload the `leadflow-connector` folder). Activation creates the
   *LeadFlow Reader* role.
2. Create a user in that role and create an Application Password for it.
3. Optional, in `wp-config.php`: `LEADFLOW_ALLOWED_FIELDS`, `LEADFLOW_WEBHOOK_URL`,
   `LEADFLOW_WEBHOOK_SECRET`.
4. In the application add a *WordPress* source with the site host, username, Application Password
   and the same webhook secret.

| | |
| --- | --- |
| Test | On staging: anonymous request → 401; a subscriber's Application Password → 403; the service account returns submissions. Submit a form and expect one enquiry with Flamingo, push and email events |
| Fault | "Unexpected response — is the plugin active?" means the plugin is off, or a security plugin is blocking the route or the `Authorization` header |
| ⚠ Confirm | The Flamingo message properties and post meta the plugin reads, on your Flamingo and Contact Form 7 versions; that the host does not strip the `Authorization` header |

## Custom webhook

| | |
| --- | --- |
| Needs | A sending system that can compute an HMAC |
| Configure | Original source (which origin to record). Secret: signing secret |
| Send | `POST` JSON (or form-encoded) to `/api/webhooks/{key}` with `X-LeadFlow-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">` and `X-LeadFlow-Delivery: <unique id>` |
| Limits | 256 KB body; 120 requests a minute per source and client address, per instance; timestamp within 5 minutes; a repeated delivery id is acknowledged and ignored |
| Fields | Recognised by conventional names; anything else is discarded |
| Test | Send a signed request and expect HTTP 202. A bad signature gives 401 and a `webhook.rejected` audit entry with the reason |

## Custom REST API

| | |
| --- | --- |
| Needs | Base URL and, if required, a read-only token or API key from the API's owner |
| Configure | Base URL (https); path that lists enquiries (must start with `/`); where the list sits in the response (dot path; blank = the response is the list); optional "changed since" query parameter; authentication `none`, `bearer` or `header`; header name; original source. Secret: token |
| Behaviour | `GET` only. Each record needs a stable id field; records without one are skipped and counted. At most 1,000 records are taken from one response. A response that is not a list, or any HTTP error, marks the source failed |
| Test | *Check now*; check the note for skipped records |

## CSV import

| | |
| --- | --- |
| Needs | A controlled export, for example the Leadpages leads CSV |
| Configure | Original source of the rows |
| Use | Source Connections → the CSV source → *Import CSV* (reviewer or administrator). 3 MB limit |
| Behaviour | Columns are recognised by conventional names. Rows are identified by their id column, or by a hash of the row, so importing the same file twice is safe |
| Test | Import a small synthetic file twice; the second import adds nothing |

## Not sources

Connections used by workflows and agents (REST, MCP, outbound webhook, model providers) are managed
in the Integration Centre, not here — see [INTEGRATIONS](INTEGRATIONS.md#integration-centre).
