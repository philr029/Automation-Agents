# Administrator and user guide

## Roles

| Role | Entra app role | Can |
| --- | --- | --- |
| Read-only management user | `LeadFlow.Viewer` | See every operational page. No export, no audit log, no changes |
| Lead processing user | `LeadFlow.Reviewer` | Also: approve / reject actions (singly or in bulk), resolve / reopen / reclassify enquiries, acknowledge alerts, run a reconciliation, check a source now, import CSV, generate a report |
| Department manager | `LeadFlow.Manager` | Everything a lead processing user can do, plus CSV export |
| Auditor | `LeadFlow.Auditor` | Read-only, plus the audit log and CSV export. Cannot approve or change anything |
| Automation administrator | `LeadFlow.AutomationAdmin` | Reviewer rights plus: automation rules, SLA policies and calendar, allocation rules, workflows, agents, test cases; can engage the emergency stop |
| System administrator | `LeadFlow.Admin` | Everything, including source connections, integrations, settings, the audit log, releasing the emergency stop and the Dynamics write switch |

Permissions are checked on the server for every page, action and download. Department-level
restriction is not built yet: every role sees all departments (BACKLOG item 6).

## Pages

**Overview** — headline figures for the selected period: unique enquiries, source events, reconciled,
missing records and tasks, overdue, unassigned, invalid contact details, failed synchronisations,
pending approvals, average time for Dynamics to hold the lead, and estimated checking time saved.
Every figure links to the enquiries behind it. Filter by date range, original source, department or
search text. "Enquiries by original source" answers *where did the customer come from*; "Events by
connection" answers *which system told us*. A connection that is failing shows **unknown**, not 0.

**All Enquiries** — every enquiry with filters and CSV export.

**An enquiry** — the status and its explanation; the submission side by side with the matched
Dynamics lead, field by field; the evidence; every source event that reported it (original
submission or duplicate notification); matched Dynamics records and tasks; validation results;
recommended actions; processing history. Reviewers can approve or reject an action, mark the enquiry
resolved (fixed in Dynamics / accepted / not actionable / duplicate) with a reason, reopen it, or
change its category.

**Lead Reconciliation** — everything not yet confirmed as correctly handled, with *Reconcile now* and
*Historical reconciliation*.

**Missing Leads** — sales enquiries with no Dynamics record, plus counts of those that could not be
verified and those still inside the processing allowance.

**Dynamics Tasks** — enquiries needing follow-up and findings across all tasks.

**Duplicate Detection** — enquiries seen through several channels, uncertain groupings awaiting a
decision, and possible duplicate Dynamics leads. LeadFlow groups its own records; it never merges or
deletes anything in Dynamics.

**Validation Centre** — incomplete or invalid details, wrong field values in Dynamics, assignment problems.

**Review Queue** — proposed actions awaiting approval; approved but blocked; failed; outcome unknown;
and enquiries needing manual review.

**Automation Rules** — the emergency stop, the write switches, the rules and the execution log.

**Source Connections** — add, configure, enable or disable connections; webhook addresses; CSV import.

**Monitoring** — health of every connection, synchronisation history and background jobs.

**Daily Reports** — history, on-demand generation, CSV export.

**Audit Logs** — who did what and when, with an integrity check.

**Administration** — settings, Dynamics metadata check, access, retention, environment.

## Automation rules

A rule says: *when an enquiry has status X (optionally for a department, optionally after N
minutes), propose action Y*. Actions: create Dynamics lead, create Dynamics task, recommend owner
assignment, send internal notification, escalate.

Each rule has three switches:

| Switch | Meaning |
| --- | --- |
| Enabled | Whether the rule is evaluated |
| Dry run | On: the proposal is logged only ("what would have happened"). Off: it enters the review queue. |
| Approval required | Always on for rules that create Dynamics records; it cannot be switched off for them. |

New rules start disabled, dry-run and approval-required. A rule proposes at most one action per
enquiry. Recommended introduction: run in dry-run for two weeks and compare the log with what the
sales team did by hand → switch off dry-run so proposals need approval → only then, in the test
environment first, enable Dynamics writes.

**Why "Approved, but not executed"?** One of the gates is closed: the emergency stop is on, the
in-app *Dynamics writes* switch is off, or the environment gate is off. The action waits and can be
executed from the queue once the gates are open.

## Settings reference

Settings are one validated document. Sections:

| Section | Contents |
| --- | --- |
| `matching` | Correlation window and thresholds; CRM match thresholds and time window; processing and task allowances |
| `crm` | `sourceIdField`; `unassignedOwnerIds`; `departmentOwners`; `staleAfterMinutes`; `lookbackDays` |
| `tasks` | `allowedCategories`; `completedNoFollowUpDays`; `inappropriateOwnerIds` |
| `departments` | Name and keywords used to assign a department from the form, page or text |
| `reports` | `recipients`, `senderMailbox`, `sendHourLocal` (UK time) |
| `retention` | `enquiryDays`, `eventPayloadDays`, `crmSnapshotDays` |
| `metrics` | `minutesSavedPerEnquiry` — the estimate behind "admin time saved" |
| `ai` | `enabled` and what it may assist with |
| `emailTemplates` | How notification emails are recognised and parsed |

The emergency stop and write switch are not part of this document; they have their own audited controls.

## Daily report

Generated after `sendHourLocal` (UK time) for the previous UK calendar day and emailed from `senderMailbox` to
`recipients`. Contents: total unique enquiries; by original source and by connection; reconciled;
missing records; missing tasks; potential duplicates; unassigned; overdue; source failures;
automation failures; approvals waiting; each outstanding exception with its reason and recommended
action; and a link to the review queue. If any source failed, the subject and body say **Incomplete**.
In a mock deployment the report is stored and nothing is emailed.

## Automation suite pages

| Page | Use it to | Who |
| --- | --- | --- |
| Automation Health | See run outcomes, the dead-letter queue, runs in progress, the background queue, AI token and API usage, and failing connections. Retry or cancel runs | View; retry and cancel: administrator |
| Workflows | Create from a template or a description; open the canvas; pause or resume triggers | View; create and edit: administrator |
| Workflow (canvas) | Drag steps from the palette, connect them from the dots on their right edge, select a step to configure it, save, publish to testing, promote to production, roll back, start a run | Runs: reviewer (dry run, simulation), administrator (live) |
| Workflow run | Follow each step, its branch, attempts and output; cancel or retry | View |
| AI Agents | Choose a model provider, tick permitted tools, add instructions, try the agent on sample text (always a dry run) | Try: reviewer; change: administrator |
| Integration Centre | Add, edit, disable and check connections. Stored secrets can be replaced, never viewed | Administrator |
| Testing Centre | Run the regression pack, generate synthetic leads, run a batch through a draft, add your own cases, run connectivity checks | Reviewer; add cases: administrator |

The theme switch at the bottom of the navigation chooses system, light or dark.

A sensible routine for changing a workflow: edit the draft → save → run it in simulation → run the
Testing Centre pack → publish to testing → dry run against a real enquiry → promote. If production
misbehaves, roll back from the Versions table; if in doubt, use the emergency stop in Automation Rules.

More detail: [WORKFLOWS](WORKFLOWS.md), [AI-AGENTS](AI-AGENTS.md).

## Operations pages added in December 2026

| Page | What it is for | Who can change things |
| --- | --- | --- |
| Command Centre | The former Overview. Figures tagged *Observed* are counted from records and open the enquiries behind them; figures tagged *Estimate* show their formula | — |
| SLA Monitoring | Compliance, enquiries at risk or breached, working hours, bank holidays, policies | Automation administrator |
| Notification Centre | Open alerts; acknowledge to start the cooldown | Reviewer and above |
| Allocation | Owner recommendation rules, fallback owner, preview | Automation administrator |
| Scheduled Jobs | Timetable in UK time and job history | View only |
| Approval Centre | The former Review Queue, with comparison, bulk decisions, expiry and reopen | Reviewer and above |

Details: [AUTOMATION-RULES](AUTOMATION-RULES.md). Settings added: `scheduling.timezone`, `sla`,
`notifications`, `allocation`, `approvals`, `metrics.minutesPerReview`.

New pages show UK time. Older tables whose headings say "UTC" still show UTC (BACKLOG item 13).

## Added on 17 December 2026

| Page | What an administrator does there |
| --- | --- |
| Validation Centre → Custom validation rules | Add, edit and remove checks (automation administrator). Saving re-checks open enquiries |
| Dynamics Tasks → Task templates | Wording, priority and working-hours due time for proposed tasks |
| Automation Rules | Read overlap warnings; replay a rule against the last 30 days |
| Lead Allocation | Set a limit on open leads per rule; mark owners as away |
| SLA Monitoring | Set "Escalate after breach" on a policy |
| Notification Centre → Delivery | Teams on/off and connection, escalation recipients, "Send a test alert" |
| Integration Health | Incidents (one per outage) and whether scheduled checks are paused |
| Administration | End signed-in sessions; see the department-role mapping and retention periods |
| Audit Logs | Export CSV; see whether older entries were removed under retention |
| An enquiry's page | Erase the enquiry (system administrator); run an enrichment check (reviewer) |
| Executive Report | Period comparison and CSV |

Settings added (Administration → Settings): `access.departmentRoles`, `access.requireDepartment`,
`assistant.integrationKey`, `enrichment.enabled` / `mxLookup` / `websiteCheck`, `retention.auditDays`,
`reliability.circuitFailures` / `circuitBaseMinutes` / `circuitMaxMinutes`,
`notifications.teams`, `notifications.escalationRecipients`, `tasks.templates`, `validation.rules`,
`allocation.unavailable`. The pages above edit most of these; the rest are changed in the settings
document.

**Circuit breaker.** After `circuitFailures` failed checks in a row (default 3) scheduled polling of
that connection pauses for `circuitBaseMinutes` (5), doubling each further failure up to
`circuitMaxMinutes` (60). "Check now" always works. A success clears the pause and closes the incident.

**Department access.** Nothing is restricted until `access.departmentRoles` maps at least one Entra
app role to a department and that role is assigned. With `requireDepartment` on, a manager, reviewer
or read-only user with no department role sees no enquiries.

**Lead Assistant model mode.** Off unless AI is enabled, the emergency stop is off and
`assistant.integrationKey` names a connection in the Integration Centre. Without it the assistant
answers with built-in logic.
