# Reconciliation rules

## The procedure

1. **Collect** events from every enabled source since its checkpoint.
2. **Store** each event once (unique per source record).
3. **Correlate** events into enquiries.
4. **Classify** each enquiry.
5. **Snapshot** Dynamics: leads and tasks in the look-back window; contacts and accounts for known emails; owners.
6. **Match** enquiries to leads, one lead per enquiry.
7. **Check** the matched lead: duplicates, field values, owner, tasks.
8. **Decide** the status, explanation, evidence and recommendation.
9. **Propose** actions from automation rules.
10. **Report**: dashboard, review queue and the daily report.

Steps 6–8 run for every unresolved enquiry on every cycle, so a status changes as soon as Dynamics does.

## Correlating events into one enquiry

| Evidence | Result |
| --- | --- |
| Same identifier (CF7 hash, Flamingo id, ticket number, submission id) | Same enquiry, 100% |
| Same email or phone, within `correlationWindowMinutes` (240), similar wording | Scored 0–1 |
| Score ≥ `correlationAutoThreshold` (0.80) | Grouped automatically |
| Score between `correlationReviewThreshold` (0.55) and 0.80 | Kept separate; a "Group as one enquiry" action waits for a reviewer |
| Lower, or outside the window | Separate enquiries |

Two enquiries from the same customer about different things, or at different times, stay separate.
A site configured as "sends an email notification" whose submission has no matching email is flagged
*No email notification*.

## Matching an enquiry to a Dynamics lead

| Signal | Effect |
| --- | --- |
| Lead carries the enquiry's source identifier (`crm.sourceIdField`) or was created by an approved LeadFlow action | Conclusive |
| Same email | Strong identity signal |
| Same phone | Identity signal |
| Similar name and company | Supporting signal |
| Lead created between `crmWindowHoursBefore` (2 h) before and `crmWindowHoursAfter` (96 h) after the enquiry | **Required** unless an identifier matches |
| Similar topic / description | Supporting signal |

- Score ≥ `crmMatchThreshold` (0.65): match. Between `crmReviewThreshold` (0.45) and 0.65: *Requires manual review*.
- Identity **without** time proximity is capped below the review threshold. An email address alone never reconciles an enquiry.
- Assignment is one-to-one, best scores first. If a person's only lead already accounts for their earlier enquiry, the later enquiry is reported as missing, with that lead shown as evidence.
- A matching **contact or account** means "existing customer": a new lead is not required, but follow-up activity is.

## Statuses

Every status carries a plain-English explanation and the records it is based on.

| Status | When |
| --- | --- |
| Successfully reconciled | A lead matches, has a real owner, correct details, and a follow-up task (or is already closed) |
| Awaiting processing | No lead yet but received less than `processingGraceMinutes` (60) ago; or a lead without a task younger than `taskGraceMinutes` (120) |
| Missing Dynamics record | Sales enquiry, past the allowance, with no matching lead, contact or account |
| Missing Dynamics task | Lead exists with no task after the allowance; or an existing customer's enquiry with no lead and no new task |
| Unassigned lead | Lead owner is empty, disabled, or one of `crm.unassignedOwnerIds` (integration user, default queue) |
| Incorrect assignment | Lead owner is not in `crm.departmentOwners` for the enquiry's department |
| Incorrect field mapping | Lead's email, phone or company differs from what was submitted |
| Incomplete information | No usable email or phone, so it cannot be matched or followed up |
| Overdue follow-up | An open task on the lead is past its due date |
| Potential duplicate lead | More than one Dynamics lead appears to record this enquiry |
| Duplicate notification | Confirmed by a reviewer to be the same as another enquiry |
| Existing customer enquiry | Matches a contact/account/earlier lead and follow-up activity exists since it arrived |
| Not a sales lead | Classified as support, complaint, administrative or spam |
| Requires manual review | Classification or match is uncertain |
| Synchronisation failure | An approved action could not be completed |
| Source unavailable | Dynamics could not be checked — **not** confirmed present or missing |

When several problems apply, the first in this order becomes the status and the others are listed as
"Also: …": potential duplicate lead, incorrect field mapping, unassigned / incorrect assignment,
missing task, overdue follow-up.

## Never "zero missing" by accident

- A connector that fails raises an error; it cannot return an empty result. The source is marked
  degraded or failed, its checkpoint is not advanced, and its count is shown as **unknown**.
- If Dynamics has never synchronised, or its data is older than `crm.staleAfterMinutes` (180),
  enquiries become *Source unavailable* and no "create lead" action is proposed.
- The dashboard, Missing Leads page and daily report all state when a source is failing, and the daily
  report is marked **Incomplete**.
- A quiet source is not an error: alerts are based on failed or overdue *checks*, not on the absence of enquiries.

## Classification

Deterministic and explainable: sales, support, complaint, administrative and spam phrasing, plus
ticket type and tags. Clear winner → that category with its reasons. Mixed or no signals → *Requires
manual review*. A sales enquiry from a known contact or account → *Existing customer enquiry*. A
reviewer can reclassify at any time; the decision is audited and the enquiry is reconciled again.

## Task monitoring (Dynamics Tasks page)

Open leads with no task; overdue tasks; tasks with no owner or a disabled / inappropriate owner; duplicate open tasks on one record; tasks outside the allowed categories; tasks completed with no follow-up after `tasks.completedNoFollowUpDays` (14) while the lead is still open; tasks not linked to any CRM record. These are findings, not changes.

## Changing the rules

All thresholds are in Administration → Settings and are validated on save. Change one at a time, then
use *Historical reconciliation* on a known period and compare the result with the previous daily
report before relying on it.
