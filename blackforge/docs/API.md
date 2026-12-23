# API

The browser calls `/api/bf/...` on the web app, which forwards to `/v1/...` here. Every route needs a session with a second factor, apart from `/healthz`, accepting an invitation, and the signed upload and download links.

- Lists take `limit`, `offset`, `q` and field filters, and return `{ items, total }`.
- Errors return `{ "detail": "..." }` in words meant for people. 401 means sign in again, 403 not allowed, 409 conflict, 413 too large, 422 invalid input, 429 slow down.
- `POST /v1/ai/chat` streams server-sent events: `start`, `text`, `error`, `done`.

<!-- generated below by scripts/reference.py -->

### ai

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/ai/chat` | Chat |
| `GET` | `/v1/ai/conversations` | Conversations |
| `GET` | `/v1/ai/conversations/{id}` | Conversation |
| `DELETE` | `/v1/ai/conversations/{id}` | Forget |
| `PUT` | `/v1/ai/policy` | Set Policy |
| `POST` | `/v1/ai/preview` | Preview |
| `GET` | `/v1/ai/status` | Status |

### alerts

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/alerts` | List Alerts |
| `GET` | `/v1/alerts/{id}` | Get Alerts |
| `PATCH` | `/v1/alerts/{id}` | Update Alerts |
| `DELETE` | `/v1/alerts/{id}` | Delete Alerts |
| `POST` | `/v1/alerts/{id}/escalate` | Escalate |

### assets

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/assets` | List Assets |
| `POST` | `/v1/assets` | Create Assets |
| `GET` | `/v1/assets/{id}` | Get Assets |
| `PATCH` | `/v1/assets/{id}` | Update Assets |
| `DELETE` | `/v1/assets/{id}` | Delete Assets |

### attack-coverage

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/attack-coverage` | List Attack Coverage |
| `POST` | `/v1/attack-coverage` | Create Attack Coverage |
| `GET` | `/v1/attack-coverage/{id}` | Get Attack Coverage |
| `PATCH` | `/v1/attack-coverage/{id}` | Update Attack Coverage |
| `DELETE` | `/v1/attack-coverage/{id}` | Delete Attack Coverage |

### audit

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/audit` | Audit |
| `GET` | `/v1/audit/verify` | Verify Audit |

### authorisations

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/authorisations` | List Authorisations |
| `POST` | `/v1/authorisations` | Create Authorisations |
| `GET` | `/v1/authorisations/{id}` | Get Authorisations |
| `PATCH` | `/v1/authorisations/{id}` | Update Authorisations |
| `DELETE` | `/v1/authorisations/{id}` | Delete Authorisations |

### automation

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/automation/catalogue` | Catalogue |

### captures

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/captures` | Add Capture |
| `GET` | `/v1/captures` | List Captures |
| `GET` | `/v1/captures/{id}` | Get Captures |
| `PATCH` | `/v1/captures/{id}` | Update Captures |
| `DELETE` | `/v1/captures/{id}` | Delete Captures |
| `POST` | `/v1/captures/{id}/evidence` | Capture Evidence |

### cases

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/cases` | List Cases |
| `POST` | `/v1/cases` | Create Cases |
| `GET` | `/v1/cases/{id}` | Get Cases |
| `PATCH` | `/v1/cases/{id}` | Update Cases |
| `DELETE` | `/v1/cases/{id}` | Delete Cases |

### certifications

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/certifications` | List Certifications |
| `POST` | `/v1/certifications` | Create Certifications |
| `GET` | `/v1/certifications/{id}` | Get Certifications |
| `PATCH` | `/v1/certifications/{id}` | Update Certifications |
| `DELETE` | `/v1/certifications/{id}` | Delete Certifications |

### checklist

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/checklist` | List Checklist Items |
| `POST` | `/v1/checklist` | Create Checklist Items |
| `GET` | `/v1/checklist/{id}` | Get Checklist Items |
| `PATCH` | `/v1/checklist/{id}` | Update Checklist Items |
| `DELETE` | `/v1/checklist/{id}` | Delete Checklist Items |

### checklist-templates

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/checklist-templates` | Checklist Templates |

### clients

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/clients` | List Clients |
| `POST` | `/v1/clients` | Create Clients |
| `GET` | `/v1/clients/{id}` | Get Clients |
| `PATCH` | `/v1/clients/{id}` | Update Clients |
| `DELETE` | `/v1/clients/{id}` | Delete Clients |

### cvss

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/cvss` | Cvss |

### dashboard

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/dashboard` | Dashboard |
| `PUT` | `/v1/dashboard/layout` | Save Layout |
| `DELETE` | `/v1/dashboard/layout` | Reset Layout |

### demo

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/demo` | Add Demo |
| `DELETE` | `/v1/demo` | Drop Demo |

### engagements

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/engagements` | List Engagements |
| `POST` | `/v1/engagements` | Create Engagements |
| `GET` | `/v1/engagements/{id}` | Get Engagements |
| `PATCH` | `/v1/engagements/{id}` | Update Engagements |
| `DELETE` | `/v1/engagements/{id}` | Delete Engagements |
| `POST` | `/v1/engagements/{id}/checklist` | Add Checklist |
| `POST` | `/v1/engagements/{id}/findings/import` | Brings findings from an existing report into an engagement. The browser maps the CSV or JSON columns first. |

### entity-map

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/entity-map` | Accounts, addresses and hosts that alerts have in common. |

### evidence

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/evidence` | Add Evidence |
| `GET` | `/v1/evidence` | List Evidence |
| `GET` | `/v1/evidence/{id}` | Get Evidence |
| `PATCH` | `/v1/evidence/{id}` | Update Evidence |
| `GET` | `/v1/evidence/{id}/custody` | Custody |
| `POST` | `/v1/evidence/{id}/custody` | Add Custody |
| `POST` | `/v1/evidence/{id}/dispose` | Deletes the stored file but keeps the record, its hash and its custody history. |
| `GET` | `/v1/evidence/{id}/links` | Links |
| `POST` | `/v1/evidence/{id}/verify` | Verify |

### evidence-links

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/evidence-links` | List Evidence Links |
| `POST` | `/v1/evidence-links` | Create Evidence Links |
| `GET` | `/v1/evidence-links/{id}` | Get Evidence Links |
| `PATCH` | `/v1/evidence-links/{id}` | Update Evidence Links |
| `DELETE` | `/v1/evidence-links/{id}` | Delete Evidence Links |

### external-progress

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/external-progress` | List External Progress |
| `POST` | `/v1/external-progress` | Create External Progress |
| `GET` | `/v1/external-progress/{id}` | Get External Progress |
| `PATCH` | `/v1/external-progress/{id}` | Update External Progress |
| `DELETE` | `/v1/external-progress/{id}` | Delete External Progress |

### files

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/files` | Files |
| `GET` | `/v1/files/download` | Download |
| `POST` | `/v1/files/tickets` | Ticket |
| `PUT` | `/v1/files/upload` | Authorised by the ticket alone, so the browser never needs a session token on this origin. |
| `DELETE` | `/v1/files/{id}` | Delete File |
| `POST` | `/v1/files/{id}/link` | Link |

### findings

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/findings` | List Findings |
| `POST` | `/v1/findings` | Create Findings |
| `GET` | `/v1/findings/{id}` | Get Findings |
| `PATCH` | `/v1/findings/{id}` | Update Findings |
| `DELETE` | `/v1/findings/{id}` | Delete Findings |

### incident-events

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/incident-events` | List Incident Events |
| `POST` | `/v1/incident-events` | Create Incident Events |
| `GET` | `/v1/incident-events/{id}` | Get Incident Events |
| `PATCH` | `/v1/incident-events/{id}` | Update Incident Events |
| `DELETE` | `/v1/incident-events/{id}` | Delete Incident Events |

### incidents

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/incidents` | List Incidents |
| `POST` | `/v1/incidents` | Create Incidents |
| `GET` | `/v1/incidents/{id}` | Get Incidents |
| `PATCH` | `/v1/incidents/{id}` | Update Incidents |
| `DELETE` | `/v1/incidents/{id}` | Delete Incidents |

### integrations

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/integrations` | Integrations |
| `POST` | `/v1/integrations/check` | Check Now |

### intel

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/intel/advisories` | Advisories |
| `GET` | `/v1/intel/advisories/{id}` | Advisory |
| `GET` | `/v1/intel/attack` | Attack |
| `GET` | `/v1/intel/attack/{id}` | Technique |
| `GET` | `/v1/intel/feeds` | Feeds |
| `PUT` | `/v1/intel/feeds/{source}` | Set Feed |
| `POST` | `/v1/intel/feeds/{source}/refresh` | Refresh Feed |
| `GET` | `/v1/intel/vendors` | Vendors |

### invitations

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/invitations` | Invitations |
| `POST` | `/v1/invitations` | Invite |
| `DELETE` | `/v1/invitations/{id}` | Revoke Invite |

### jobs

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/jobs` | Jobs |
| `POST` | `/v1/jobs/{id}/cancel` | Cancel |
| `POST` | `/v1/jobs/{id}/retry` | Retry |

### kb

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/kb/articles` | List Kb Articles |
| `POST` | `/v1/kb/articles` | Create Kb Articles |
| `GET` | `/v1/kb/articles/{id}` | Get Kb Articles |
| `PATCH` | `/v1/kb/articles/{id}` | Update Kb Articles |
| `DELETE` | `/v1/kb/articles/{id}` | Delete Kb Articles |
| `GET` | `/v1/kb/articles/{id}/context` | Kb Context |
| `GET` | `/v1/kb/articles/{id}/versions/{version}` | Kb Version |
| `GET` | `/v1/kb/export` | Kb Export |
| `GET` | `/v1/kb/folders` | List Kb Folders |
| `POST` | `/v1/kb/folders` | Create Kb Folders |
| `GET` | `/v1/kb/folders/{id}` | Get Kb Folders |
| `PATCH` | `/v1/kb/folders/{id}` | Update Kb Folders |
| `DELETE` | `/v1/kb/folders/{id}` | Delete Kb Folders |
| `POST` | `/v1/kb/import` | Kb Import |
| `GET` | `/v1/kb/search` | Kb Search |

### learn

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/learn/flashcards/due` | Due |
| `POST` | `/v1/learn/flashcards/{id}/review` | Review |
| `GET` | `/v1/learn/lab-attempts/{id}` | Attempt |
| `GET` | `/v1/learn/labs` | Labs |
| `GET` | `/v1/learn/labs/{slug}` | Lab |
| `GET` | `/v1/learn/labs/{slug}/hints/{task}` | Hint |
| `POST` | `/v1/learn/labs/{slug}/submit` | Submit |
| `GET` | `/v1/learn/paths` | Paths |
| `GET` | `/v1/learn/paths/{path}/lessons/{slug}` | Lesson |
| `POST` | `/v1/learn/paths/{path}/lessons/{slug}/complete` | Complete |
| `PUT` | `/v1/learn/paths/{path}/lessons/{slug}/notes` | Notes |
| `GET` | `/v1/learn/paths/{slug}` | Path |
| `POST` | `/v1/learn/questions/{id}/answer` | Answer |
| `GET` | `/v1/learn/summary` | Summary |

### learning-goals

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/learning-goals` | List Learning Goals |
| `POST` | `/v1/learning-goals` | Create Learning Goals |
| `GET` | `/v1/learning-goals/{id}` | Get Learning Goals |
| `PATCH` | `/v1/learning-goals/{id}` | Update Learning Goals |
| `DELETE` | `/v1/learning-goals/{id}` | Delete Learning Goals |

### log-events

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/log-events` | Log Events |
| `GET` | `/v1/log-events/timeline` | Timeline |

### log-imports

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/log-imports` | Log Imports |
| `POST` | `/v1/log-imports` | Import Log |
| `GET` | `/v1/log-imports/{id}` | Log Import |
| `DELETE` | `/v1/log-imports/{id}` | Delete Import |

### me

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/me` | Me |
| `PATCH` | `/v1/me` | Update Me |
| `POST` | `/v1/me/delete` | Delete Me |
| `GET` | `/v1/me/export` | Everything this account can read, as one JSON document. Files are listed, not embedded. |
| `GET` | `/v1/me/sessions` | Sessions |
| `DELETE` | `/v1/me/sessions/{id}` | Revoke Session |

### members

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/members` | Members |
| `PATCH` | `/v1/members/{id}` | Set Role |
| `DELETE` | `/v1/members/{id}` | Remove Member |

### microsoft

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/microsoft/import` | Parses exports the user already has. Nothing contacts Microsoft. |
| `GET` | `/v1/microsoft/permissions` | Permissions |
| `GET` | `/v1/microsoft/snapshots` | Snapshots |
| `GET` | `/v1/microsoft/snapshots/{id}` | Snapshot |
| `DELETE` | `/v1/microsoft/snapshots/{id}` | Drop Snapshot |
| `POST` | `/v1/microsoft/snapshots/{id}/findings` | To Finding |
| `POST` | `/v1/microsoft/synthetic` | Synthetic |

### notes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/notes` | List Notes |
| `POST` | `/v1/notes` | Create Notes |
| `GET` | `/v1/notes/{id}` | Get Notes |
| `PATCH` | `/v1/notes/{id}` | Update Notes |
| `DELETE` | `/v1/notes/{id}` | Delete Notes |

### notifications

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/notifications` | Notifications |
| `POST` | `/v1/notifications/read` | Read |

### organisation

| Method | Path | Purpose |
| --- | --- | --- |
| `PATCH` | `/v1/organisation` | Rename |

### projects

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/projects` | List Projects |
| `POST` | `/v1/projects` | Create Projects |
| `GET` | `/v1/projects/{id}` | Get Projects |
| `PATCH` | `/v1/projects/{id}` | Update Projects |
| `DELETE` | `/v1/projects/{id}` | Delete Projects |

### public

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/public/invitations/accept` | The only unauthenticated write. The token is single use, checked by hash, and claimed before the account exists. |

### reports

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/reports` | Reports |
| `POST` | `/v1/reports` | Create Report |
| `GET` | `/v1/reports/preview` | The same content as structured data, for the on-screen and print views. |
| `GET` | `/v1/reports/templates` | Templates |
| `DELETE` | `/v1/reports/{id}` | Delete Report |

### retests

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/retests` | List Retests |
| `POST` | `/v1/retests` | Create Retests |
| `GET` | `/v1/retests/{id}` | Get Retests |
| `PATCH` | `/v1/retests/{id}` | Update Retests |
| `DELETE` | `/v1/retests/{id}` | Delete Retests |

### risks

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/risks` | List Risks |
| `POST` | `/v1/risks` | Create Risks |
| `GET` | `/v1/risks/{id}` | Get Risks |
| `PATCH` | `/v1/risks/{id}` | Update Risks |
| `DELETE` | `/v1/risks/{id}` | Delete Risks |

### rules

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/rules` | Rules |

### saved-advisories

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/saved-advisories` | List Saved Advisories |
| `POST` | `/v1/saved-advisories` | Create Saved Advisories |
| `GET` | `/v1/saved-advisories/{id}` | Get Saved Advisories |
| `PATCH` | `/v1/saved-advisories/{id}` | Update Saved Advisories |
| `DELETE` | `/v1/saved-advisories/{id}` | Delete Saved Advisories |

### schedules

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/schedules` | Schedules |
| `POST` | `/v1/schedules` | Add Schedule |
| `PUT` | `/v1/schedules/{id}` | Edit Schedule |
| `DELETE` | `/v1/schedules/{id}` | Drop Schedule |
| `POST` | `/v1/schedules/{id}/run` | Run Now |

### search

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/search` | Search |

### service

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Healthz |

### software

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/software` | List Software Inventory |
| `POST` | `/v1/software` | Create Software Inventory |
| `GET` | `/v1/software/{id}` | Get Software Inventory |
| `PATCH` | `/v1/software/{id}` | Update Software Inventory |
| `DELETE` | `/v1/software/{id}` | Delete Software Inventory |

### study-sessions

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/study-sessions` | List Study Sessions |
| `POST` | `/v1/study-sessions` | Create Study Sessions |
| `GET` | `/v1/study-sessions/{id}` | Get Study Sessions |
| `PATCH` | `/v1/study-sessions/{id}` | Update Study Sessions |
| `DELETE` | `/v1/study-sessions/{id}` | Delete Study Sessions |

### tasks

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/tasks` | List Tasks |
| `POST` | `/v1/tasks` | Create Tasks |
| `GET` | `/v1/tasks/{id}` | Get Tasks |
| `PATCH` | `/v1/tasks/{id}` | Update Tasks |
| `DELETE` | `/v1/tasks/{id}` | Delete Tasks |

### tools

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/tools` | Tools |
| `PUT` | `/v1/tools/favourites/{slug}` | Fav |
| `DELETE` | `/v1/tools/favourites/{slug}` | Unfav |
| `DELETE` | `/v1/tools/history` | Clear History |
| `POST` | `/v1/tools/used` | Used |

### usage

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/usage` | Usage |

### watchlist

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/watchlist` | List Watchlist Items |
| `POST` | `/v1/watchlist` | Create Watchlist Items |
| `GET` | `/v1/watchlist/{id}` | Get Watchlist Items |
| `PATCH` | `/v1/watchlist/{id}` | Update Watchlist Items |
| `DELETE` | `/v1/watchlist/{id}` | Delete Watchlist Items |

### workflows

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/workflows` | Workflows |
| `POST` | `/v1/workflows` | Add Workflow |
| `PUT` | `/v1/workflows/{id}` | Edit Workflow |
| `DELETE` | `/v1/workflows/{id}` | Drop Workflow |
| `GET` | `/v1/workflows/{id}/runs` | Workflow Runs |
| `POST` | `/v1/workflows/{id}/test` | Evaluates the conditions against sample values. Actions are described, never performed. |
