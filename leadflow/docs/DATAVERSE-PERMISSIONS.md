# Dataverse permissions

The access the application needs in a Dynamics 365 (Dataverse) environment, granted read-only first,
and the gates that must all be open before it can create anything.

**Status.** The Dataverse connector was written against Microsoft Learn and is unit-tested against
mocks. **It has never been run against a live environment**, and approved writes have only been
tested against the mock connector ([INTEGRATIONS](INTEGRATIONS.md), [TESTING](TESTING.md)). Start in
a sandbox or trial environment — see [DYNAMICS-TRIAL-SETUP](DYNAMICS-TRIAL-SETUP.md).

## Identity

| Item | Value |
| --- | --- |
| Identity | The Entra app registration, added to the environment as an **application user** |
| Authentication | OAuth 2.0 client credentials via MSAL; scope `{environment URL}/.default` |
| API | Dataverse Web API v9.2, `{environment}/api/data/v9.2/` |
| Security role | A **custom** role with only the privileges below. **Never System Administrator** |

A Global Administrator account must never be used as a runtime credential. No delete, merge or
assign privileges are needed ([SECURITY](SECURITY.md#application-identities-least-privilege)).

## What is read

Source: `src/connectors/dataverse.ts`. All reads are OData `GET` requests.

| Table | Request | Columns |
| --- | --- | --- |
| Column metadata | `EntityDefinitions(LogicalName='…')/Attributes?$select=LogicalName` for lead, contact, account, task | Logical names only |
| Lead | `leads?$select=…&$filter=createdon ge {since}` | leadid, fullname, emailaddress1, telephone1, mobilephone, companyname, subject, description, createdon, modifiedon, statecode, leadsourcecode, ownerid, parentcontactid, parentaccountid, plus the configured `crm.sourceIdField` column if set |
| Task | `tasks?$select=…&$filter=createdon ge {since}` | activityid, subject, description, scheduledend, actualend, statecode, prioritycode, category, createdon, regardingobjectid, ownerid |
| Contact | `contacts?$filter=emailaddress1 eq '…' or …` | contactid, fullname, emailaddress1, telephone1, createdon, parentcustomerid |
| Account | `accounts?$filter=emailaddress1 eq '…' or …` | accountid, name, emailaddress1, telephone1, createdon |
| User | `systemusers?$select=…` | systemuserid, fullname, isdisabled, businessunitid |
| Team | `teams?$select=…` | teamid, name |

Points that limit what is copied:

- Leads and tasks are read from `crm.lookbackDays` ago (default 120) or the chosen historical range.
- Contacts and accounts are looked up **only for email addresses already present in enquiries**, in
  batches of 15. The customer base is not copied.
- The snapshot is kept for `retention.crmSnapshotDays` (default 30).
- Paging follows `@odata.nextLink` with `Prefer: odata.maxpagesize=500`. HTTP 429 and `Retry-After`
  are honoured.
- The environment URL must be https and a `*.dynamics.com` host, or the source is rejected.

## Security role: read-only first

Create one custom security role and give the application user only that role.

### Stage 1 — read-only (all testing, the parallel run, and Phases 1–2)

| Table | Privilege |
| --- | --- |
| Lead | Read |
| Contact | Read |
| Account | Read |
| Task (Activity) | Read |
| User | Read |
| Team | Read |

Nothing else. Keep `DYNAMICS_WRITE_ENABLED=false` (or unset).

### Stage 2 — only when approved writes are being introduced (Phase 3)

| Table | Additional privilege |
| --- | --- |
| Lead | Create, Append, Append To |
| Task | Create, Append, Append To |

The extended role must be reviewed by security before it is applied
([PRODUCTION-READINESS](PRODUCTION-READINESS.md#phase-3--approved-writes-to-dynamics-build-done--must-not-be-enabled-yet)).

Not established by the repository — *to confirm with your Dynamics administrator against current
Microsoft documentation*:

- the access level (user, business unit, organisation) each privilege needs for the queries above;
- whether reading `EntityDefinitions` metadata needs a privilege beyond the table reads;
- whether creating a task with an explicit owner (`ownerid@odata.bind`) needs any privilege beyond
  those listed, in your environment.

## Setup

1. Register the application ([ENTRA-APP-REGISTRATION](ENTRA-APP-REGISTRATION.md)). Add a certificate.
2. Power Platform admin centre → environment → Settings → Users + permissions → Application users →
   add the app and assign the custom role.
3. In the application: Source Connections → add *Dynamics 365 (Dataverse)*, mode Live, Environment
   URL.
4. Administration → *Inspect metadata*. Then Monitoring → *Check now*.

## The two write operations

There are exactly two, both in `src/connectors/dataverse.ts`, and both reachable only from
`executeAction` in `src/automation/engine.ts`.

| Operation | Request | Notes |
| --- | --- | --- |
| Create lead | `POST leads` | Sends `MSCRM.SuppressDuplicateDetection: false`, so the organisation's duplicate detection rules still apply. HTTP 412 is reported as "duplicate detection blocked the create" |
| Create task | `POST tasks` | Linked with `regardingobjectid_lead_task@odata.bind` (or the contact or account equivalent) and, when the rule names an owner, `ownerid@odata.bind` |

The columns written are listed in
[DATA-MAPPING](DATA-MAPPING.md#enquiry--dynamics-approved-actions-only).

There is **no code** that updates, merges, deletes, reassigns or disqualifies a Dynamics record. An
"assign owner" action is a recommendation only; ownership is changed by a person in Dynamics.

## Gates that must all be open before a write

A write happens only if every row below is satisfied. The four checks in `writeGate()` are evaluated
at the moment of execution; if one is closed the action stays "Approved, but not executed" and names
the gate.

| # | Gate | Where it is set | Checked in |
| --- | --- | --- | --- |
| 1 | A rule (or workflow CRM step) that is enabled and **not dry-run** proposes the action | Automation Rules; Workflows | `proposeActions`, workflow step handlers |
| 2 | A named reviewer approves that specific action | Review Queue | `decideAction`; only an `approved` action is executed |
| 3 | The emergency stop is **off** | Automation Rules → Emergency stop | `writeGate` |
| 4 | An **enabled** Dynamics 365 connection exists | Source Connections | `writeGate` |
| 5 | The in-app *Dynamics writes* switch is **on** | Automation Rules (administrator) | `writeGate` |
| 6 | `DYNAMICS_WRITE_ENABLED=true` in the environment | Deployment configuration | `writeGate` |

Notes:

- Gate 6 is skipped only when the Dynamics source is in **mock** mode, where nothing external is
  written. Mock sources cannot be created when `LEADFLOW_ENV=production`.
- Rules that create Dynamics records always require approval: the Automation Rules screen refuses to
  switch approval off for `create_lead` and `create_task` rules. New and edited rules start
  disabled, dry-run and approval-required.
- The emergency stop and the write switch are not part of the editable settings document; each has
  its own audited control.

### Safeguards after the gates

- The action is claimed atomically (`approved` → `executing`), so two workers cannot both run it.
- Before creating a lead the enquiry is reconciled again; if a matching lead now exists the action is
  marked superseded and nothing is created.
- A task is not created if an open task with the same subject already exists on that record.
- Each rule can propose one action per enquiry, ever (unique idempotency key).
- An attempt whose outcome is unknown is parked as "Outcome unknown" and needs a person to check
  Dynamics before it can be sent again.
- Every execution is written to the audit log (`action.executed`, with the id created).

## Verify

1. *Inspect metadata* lists the expected columns and flags any the application reads but the
   environment lacks.
2. *Check now* is healthy; compare lead and task counts for a day with a view in Dynamics.
3. With the read-only role, confirm in the sandbox that an approved create is **rejected** by
   Dataverse (the application reports "Dataverse rejected the write … check the application user's
   security role"). This proves the role, not just the gates, blocks writes.
4. Confirm the application user holds no other role.

## ⚠ To confirm in the sandbox

- Column names for any customised lead form.
- The task `category` column usage.
- The option-set values used for lead and task state in your environment.
- Required custom columns and business rules on the lead form, with the Dynamics owner, before any
  write is enabled.
