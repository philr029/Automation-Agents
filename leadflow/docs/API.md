# HTTP interface

LeadFlow is a server-rendered application. Pages and forms are not a public API: forms post to server
actions that check the session and permission on every call. The routes below are the only HTTP
endpoints. There is no endpoint that returns enquiry data without a signed-in session.

| Route | Method | Who may call | Purpose |
| --- | --- | --- | --- |
| `/api/auth/login` | GET | Anyone | Starts Entra ID sign-in (authorisation code flow with PKCE) |
| `/api/auth/callback` | GET | Entra redirect | Completes sign-in, maps app roles, sets the session cookie |
| `/api/auth/logout` | POST | Signed-in user | Ends the session |
| `/api/export/enquiries` | GET | Session with **export** permission | CSV of the filtered enquiry list; the export is audited |
| `/api/reports/{id}/csv` | GET | Session with **export** permission | CSV of one daily report |
| `/api/health` | GET | Anyone | `{ ok: true }` when the database answers, otherwise 503. No other detail |
| `/api/internal/tick` | POST | Scheduler holding `WORKER_SECRET` | Runs due schedules and queued jobs |
| `/api/webhooks/{key}` | POST | A configured source | Receives one submission from a source |
| `/api/workflows/hooks/{key}` | POST | A system holding the workflow's secret | Starts a published production workflow |

Roles with export permission: department manager, auditor, system administrator.

## `/api/internal/tick`

`Authorization: Bearer <WORKER_SECRET>`. The secret must be at least 24 characters or every call is
refused. Compared in constant time. Returns a summary of what ran. Not rate limited (backlog item 11);
keep it reachable only from the platform scheduler.

Limited to 12 requests a minute per client address (429 with `Retry-After` beyond that).

## `/api/webhooks/{key}`

`{key}` is the source's key from the Lead Sources page. Limits: 120 requests a minute per source and
caller address, 256 KB body. Authentication depends on the source kind and is described, with its
vendor reference, in INTEGRATIONS.md:

- LeadFlow WordPress connector and custom webhooks: `X-LeadFlow-Signature: t=<unix>,v1=<hex>`, an
  HMAC-SHA256 of `<t>.<raw body>` with the source's secret, plus `X-LeadFlow-Delivery` (a unique id
  used to reject replays). Signatures older than the tolerance are refused.
- Freshdesk automation webhook: shared secret in `X-LeadFlow-Token`.

A request that fails authentication gets 401 and is not stored. An accepted delivery is idempotent:
sending it again does not create a second event.

## `/api/workflows/hooks/{key}`

Same signature scheme as above with the workflow's own secret. 60 requests a minute, 256 KB.

## `/api/connect/v1/{handshake,status,reports}`

For PR AI WordPress plugins. Signed per site (key id, timestamp, nonce, HMAC-SHA256); no session.
120 requests a minute per key and address; 64 KiB body limit; errors do not say why. Full contract:
`docs/openapi/connect-v1.yaml`.

## Exports (signed-in users)

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /api/export/enquiries` | `export` | Same filters as All Enquiries; limited to the caller's departments; 5,000 rows |
| `GET /api/export/executive?days=7\|30\|90\|365` | `export` | The executive report, with incomplete-data notes and assumptions as rows |
| `GET /api/export/audit?q=&actor=` | `audit` | Audit entries, newest first, 20,000 rows |
| `GET /api/reports/{id}/csv` | `export` | Refused (403) for people limited to a department |

Each returns 401 without a session and 403 without the permission, and writes an audit entry.

## Errors

JSON `{ "error": "<short reason>" }` with 401, 403, 404, 413 or 429 (`Retry-After` is set). Error
bodies never include stack traces, secrets or customer data.
