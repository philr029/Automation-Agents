# Testing against a Dynamics 365 trial or sandbox environment

How to point the application at a non-production Dynamics 365 environment, prove the reads, and
only then try the two approved writes.

**Status.** Nothing in this guide has been carried out: the Dataverse connector has never been run
against a live environment ([TESTING](TESTING.md#not-tested--be-clear-about-this)). Every step is
derived from the code and the existing documents. How to obtain a trial or sandbox environment, and
what a trial includes or how long it lasts, is not covered by the repository — *to confirm with your
Microsoft 365 / Dynamics administrator against current Microsoft documentation*.

Use an authorised **test** environment only. Never point a test deployment at production Dynamics.

## Before you start

| You need | Why |
| --- | --- |
| A trial or sandbox environment URL ending in `.dynamics.com` | The source is rejected unless the URL is https and a `*.dynamics.com` host |
| An Entra app registration for **test**, separate from production | [ENTRA-APP-REGISTRATION](ENTRA-APP-REGISTRATION.md) |
| The app added to the environment as an application user with the **read-only** custom role | [DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md) |
| A few synthetic leads and tasks in the environment | Something to reconcile against. Use made-up people at `example.com` only |
| Outbound HTTPS from the deployment to `login.microsoftonline.com` and the environment host | Token issue and API calls |

## 1. Environment variables

| Variable | Value for this test | Note |
| --- | --- | --- |
| `LEADFLOW_ENV` | `test` | `development` also works on a workstation |
| `APP_BASE_URL` | The URL you browse to | Used for the sign-in redirect and links |
| `AUTH_MODE` | `entra`, or `dev` for a local role picker | `dev` is refused only when `LEADFLOW_ENV=production` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` | The test registration | Needed for the Dataverse token even when `AUTH_MODE=dev` |
| `ENTRA_CLIENT_CERT_THUMBPRINT_SHA256` + `ENTRA_CLIENT_CERT_PRIVATE_KEY`, or `ENTRA_CLIENT_SECRET` | The test credential | Certificate preferred |
| `DATABASE_URL` | A test PostgreSQL database, or unset | Unset uses the embedded database in `.data/` (single process, not for production) |
| `SESSION_SECRET`, `LEADFLOW_ENCRYPTION_KEY`, `WORKER_SECRET` | Test values, not shared with production | Required in production; set them in test as well |
| `LEADFLOW_INPROCESS_WORKER` | `true` for a single always-on instance | Otherwise drive `POST /api/internal/tick` |
| `LEADFLOW_SEED_MOCK` | `false` | Stops the labelled mock sources and synthetic data being seeded (see step 2) |
| `DYNAMICS_WRITE_ENABLED` | `false` or unset | Stays off until step 7 |

Leave the `AZURE_OPENAI_*` variables empty. AI stays off for this test.

## 2. One Dynamics source, and it is Live

The code uses a single source of kind *Dynamics 365 (Dataverse)*. Keep exactly one.

1. Start with `LEADFLOW_SEED_MOCK=false` on an empty database so no mock Dynamics source exists. If
   a mock one is already there, disable it or change its mode before adding a live one. Having two
   Dynamics sources is not a supported arrangement.
2. Sign in as an administrator.
3. Source Connections → add *Dynamics 365 (Dataverse)*:
   - Mode: **Live**
   - Environment URL: your environment's own https address, which must end in `.dynamics.com`
     (copy it from the environment's details; the repository does not fix the exact host form)
   - Polling interval: the default of 15 minutes is fine
4. Save. There are no secrets on this source: it uses the `ENTRA_*` application identity.

While any mock source is enabled the yellow "MOCK DATA" banner stays on screen. For this test it
should not be showing for the Dynamics source.

## 3. Inspect metadata before configuring anything else

1. Administration → **Inspect metadata**. This reads the real column list for lead, contact,
   account and task.
2. Check that no column the application reads is flagged as missing. The expected columns are
   listed in [DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md#what-is-read).
3. If the organisation stores the website submission id on the lead, enter that column's logical
   name as `crm.sourceIdField` in Administration → Settings. The connector checks the column exists
   before querying it; a typing mistake fails loudly ("Lead column '…' does not exist") instead of
   returning nothing.
4. Note any custom required columns on the lead form. They matter in step 7.

If *Inspect metadata* fails:

| Message | Likely cause |
| --- | --- |
| "ENTRA_TENANT_ID and ENTRA_CLIENT_ID are not configured" / "No application credential configured" | Step 1 variables |
| "Microsoft Entra ID did not issue a token for …" | Wrong credential, or the registration is in another tenant |
| "… rejected the credentials (HTTP 401/403)" | The application user is missing, disabled, or has no role in this environment |
| "environmentUrl must be a *.dynamics.com Dataverse environment" | Wrong URL |

## 4. Run read-only first

1. Monitoring → **Check now** on the Dynamics source. It should become *healthy* with a recent
   "last success".
2. Add one enquiry source so there is something to match. The simplest is a CSV source: Source
   Connections → add *CSV import* → *Import CSV* with a few synthetic rows whose emails match the
   synthetic leads you created.
3. Lead Reconciliation → **Reconcile now**.
4. Open several enquiries. Check the status, the explanation, and the side-by-side comparison with
   the matched lead.
5. Leave every automation rule disabled or in dry-run.

## 5. Settings to configure for a meaningful test

| Setting | Why |
| --- | --- |
| `crm.unassignedOwnerIds` | The ids of the integration user or default queue, so "Unassigned lead" is detected |
| `crm.departmentOwners` and `departments` | So "Incorrect assignment" can be evaluated |
| `crm.lookbackDays` (default 120) | How far back leads and tasks are read |
| `crm.staleAfterMinutes` (default 180) | Older Dynamics data makes enquiries "Source unavailable" |
| `tasks.allowedCategories` | Only if the task `category` column is used (⚠ confirm) |

Owner and team ids are Dataverse record ids taken from your environment.

## 6. Checklist — what to verify

- [ ] *Inspect metadata* shows all expected columns; any custom lead-form columns are noted
- [ ] *Check now* is healthy
- [ ] Lead and task counts for one day match a view in Dynamics
- [ ] A matched enquiry shows the right lead; the field comparison is correct
- [ ] An enquiry with no lead becomes *Missing Dynamics record* only after the processing allowance (default 60 minutes); before that it is *Awaiting processing*
- [ ] A lead with no task becomes *Missing Dynamics task* after the task allowance (default 120 minutes)
- [ ] Lead state values behave as expected: `statecode` 0 open, 1 qualified, 2 disqualified (⚠ confirm in your environment)
- [ ] Task state and priority values behave as expected: `statecode` 0 open, 1 completed, 2 cancelled; `prioritycode` 0 low, 1 normal, 2 high (⚠ confirm)
- [ ] Owner detection is right for a user, a team and a disabled user
- [ ] Disable the application user (or remove its role): the source goes *failed*, enquiries become *Source unavailable*, and nothing is reported as zero or as missing. Restore it and confirm recovery
- [ ] The application user holds only the custom read-only role
- [ ] No mock source exists and no "MOCK DATA" banner is shown

Record the result of each item. Close the ⚠ items in
[INTEGRATIONS](INTEGRATIONS.md#microsoft-dynamics-365-dataverse).

## 7. Approved writes — sandbox only

Do this only after the read-only checks pass, and never in production without the Phase 3 sign-off
in [PRODUCTION-READINESS](PRODUCTION-READINESS.md).

1. Extend the custom security role with Create, Append and Append To on Lead and Task
   ([DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md#security-role-read-only-first)).
2. Set `DYNAMICS_WRITE_ENABLED=true` in the **test** deployment and restart.
3. Automation Rules → switch **Dynamics writes** on. Confirm the emergency stop is off.
4. Create or enable one *create Dynamics lead* rule and one *create Dynamics task* rule. Switch
   dry-run off for each. Approval stays required; it cannot be switched off for these rules.
5. Reconcile. Proposals appear in the Review Queue as pending.
6. As a reviewer, approve one create-lead and one create-task.
7. In Dynamics verify: the record, its owner, the task's regarding link, and how the organisation's
   duplicate detection rules behaved.
8. Audit Logs → filter `action.executed` to see the ids created.
9. Stop the process during an execution and confirm the action is surfaced as "Outcome unknown"
   and is not re-sent without a person's confirmation.
10. Turn the emergency stop on, approve another action, and confirm it reads "Approved, but not
    executed". Release the stop.

Close each gate again when finished: write switch off, `DYNAMICS_WRITE_ENABLED=false`, restart.

### If a write is refused

| Message | Meaning |
| --- | --- |
| "Approved, but not executed: …" | A gate is closed; the message names it |
| "Dataverse rejected the write (HTTP 401/403); check the application user's security role" | The role lacks the create privileges |
| "Dataverse duplicate detection blocked the create" | A matching record already exists |
| "A matching Dynamics lead now exists; nothing was created." | The pre-write re-check found the lead; the action is superseded |

## Cleaning up

The application never deletes anything in Dynamics. Remove test records in the environment itself.
To withdraw access, remove the application user from the environment.
