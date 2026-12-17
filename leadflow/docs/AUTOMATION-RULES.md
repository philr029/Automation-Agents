# Automation rules, service levels, allocation and alerts

How the configurable parts behave. Everything here is changed in the application by an automation
administrator or system administrator; none of it needs a code change.

## Principles

- Rules **propose**. A proposal that would write to Dynamics always waits for a named person in the
  Approval Centre, whatever the rule says. A rule can pre-approve only actions that stay inside
  LeadFlow (for example an internal notification).
- New rules start in dry run: they log what they would have proposed.
- The emergency stop blocks every write. Automation administrators can engage it; only a system
  administrator can release it or turn Dynamics writes on.

## Automation rules (`/automation`)

A rule has a trigger, optional conditions (original source, department, category, minimum age),
and one action. The trigger can also be "any status".

| Trigger | Fires when |
| --- | --- |
| A reconciliation status | The enquiry reaches that status (for example *Missing Dynamics record*) |
| SLA at risk | The warning level of the enquiry's policy is reached |
| SLA breached | A lead or task target is missed |

Actions: create Dynamics lead, create Dynamics task, recommend owner, group as one enquiry, internal
notification, escalate. Each proposal has an idempotency key, so a rule that fires twice for the same
enquiry produces one proposal.

Not available yet: rule conflict detection, and replaying a rule against past enquiries.

### Checking a rule set

The page warns when two enabled rules could propose the same kind of action for the same enquiry
(duplicate tasks or emails) and when a rule cannot fire as written. Warnings do not block anything.

**Replay** shows how many open enquiries from the last 30 days a rule matches as they stand now, how
many already have a proposal from it, and a sample. It proposes nothing. It cannot show what an
enquiry looked like in the past.

### Task templates (`/tasks`)

A template sets the subject, description, priority and a due time in working minutes. For a
"create task" rule, the template named in the rule's parameters (`{"templateId":"callback"}`) is used;
if the rule has no subject of its own, the most specific enabled template for the enquiry's
department and category is used. The due time is counted on the working calendar. Tasks are still
proposals: a reviewer approves each one.

## Validation rules (`/validation`)

Administrators add checks on contact name, email, telephone, company, enquiry text, product, website
or form name: must be present, must (or must not) match a pattern, minimum or maximum length, or must
not use listed domains. Each has a severity, a message for the reviewer and an optional recommended
action, and can be limited to a department or source.

- A failing warning or error rule adds a finding and the "Custom rules failed" flag. A "note" rule
  adds a finding only.
- Custom rules never change an enquiry's status and never trigger a Dynamics write.
- A finding records when it was first found and, once the rule passes, when it was resolved.
- Patterns are limited to 200 characters; nested repetition such as `(a+)+` and back-references are
  refused.

## Working calendar (`/sla`)

- Working days and hours are set once for the organisation (default Monday–Friday, 09:00–17:30).
- All times are Europe/London, including the changes to and from British Summer Time.
- Bank holidays are **not built in**. Paste one date per line (`2026-12-25` or `25/12/2026`, optional
  description after it), or paste the contents of gov.uk's `bank-holidays.json` and choose the
  division. Lines that cannot be read are counted and reported, not guessed. The page warns when no
  future holiday is on the calendar.

## SLA policies (`/sla`)

Two clocks run for each sales enquiry:

1. **Lead recorded in Dynamics** — from submission to the matched lead's creation time.
2. **Follow-up task created** — from submission to the first task on that lead.

A policy sets the working minutes allowed for each, a grace period, and the percentage at which the
enquiry becomes *at risk*. Policies may be limited to a department, an original source or a priority.
The most specific matching policy applies; the policy called `default` always exists and catches the
rest. The shipped targets (120 and 240 working minutes) are placeholders until the business agrees
real ones.

| State | Meaning |
| --- | --- |
| Met | Both steps happened in time |
| Met late | Both happened, at least one after its target |
| On track | Outstanding, below the warning level |
| At risk | Outstanding, warning level reached |
| Breached | Outstanding past target plus grace |
| Cannot be measured | Dynamics was unavailable, so LeadFlow does not know. Never counted as met or breached |
| Not applicable | Not a sales enquiry, or resolved by a person |

Clocks are re-evaluated after every synchronisation and every 15 minutes. Compliance is
`met ÷ (met + met late + breached)` and is shown with the counts behind it.

### Escalation

A policy can set "Escalate after breach (minutes)". If a breached step is still outstanding that long
after its due time, one critical "escalated" alert is raised for the enquiry and also emailed to the
escalation recipients set on the Notification Centre. Minutes are elapsed time, not working time.
There is one escalation level.

## Allocation (`/allocation`)

Recommendation only. LeadFlow never changes an owner in Dynamics by itself.

- Rules are tried in order. A rule matches on department, original source and category, and names a
  pool of Dynamics owners with a strategy: **round robin** (by enquiry reference) or **fewest open
  leads** (counted from the last Dynamics synchronisation).
- Disabled users are never suggested. If no rule matches, the department's owner list is used, then
  the fallback owner. If nothing is left the recommendation is "a person needs to choose".
- Every recommendation records the rule used, the reasons, and who was skipped and why. The page shows
  what the current rules would recommend for recent enquiries before anything is proposed.

Not checked yet: absence, working pattern, capacity limits.

A rule can set the most open leads an owner may hold; owners at the limit are not suggested. Owners
can be marked as away until a date (entered by hand; calendars are not read). Both only shape the
recommendation.

## Approvals (`/review`)

- **Compare.** A lead proposal shows the enquiry's current values beside what would be written.
- **Stale protection.** Each proposal stores a fingerprint of the enquiry it was based on. If the
  enquiry has changed since, approval is refused, the fingerprint is refreshed and the reviewer is
  asked to look again. The refusal is audited.
- **Expiry.** Proposals not decided within `approvals.expireAfterDays` (default 14) expire and raise
  an alert. An expired proposal can be reopened for a fresh review; it is never applied as it stands.
- **Bulk.** Up to `approvals.bulkLimit` (default 20) ticked items can be decided together after
  confirming each was reviewed. Every item is still checked, gated and audited on its own.

## Notifications (`/notifications`)

| Alert | Raised when |
| --- | --- |
| SLA at risk / breached | A clock reaches that state |
| Source connection failing | A synchronisation fails; cleared when it next succeeds |
| Background job failed | A job exhausts its retries |
| Approved action failed | An approved Dynamics action fails |
| Approval expired | Proposals passed their expiry |

- **Grouping.** While an alert is open, repeats of the same condition increase its count instead of
  creating new alerts.
- **Cooldown.** Acknowledging an alert silences that condition for `notifications.cooldownMinutes`
  (default 240). Suppressed repeats are counted.
- **Content.** Alerts name records by reference (ENQ-123) and link to them. They never contain
  customer names, addresses or message text.
- **Channels.** In-app always. Outlook email is optional (off by default) from the report sender
  mailbox, above a chosen severity; it is never sent from a deployment running on mock data. Teams is
  not available yet (see BACKLOG.md).

Teams delivery, escalation recipients and the test alert are set at the foot of the Notification
Centre by an administrator. See INTEGRATIONS.md for what Teams delivery does and that it is unverified.

## Schedules (`/schedules`)

| Job | When |
| --- | --- |
| Synchronise each source | The interval set on the source |
| Reconcile and propose | After each synchronisation |
| SLA check | Every 15 minutes |
| Daily report | Once a day after `reports.sendHourLocal` (UK time) for the previous UK day |
| Retention | Once a day |

Jobs carry a de-duplication key per period, so two schedulers or a restart cannot run the same job
twice, and a job that is still running is not started again.
