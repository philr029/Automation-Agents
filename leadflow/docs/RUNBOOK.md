# Runbook

For whoever operates LeadFlow day to day. New pages (SLA, notifications, schedules, journey) show UK time; tables headed "UTC" show UTC.

Start each day at the **Notification Centre**: acknowledge what you are dealing with (this silences repeats for the cooldown period), then the **SLA Monitoring** list of breached and at-risk enquiries.

## Daily checks (5 minutes)

1. **Overview** — read the banners. A red banner means a source is failing and figures are incomplete.
2. **Monitoring** — every enabled connection should be *healthy* with a recent "last success". "Worker last finished a job" should be within a few minutes.
3. **Review Queue** — approve or reject pending actions; look at *Failed* and *Outcome unknown*.
4. **Daily Reports** — yesterday's report exists and is marked *Complete* and *Emailed*.

## Alerts and what to do

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Source *failed*, authentication *failed* | Expired or revoked credential (API key, application password, certificate, role assignment) | Renew at the vendor; enter the new value under Source Connections → Configure; *Check now*. Nothing is lost: the checkpoint did not move. |
| Source *degraded*, throttling shown | Vendor rate limit | No action; it backs off and resumes. If frequent, raise the polling interval. |
| Source *failed*, "returned a non-JSON response" / 5xx | Vendor outage or a changed URL | Check the vendor's status page; verify the configured host. |
| WordPress source: "Unexpected response — is the plugin active?" | Plugin deactivated, or a security plugin blocking the REST route / Authorization header | Check the plugin and `/wp-json/leadflow/v1/health` with the service account. |
| "overdue" under Schedule | The scheduler is not running | See *Worker not running*. |
| Many enquiries *Source unavailable* | Dynamics connection failing or stale | Fix the Dynamics source. Statuses correct themselves on the next cycle. Do **not** treat these as missing leads. |
| Sudden rise in *Missing Dynamics record* | A form-to-CRM automation has stopped | Compare by original source on the Overview; raise with the owner of that automation; use the review queue to recover the leads. |
| Sudden rise in *Requires manual review* | New form or email layout | Add or adjust an email template / keywords; reclassify the affected enquiries. |
| Webhook deliveries rejected (Audit Logs: `webhook.rejected`) | Secret mismatch, clock skew over 5 minutes, or probing | Check the reason in the audit entry; re-enter the secret on both sides. |
| Daily report *Email failed* | Sender mailbox permission or address | Check `reports.senderMailbox` and the Exchange role assignment; *Generate* again with "Also email it". |
| Audit integrity check FAILED | The log was altered outside the application | Treat as a security incident: preserve the database, inform the security team. |
| Action *Outcome unknown* | The request to Dynamics was sent but no response was recorded | Look for the record in Dynamics. If it exists, reject/leave the action and resolve the enquiry. Only if it does not exist, tick the confirmation and *Send again*. |

## Emergency stop

Automation Rules → **Emergency stop → Turn on**. Effective immediately: no rule proposes anything and
nothing executes. Monitoring, reconciliation and reporting continue. Release it the same way. To
block Dynamics writes at infrastructure level as well, set `DYNAMICS_WRITE_ENABLED=false` and restart.

## Worker not running

1. `GET /api/health` should return `{"ok":true}`.
2. Monitoring → Background jobs: are jobs stuck *queued*?
3. In-process mode: confirm one instance is running with Always On; restart it.
4. Timer mode: check the timer's run history and that its bearer token equals `WORKER_SECRET` (a wrong token returns 401).
5. Jobs left *running* by a crashed worker are re-queued automatically after a few minutes.

## Recovering missed data

Lead Reconciliation → **Historical reconciliation**, choose the dates, *Queue*. Each source is
re-read for that window; records already held are skipped, so this is safe to repeat. For Leadpages,
import the leads CSV export for the period (Source Connections → CSV import).

## Routine changes

| Change | Where |
| --- | --- |
| Add / remove a user | Entra ID → Enterprise applications → LeadFlow → Users and groups |
| New website or form | Source Connections → add a WordPress source (install the plugin on that site first) |
| New notification email layout | Administration → Settings → `emailTemplates` |
| Department owners, integration-user ids | Administration → Settings → `crm` |
| Report recipients / time | Administration → Settings → `reports` |
| Thresholds and allowances | Administration → Settings → `matching` (see RECONCILIATION-RULES) |
| Retention periods | Administration → Settings → `retention` |

## Secret rotation

| Secret | Steps |
| --- | --- |
| Connector credentials | Issue the new one at the vendor → Source Connections → Configure → enter → *Check now* → revoke the old one |
| Entra certificate | Upload the new certificate → update Key Vault → restart → remove the old certificate |
| `SESSION_SECRET` | Update in Key Vault → restart. Everyone signs in again. |
| `WORKER_SECRET` | Update Key Vault and the timer together → restart |
| `LEADFLOW_ENCRYPTION_KEY` | Stored connector secrets can no longer be read: update the key, restart, re-enter each source's secrets. Plan this for a quiet period. |

## Data subject requests

- **Access:** All Enquiries → search the email address → export CSV. Dynamics remains the primary record.
- **Erasure:** after erasing in the source systems and Dynamics, delete the person's enquiries from
  LeadFlow with a controlled database operation on `enquiries`, `source_events`, `event_refs` and
  `actions` for those enquiry ids, and record the request reference. (There is deliberately no
  delete button in the UI.) The Dynamics snapshot rows expire on their own within the retention period.

## Backup and restore

Rely on Azure Database for PostgreSQL automated backups (point-in-time restore). After a restore,
run a historical reconciliation from the restore point to now. Test a restore before go-live and
yearly thereafter.

## Alerts and what to do

| Alert | First check |
| --- | --- |
| SLA breached / at risk | Open the enquiry: the Service level card says which step is outstanding. If Dynamics was unavailable the state is "Cannot be measured", not a breach |
| Source connection failing | Lead Sources → the error. Figures for that source are incomplete until it recovers; the Command Centre says so. Do not widen permissions or disable checks to recover it |
| Background job failed | Monitoring → job queue → error. Retry after fixing the cause |
| Approved action failed | Approval Centre → Failed. If "Outcome unknown", check Dynamics before sending again |
| Approval expired | Approval Centre → Expired → Reopen for review if still needed |

## Emergency stop

Automation → Emergency stop. Blocks every Dynamics write immediately; synchronisation, reconciliation,
SLA checks and alerts keep running. Any automation administrator can engage it. Releasing it needs a
system administrator and is audited.
