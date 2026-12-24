# Integrations

For each platform: what LeadFlow does, what was verified against official documentation, the
permissions needed and how to set it up.

**Verification status.** Microsoft facts were checked against Microsoft Learn. Freshdesk, WordPress,
Contact Form 7, Flamingo and Leadpages facts were taken from the vendors' published documentation and
plugin source as returned by search during the build; the vendor sites themselves could not be opened
from the build environment. **No connector has been run against a live system** because no
credentials or test tenants were available. Treat every "live" connector as untested code until the
steps in [TESTING](TESTING.md#testing-against-real-systems) are complete. Items marked ⚠ must be
confirmed during that testing.

## Summary

| Platform | Method | Direction | Status |
| --- | --- | --- | --- |
| Dynamics 365 | Dataverse Web API v9.2, application user | Read; create lead/task behind approval and gates | Written, untested live |
| Microsoft 365 mailbox | Microsoft Graph delta query | Read only; send report | Written, untested live |
| Freshdesk | REST API v2 polling + optional automation-rule webhook | Read only | Written, untested live |
| WordPress / Flamingo / CF7 | Companion plugin (read-only REST route + optional signed push) | Read only | Written, untested live |
| Leadpages | Webhook, CSV export import, notification emails | Receive only | Webhook written, untested live; REST polling **not implemented** |
| Custom systems | Signed webhook | Receive only | Built and tested |
| CSV | Authenticated upload | Import | Built and tested |

---

## Microsoft Dynamics 365 (Dataverse)

**Authentication.** OAuth 2.0 client credentials via MSAL; scope `{environment URL}/.default`. The app
registration is added to the environment as an *application user* and given a custom security role.

**Calls made** (all under `{environment}/api/data/v9.2/`):

| Purpose | Request |
| --- | --- |
| Column metadata | `GET EntityDefinitions(LogicalName='lead')/Attributes?$select=LogicalName` (also contact, account, task) |
| Leads | `GET leads?$select=…&$filter=createdon ge {since}` |
| Tasks | `GET tasks?$select=…&$filter=createdon ge {since}` |
| Contacts / accounts | `GET contacts?$filter=emailaddress1 eq '…' or …` — only for emails present in enquiries |
| Owners | `GET systemusers?$select=systemuserid,fullname,isdisabled,…`, `GET teams?$select=teamid,name` |
| Create lead (gated) | `POST leads` with header `MSCRM.SuppressDuplicateDetection: false` |
| Create task (gated) | `POST tasks` with `regardingobjectid_lead_task@odata.bind` (or contact/account) and `ownerid@odata.bind` |

Paging follows `@odata.nextLink` with `Prefer: odata.maxpagesize`. HTTP 429 and its `Retry-After`
header are honoured (service protection limits). Lookups are read as `_ownerid_value`,
`_regardingobjectid_value` with the `Microsoft.Dynamics.CRM.lookuplogicalname` annotation.

**Inspect real metadata first.** Administration → *Inspect metadata* lists the environment's actual
columns and flags any that LeadFlow reads but the environment lacks. If the organisation stores the
website submission id on the lead, enter that column's logical name as `crm.sourceIdField`; the
connector confirms the column exists before querying it and matching then uses the exact identifier.

**Security role (custom):** Read — Lead, Contact, Account, Task (Activity), User, Team. Create +
Append/Append To — Lead, Task, only when approved writes are being introduced. Nothing else.

**Setup**
1. Register an application in Entra ID (single tenant). Add a certificate.
2. Power Platform admin centre → environment → Settings → Users + permissions → Application users → add the app, assign the custom role.
3. In LeadFlow: Source Connections → add *Dynamics 365 (Dataverse)*, mode Live, Environment URL.
4. Administration → Inspect metadata. Then Monitoring → Check now.

⚠ Confirm in the sandbox: column names for any customised lead form; the task `category` column usage;
the option-set values used for lead and task state in your environment.

## Microsoft 365 mailbox (Microsoft Graph)

**What it does.** Reads new messages in the configured folders of one approved (shared) mailbox with
`GET /users/{mailbox}/mailFolders/{folder}/messages/delta`, selecting only the fields needed. Uses
`Prefer: IdType="ImmutableId"` so ids survive folder moves, and stores the delta link as the
checkpoint. An expired delta token causes a fresh windowed sync, never a silent skip. Messages are
matched against *email templates* (Administration → settings → `emailTemplates`); anything that
matches no template is ignored and not stored. The notification email is recorded as a **channel**;
the enquiry's original source stays the form, landing page or ticket it reports.

It never moves, deletes or marks messages. There is no setting to enable that; if it is ever
required it must be added deliberately, with authorisation.

**Permissions.** Application `Mail.Read`, restricted to the mailbox with **Exchange Online RBAC for
Applications**:

```powershell
New-ServicePrincipal -AppId <app id> -ObjectId <enterprise app object id> -DisplayName "LeadFlow"
New-ManagementScope -Name "LeadFlow mailboxes" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'enquiries@yourdomain'"
New-ManagementRoleAssignment -App <object id> -Role "Application Mail.Read" -CustomResourceScope "LeadFlow mailboxes"
Test-ServicePrincipalAuthorization -Identity <object id> -Resource enquiries@yourdomain
```

Do **not** also grant `Mail.Read` as an Entra API permission — that grant is tenant-wide and would
defeat the scope. For daily reports add `Application Mail.Send` scoped the same way to the sender
mailbox (`POST /users/{sender}/sendMail`).

**Change notifications** (push) are not used: Graph mail subscriptions expire after at most 10,080
minutes and need renewal and a validation endpoint. Polling the delta endpoint every few minutes is
simpler and loses nothing. It can be added later behind the same connector.

⚠ Confirm: the notification email formats used by your forms and adjust the templates; folder ids.

## Freshdesk

**What it does.** Polls `GET https://{domain}.freshdesk.com/api/v2/tickets?updated_since=…&include=requester,description&per_page=100&page=N`
with Basic authentication (`apikey:X`). Rate-limit responses (429 + `Retry-After`) are honoured and
shown on the Monitoring page. Captured: ticket id, subject, description text, requester name / email /
phone, status, priority, source, group, agent, type, tags, created and updated times, and only the
custom fields named in the allow-list.

**Not every ticket is a lead.** Each ticket is classified (new sales enquiry, existing customer
enquiry, support request, complaint, administrative request, spam, or requires manual review) from
its type, tags and wording, with the reasons recorded. Only sales categories are reconciled against
Dynamics; the rest are reported as "Not a sales lead". Uncertain tickets go to manual review.

**Optional webhook.** A Freshdesk automation rule ("Trigger webhook") can POST to
`/api/webhooks/{key}`. Freshdesk does not sign these requests, so add a custom header
`X-LeadFlow-Token: <secret>` and use this JSON body:

```json
{ "ticket_id": "{{ticket.id}}", "subject": "{{ticket.subject}}", "description": "{{ticket.description_text}}",
  "requester_name": "{{ticket.requester.name}}", "requester_email": "{{ticket.requester.email}}",
  "requester_phone": "{{ticket.requester.phone}}", "type": "{{ticket.ticket_type}}", "tags": "{{ticket.tags}}" }
```

**Setup.** Create a dedicated agent with the least role that can view tickets; copy its API key; add
the source with the domain and key.

⚠ Confirm: placeholder names available on your plan; whether automation webhooks are included in
your subscription; the plan's API rate limit; the page limit for `updated_since` listings (documented
as 300 pages — a very large backlog should be loaded in date ranges using historical reconciliation).

## WordPress, Contact Form 7 and Flamingo

**Finding.** Flamingo registers its post types with `show_in_rest = false`, and Contact Form 7's REST
namespace (`contact-form-7/v1`) has no route that returns stored submissions. There is therefore no
supported API for reading submissions, and they must not be made public.

**Approach.** A small companion plugin, `wordpress-plugin/leadflow-connector`, adds:

- `GET /wp-json/leadflow/v1/submissions?after=&before=&page=&per_page=` — Flamingo inbound messages, read-only
- `GET /wp-json/leadflow/v1/health`

Both require an authenticated user holding the dedicated capability `leadflow_read_submissions`
(anonymous → 401, other users → 403). The plugin creates a "LeadFlow Reader" role with only that
capability. LeadFlow authenticates with a WordPress **Application Password** (WordPress 5.6+, HTTPS
required). The plugin returns allow-listed form fields only, never IP addresses, user agents or
uploads, and never exposes the database.

Optionally the plugin pushes a signed event on `wpcf7_submit` for accepted submissions (`mail_sent`
or `mail_failed`), giving near-real-time capture and visibility of failed notification emails.
Contact Form 7 passes the same posted-data hash to Flamingo, so the pushed event and the stored
message are recognised as one submission.

Captured: website, form title, submission id and hash, submitted time, sender name and email, form
fields, page URL, submission status, spam flag, consent values.

**Setup (per site)**
1. Install and activate the plugin (upload the `leadflow-connector` folder).
2. Create a user in the *LeadFlow Reader* role; create an Application Password for it.
3. Optional, in `wp-config.php`: `LEADFLOW_ALLOWED_FIELDS`, `LEADFLOW_WEBHOOK_URL`, `LEADFLOW_WEBHOOK_SECRET`.
4. In LeadFlow add a *WordPress* source: site host, username, application password, and the same webhook secret.

⚠ The plugin passes a PHP syntax check but has **not been run on a WordPress site**. Confirm on a
staging site with your Flamingo and Contact Form 7 versions: the Flamingo message properties
(`fields`, `from_email`, `from_name`, `subject`, `channel`, `meta`) and post meta (`_hash`,
`_submission_status`, `_consent`) read by the plugin; that security plugins or the host do not strip
the `Authorization` header.

## Leadpages

| Path | Status |
| --- | --- |
| Account webhooks ("form submitted" event) | Implemented. Add the LeadFlow webhook URL in Leadpages account settings. |
| Leads CSV export | Implemented through CSV import. Use for back-fill and as the audit of record. |
| Lead notification emails | Implemented through the mailbox connector (`leadpages-notification` template). |
| REST API polling | **Not implemented.** A form-submissions API is referenced in Leadpages developer material, but its base URL, authentication details and response fields could not be confirmed, and inventing them is not acceptable. |
| Zapier / Make | Possible alternative: have the automation POST to a LeadFlow *custom webhook* source using the LeadFlow signature. |

Webhook verification: if Leadpages is configured with a secret key it signs the body with
HMAC-SHA256. ⚠ The name of the signature header could not be confirmed — send a test delivery, read
the header name, and enter it as *Signature header name* with the secret. Until then the endpoint
requires the long random `?token=` value. Fields captured follow conventional names (name, email,
phone, company, message, page/form, UTM parameters, submission id and time); ⚠ confirm against a real
payload and adjust `src/connectors/loose.ts` if Leadpages uses different keys. Webhooks may also be
restricted to certain Leadpages plans — check your subscription.

## Custom webhooks

POST JSON to `/api/webhooks/{key}` with:

```
X-LeadFlow-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" using the source's secret>
X-LeadFlow-Delivery:  <unique id per delivery>
```

Recognised field names include `name` / `first_name` + `last_name`, `email`, `phone`, `company`,
`message`, `form`, `page`, `utm_*`, `id`, `submitted_at`. Unrecognised fields are discarded.

## CSV and Excel import

Source Connections → a CSV source → Import CSV (reviewer role, 3 MB limit). Columns are recognised by
the same conventional names. Rows are identified by their id column, or by a hash of the row, so the
same file can be imported twice safely.

Excel workbooks (`.xlsx`) go through the same button. The reader is part of this application
(`src/connectors/xlsx.ts`, no library): it reads cell values from the first worksheet only, never
evaluates formulas or macros, and refuses encrypted files, ZIP64 archives, more than 2,000 archive
entries or more than 40 MB once expanded. The format is the published Office Open XML
SpreadsheetML (ECMA-376). It has been tested with workbooks built by the test suite, not with files
saved by Excel itself. `.xls` and `.xlsb` are not supported: save as `.xlsx` or CSV.

## Optional: Azure OpenAI

Disabled unless `ai.enabled` is set **and** `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_DEPLOYMENT` and
`AZURE_OPENAI_API_VERSION` are configured. Calls
`POST {endpoint}/openai/deployments/{deployment}/chat/completions?api-version=…` using the
application identity (or an API key). Use only a resource in the organisation's own tenant and
approved region; Microsoft states that prompts and completions are not used to train foundation
models. ⚠ No API version is assumed by the code — set one your resource supports. See SECURITY.md
for the safeguards.

## Integration Centre

Connections that workflows and agents use (as opposed to lead *sources*, above). Each is created
by an administrator at `/integrations`; secrets are encrypted and write-only.

**Verification status.** Microsoft items were checked against Microsoft Learn during the first
build. The Anthropic integration follows the official SDK's current documentation. The OpenAI,
Gemini and Azure OpenAI request and response formats were **written from memory of the vendors'
documentation, which could not be opened from the build environment** ⚠. None of these has been
called for real. Run the connectivity check and the agent evaluation cases against each service
you intend to use, and correct the mapping in `src/modules/agents/providers.ts` if a vendor's
format differs.

| Kind | What the suite calls | Check performed | Needs |
| --- | --- | --- | --- |
| Microsoft Graph | Existing Graph connector (client credentials) | Obtains an application token for `https://graph.microsoft.com/.default` | Entra app registration, admin consent |
| Dataverse Web API | `{environment}/api/data/v9.2/…` with an application token | `GET …/api/data/v9.2/WhoAmI` | Application user with a least-privilege role; sandbox first |
| OAuth 2.0 | `POST` to the configured token endpoint, `grant_type=client_credentials` | Requests a token | Client id and secret from the API owner |
| REST API | Requests under the configured base URL only; auth none / bearer / header / basic / OAuth 2.0 integration | `GET` the configured health path | Base URL and credential |
| MCP server | Streamable HTTP transport through the official `@modelcontextprotocol/sdk` client; list tools, call tool | Lists tools | Server URL, optional bearer token |
| Outbound webhook | Signed `POST` (same HMAC scheme as inbound) | Configuration only: no request is sent, to avoid triggering the receiver | Destination URL, shared secret |
| Claude | Official `@anthropic-ai/sdk`, Messages API with tool use, adaptive thinking, refusal fallbacks enabled | `models.retrieve` for the configured model | Anthropic API key approved for this data |
| OpenAI ⚠ | `POST https://api.openai.com/v1/chat/completions` with function tools, bearer key | `GET /v1/models/{model}` | API key, model id |
| Azure OpenAI ⚠ | `POST {endpoint}/openai/deployments/{deployment}/chat/completions?api-version=…`, `api-key` header or Entra token for `https://cognitiveservices.azure.com/.default` | Configuration, and token issue when no key is stored; no completion is requested | Azure OpenAI resource and deployment |
| Gemini ⚠ | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, `x-goog-api-key` header | `GET /v1beta/models/{model}` | API key, model id |
| Mock model | Nothing external | Always healthy | Sandbox only |

The deployment's outbound network rules must allow each host you use.

### Custom REST API as a lead source

Source kind `rest_api` polls a JSON endpoint read-only (`GET` only). Configuration: base URL, path,
the JSON path of the list, optional "since" query parameter, field mapping and auth. A response
that is not a list, or any HTTP error, marks the source failed — it is never treated as "no
enquiries". Records without an id are skipped and counted.

## Microsoft Teams alerts (Workflows webhook)

Checked on Microsoft Learn, 16–17 December 2026:

| Fact | Source |
| --- | --- |
| `POST /teams/{id}/channels/{id}/messages` accepts application permission only as `Teamwork.Migrate.All`, which is for migration, not for sending new messages unattended | learn.microsoft.com — Graph API reference, "Send chatMessage in a channel or a chat" |
| Office 365 connectors (incoming webhooks) in Teams are retired | learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using |
| A Workflows flow with the trigger "When a Teams webhook request is received" accepts an HTTPS POST and can post to a channel | learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook |
| The body is `{"type":"message","attachments":[{"contentType":"application/vnd.microsoft.card.adaptive","content":{…Adaptive Card…}}]}`; `Action.OpenUrl` is supported | same pages |

What the code does (`src/modules/notifications`, `teamsPayload` and `sendTeams`): one POST of that
envelope with an Adaptive Card 1.4 holding the alert title, text, severity and an "Open in LeadFlow"
button. The webhook URL is a secret: it is stored encrypted as a connection of kind
`teams_workflow`, must be https and public, is never logged and never appears in an error. Redirects
are not followed. Nothing is read from Teams.

**Not verified**: no flow existed to post to, so the request has only been made against a test double.
Card rendering, the flow template needed and throttling behaviour are unconfirmed. Set-up: create the
flow in Teams (Workflows → "Post to a channel when a webhook request is received"), copy its URL into
Integration Centre → new connection → "Microsoft Teams (Workflows webhook)", choose it on the
Notification Centre and press "Send a test alert".

## Enrichment look-ups

| Look-up | What is called | Default |
| --- | --- | --- |
| Domain classification | Nothing: a built-in list of free-mail and disposable providers | On |
| Mail servers | A DNS MX query for the email domain through the host's resolver (Node `dns.resolveMx`) | Off |
| Website | One HTTPS GET to `https://<email domain>/`, at most three redirects, 5 seconds, 64 KB | Off |

No third-party enrichment service is used and none is implied. An MX record shows a domain accepts
mail; it never shows that a mailbox exists.

## UK bank holidays (administrator-entered)

LeadFlow makes no outbound call for bank holidays. An administrator pastes dates, or the content of
`https://www.gov.uk/bank-holidays.json`. ⚠ The JSON layout the parser expects (top-level division keys
`england-and-wales`, `scotland`, `northern-ireland`, each with an `events` list of `{ title, date }`)
was written from memory: gov.uk was not reachable from the build environment. If the paste is not
understood, the page says how many lines could not be read; plain dates always work.

## Adding a new source

1. Implement `Connector` in `src/connectors/<name>.ts` (throw `ConnectorError` on failure; never return an empty list for a failed call).
2. Register it in `src/connectors/registry.ts` and add the kind to `SOURCE_KINDS`.
3. Add a mock in `src/mock/connectors.ts`, a scenario and a test.
4. Record the verified API facts and their source here.
