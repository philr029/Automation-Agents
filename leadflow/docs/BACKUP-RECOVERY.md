# Backup, recovery and rollback

What state the application holds, what must be backed up, and how to recover from data loss or a
bad release.

**Status — read this first.** Nothing has been deployed
([DEPLOYMENT](DEPLOYMENT.md)). **No backup has been taken, no restore drill has been performed, and
no rollback has been rehearsed.** "Backup restore tested" and "Rollback rehearsed" are open items on
the go-live checklist ([PRODUCTION-READINESS](PRODUCTION-READINESS.md#go-live-checklist)). The
procedures below are outlines derived from the code and the existing documents; they become
trustworthy only once rehearsed in the test environment.

## What state exists

| State | Where | Rebuildable? |
| --- | --- | --- |
| Enquiries, source events, references | PostgreSQL | Partly. Polled sources can be re-read with a historical reconciliation; webhook-only deliveries cannot be re-pulled |
| Reviewer decisions (resolutions, reclassifications, approvals, rejections) | PostgreSQL (`enquiries`, `actions`) | **No** |
| Execution log of actions, including ids created in Dynamics | PostgreSQL (`actions`, `audit_log`) | **No** |
| Audit log (hash chained) | PostgreSQL (`audit_log`) | **No** |
| Source connections, checkpoints, encrypted credentials | PostgreSQL (`sources`) | Configuration can be re-entered; checkpoints are re-established by a re-read |
| Settings, automation rules, emergency stop and write switch | PostgreSQL (`settings`, `automation_rules`) | Re-enterable by hand if recorded elsewhere |
| Stored daily reports | PostgreSQL (`reports`) | Can be regenerated for a date, from whatever data remains |
| Workflows, versions, runs, agents, integrations, test cases, usage records | PostgreSQL (suite tables) | Definitions: no. Built-in agents, templates and test cases are re-seeded at start-up |
| Dynamics snapshot | PostgreSQL (`crm_records`) | Yes — refreshed every cycle |
| Job queue, webhook delivery ids, synchronisation history | PostgreSQL | Yes — operational |
| Platform secrets | Environment variables; in Azure, Key Vault references | Must be kept safe separately |
| Application code and migrations | Container image / build output including `drizzle/` | Rebuilt from source |

The web tier is stateless: **the PostgreSQL database is the only state**
([RISK-REGISTER](RISK-REGISTER.md) item 16). Dynamics 365 and the source systems remain the systems
of record. The embedded development database in `.data/` is for development only and is refused in
production; it is not a backup target.

## What must be backed up

| Item | Method described in the existing documents | Why |
| --- | --- | --- |
| The PostgreSQL database | Azure Database for PostgreSQL automated backups with point-in-time restore | All of the state above |
| `LEADFLOW_ENCRYPTION_KEY` | Key Vault | **Without the same key, the stored connector and integration credentials in a restored database cannot be decrypted.** They would have to be re-entered |
| `SESSION_SECRET`, `WORKER_SECRET`, Entra certificate private key, database URL | Key Vault | Can be re-issued if lost (everyone signs in again; the timer needs the new worker secret), but must not be lost silently |
| Deployment configuration (application settings) | Your infrastructure records | Needed to rebuild the service |
| Previous container image or deployment slot | Registry / platform | Needed for rollback |

Backup retention period, geo-redundancy, Key Vault soft-delete and purge protection, and the
recovery time and recovery point objectives are **not set by the repository** — *to confirm with
your platform team against current Microsoft documentation*, and to agree with the business.

The database holds personal data. Backups hold it too, for as long as they are kept: include the
backup retention period in the DPIA.

## Recovery procedure (outline)

### A. Data corruption or loss in the database

1. Turn on the **emergency stop** (Automation Rules) if the application is still reachable, so
   nothing executes while the data is in doubt.
2. Decide the restore point. Note the time: everything after it will be missing.
3. Perform a point-in-time restore of the database. The exact steps for Azure Database for
   PostgreSQL are *to confirm with your platform team against current Microsoft documentation*.
4. Point the application at the restored database (`DATABASE_URL`) with the **same**
   `LEADFLOW_ENCRYPTION_KEY`, and restart. Migrations run at start-up; a restored database on an
   older schema is brought forward automatically.
5. Sign in. Open **Audit Logs** and confirm the integrity check passes.
6. Monitoring: *Check now* on each source. Checkpoints are those of the restore point, so polled
   sources resume from there.
7. Lead Reconciliation → **Historical reconciliation** from the restore point to now. Records
   already held are skipped, so it is safe to repeat.
8. For sources that only push (Leadpages webhook, custom webhooks, the WordPress plugin's push
   events, Freshdesk automation webhooks), deliveries received after the restore point are gone
   from the application. Recover them from the sending system: import the Leadpages leads CSV for
   the period; WordPress and Freshdesk are also polled, so the historical reconciliation covers
   them; ask the owner of any custom webhook sender to resend.
9. **Check Dynamics for records created after the restore point.** The restored database does not
   know about actions executed after that time. Before releasing the emergency stop, review the
   Review Queue and compare with Dynamics, so that an action already carried out is not approved a
   second time. The pre-write re-check and Dynamics duplicate detection help, but a person should
   confirm.
10. Re-apply any reviewer decisions, settings or rule changes made after the restore point.
11. Release the emergency stop. Record the incident.

### B. Total loss of the service (database intact)

1. Redeploy the image and configuration; supply the secrets from Key Vault.
2. Start. Jobs left *running* by the lost worker are re-queued automatically after a few minutes.
3. Confirm `GET /api/health` returns `{"ok":true}` and Monitoring shows the worker active.

### C. Loss of the encryption key

Stored credentials cannot be read. Set a new key, restart, and re-enter each source's and each
integration's secrets ([RUNBOOK](RUNBOOK.md#secret-rotation)).

## Rolling back a bad release

### Application version

| Hosting | Action |
| --- | --- |
| App Service | Swap the deployment slot back |
| Container Apps | Activate the previous revision |

### Database migrations

- Migrations live in `drizzle/` (`0000_init`, `0001_concerned_kree`) and **run automatically at
  start-up**. For stricter change control they can be run as a release step with a
  migration-capable login.
- They are **forward-only and additive**. There are **no down migrations** in the repository;
  nothing reverses a migration.
- Because they are additive, the previous application version is expected to run against the newer
  schema ([DEPLOYMENT](DEPLOYMENT.md#rollback)). This has **not been tested**.
- If a future migration is not additive (drops or renames something), rolling the application back
  would need a database restore as well. Such a migration should carry its own rollback plan and be
  rehearsed in test first.
- The only way to return the schema itself to an earlier state is a point-in-time restore, which
  also discards data written since.

### Other rollbacks

| Situation | Action |
| --- | --- |
| A workflow misbehaving | Roll back from the workflow's Versions table (moves the production pointer; versions are immutable) |
| A connector misbehaving | Source Connections → Disable. Its checkpoint is kept |
| Records created in Dynamics in error | The application never deletes. Audit Logs → filter `action.executed` for the ids, then correct them in Dynamics |
| Compromised secret | Rotate in Key Vault or at the vendor; restart |

## Emergency stop

Automation Rules → **Emergency stop → Turn on**. Turning it on needs the automation permission
(automation administrator or administrator); releasing it needs an administrator
(`setAutomationSwitch` in `src/app/actions.ts`).

| Effect | |
| --- | --- |
| Immediate, no deployment needed | Yes |
| Rules propose new actions | No |
| Approved actions execute | No — they wait as "Approved, but not executed" |
| New live workflow runs, trigger dispatch, model calls | Blocked; running live runs are cancelled |
| Monitoring, reconciliation, reporting | Continue |

Release it from the same screen. To block Dynamics writes at infrastructure level as well, set
`DYNAMICS_WRITE_ENABLED=false` and restart. Both changes are audited
(`automation.emergency_stop_engaged`, `automation.emergency_stop_released`).

Use it first whenever automation is in doubt; it is quicker and safer than a redeploy.

## Not yet tested

- No database backup has been taken and **no restore drill has been performed**.
- No rollback (slot swap or previous revision) has been rehearsed.
- Running an older application version against a newer schema has not been tried.
- The container image has not been built in the development environment.
- Recovery after loss of the encryption key has not been rehearsed.
- No recovery time or recovery point objective has been set or measured.

Before go-live: test a restore in the test environment following section A, time it, and record
the result. Repeat yearly ([RUNBOOK](RUNBOOK.md#backup-and-restore)).
