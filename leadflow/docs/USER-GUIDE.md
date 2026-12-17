# User guide

For people who use the application day to day: viewers and reviewers. Administrators should also
read [ADMIN-GUIDE](ADMIN-GUIDE.md) and [RUNBOOK](RUNBOOK.md).

The application collects every enquiry from every channel, works out which records describe the
same enquiry, and checks that each one has been recorded and followed up in Microsoft Dynamics 365.
It tells you what is missing, unassigned, overdue or uncertain, and recommends the next step. It
never changes Dynamics on its own: a person approves anything that would be written there.

> If a yellow **MOCK DATA** banner is showing, at least one connection is supplying synthetic test
> data. Figures on screen are then not real enquiries.

All times are shown in UTC.

## Signing in

1. Open the application and choose **Sign in with Microsoft**.
2. Sign in with your work account.
3. If you are refused, you have not been given a role. Ask an administrator; access is granted by
   assigning you a role, and there is no self-registration.

Your session lasts 8 hours, then you sign in again. A change to your role takes effect the next
time you sign in.

### What your role lets you do

| Role | You can |
| --- | --- |
| Viewer | See the pages. No approvals, no CSV downloads, no audit log |
| Auditor | See the pages, read the audit log, download CSV |
| Reviewer | See the pages; approve or reject actions; resolve, reopen and reclassify enquiries; run a reconciliation; check a source now; import CSV; generate a report |
| Manager | Everything a reviewer can, plus download CSV |
| Automation administrator | Everything a reviewer can, plus manage rules, workflows, agents and test cases, and turn the emergency stop on |
| Administrator | Everything, including sources, credentials, settings, the Dynamics writes switch and releasing the emergency stop |

The exact list is defined in `src/lib/session.ts`; your administrator can tell you which role you
hold. Sections below marked "(reviewers)" apply to reviewers, managers, automation administrators
and administrators.

If you try something outside your role you are returned to the Command Centre with a message.

## The Command Centre

Headline figures for the period you choose:

| Figure | Meaning |
| --- | --- |
| Unique enquiries | Distinct enquiries, however many systems reported each one |
| Source events | Individual reports received (one enquiry may have several) |
| Reconciled | Confirmed as correctly recorded and followed up |
| Missing records and tasks | Enquiries with no Dynamics record, or no follow-up task |
| Overdue, Unassigned | Follow-up past its due date; leads nobody has picked up |
| Invalid contact details | Enquiries that cannot be matched or followed up |
| Failed synchronisations | Approved actions that could not be completed |
| Pending approvals | Actions waiting in the Approval Centre |
| Average time for Dynamics to hold the lead | How long leads take to appear |
| Estimated checking time saved | An estimate based on an administrator-set figure per enquiry |

- Every figure links to the enquiries behind it.
- Filter by date range, original source, department or search text.
- **Enquiries by original source** answers *where did the customer come from*. **Events by
  connection** answers *which system told us*.
- **Read the banners.** A red banner means a connection is failing and the figures are incomplete.
  A failing connection shows **unknown**, never 0. Do not read "unknown" as "nothing missing".

## All Enquiries

Every enquiry, each with a reference such as `ENQ-123`.

| Filter | Options |
| --- | --- |
| Search | Name, email, company, or a reference such as `ENQ-123` |
| Period | Last 24 hours, 7, 14, 30, 90 or 365 days |
| Source | The original source: Leadpages, WordPress form, Freshdesk, Direct email, Referral partner, Marketing campaign, Custom webhook, CSV import, Unknown |
| Department | As configured by an administrator |
| Status | Any of the 16 statuses below |

**Export CSV** (shown only if your role may download customer data) downloads the filtered list
(up to 5,000 rows). Exports are recorded in the audit log. The file contains personal data: store and share it accordingly.

## What each status means

Every status comes with a plain-English explanation and the records it is based on. Statuses are
worked out from evidence on every cycle; you cannot type one in.

| Status | Meaning | Usual next step |
| --- | --- | --- |
| Successfully reconciled | A lead matches, has a real owner, correct details and a follow-up task (or is already closed) | None |
| Awaiting processing | Recently received and still inside the allowance for Dynamics to catch up | Wait; it updates itself |
| Missing Dynamics record | A sales enquiry, past the allowance, with no matching lead, contact or account | Create the lead, or approve the proposed action |
| Missing Dynamics task | A lead exists with no follow-up task; or an existing customer's enquiry has no new activity | Create the task, or approve the proposed action |
| Unassigned lead | The lead's owner is empty, disabled, or a default queue or integration user | Assign an owner in Dynamics |
| Incorrect assignment | The owner is not one of those allowed for the enquiry's department | Reassign in Dynamics |
| Incorrect field mapping | The lead's email, phone or company differs from what was submitted | Correct in Dynamics |
| Incomplete information | No usable email or phone, so it cannot be matched or followed up | Review; resolve if not actionable |
| Overdue follow-up | An open task on the lead is past its due date | Chase the owner |
| Potential duplicate lead | More than one Dynamics lead appears to record this enquiry | Check in Dynamics. Nothing is merged for you |
| Duplicate notification | A reviewer confirmed it is the same as another enquiry | None |
| Existing customer enquiry | Matches a contact, account or earlier lead, and follow-up activity exists | None |
| Not a sales lead | Classified as support, complaint, administrative or spam | None; reclassify if wrong |
| Requires manual review | The classification or the match is uncertain | Open it and decide |
| Synchronisation failure | An approved action could not be completed | See the Approval Centre |
| Source unavailable | Dynamics could not be checked. **Not** confirmed present or missing | Wait for the connection to recover. Do not treat as a missing lead |

When several problems apply, one becomes the status and the others are listed as "Also: …". More
detail: [RECONCILIATION-RULES](RECONCILIATION-RULES.md).

## An enquiry's page

Open any enquiry to see:

- the **status and its explanation**, and the **recommended action**;
- the submission **side by side with the matched Dynamics lead**, field by field, marked *Same* or
  *Differs*;
- the **evidence** the decision rests on;
- **every source event** that reported it — the original submission and any duplicate
  notifications (for example the form record and the email about it);
- matched Dynamics records and tasks;
- validation results for the email, phone, name and description;
- consent values as submitted;
- proposed actions and the processing history.

Text from customers is always shown as plain text. Treat links and instructions inside an enquiry
as untrusted content from outside the organisation.

## Resolving, reopening and reclassifying (reviewers)

**Mark resolved** when a person has dealt with the enquiry. Choose one and give a reason:

| Choice | Use when |
| --- | --- |
| Fixed in Dynamics | You corrected or created the record yourself |
| Accepted as it is | The difference is acceptable |
| Not actionable | Nothing can or should be done |
| Duplicate | It repeats another enquiry |

**Reopen** returns a resolved enquiry to normal checking. **Reclassify** changes the category (for
example from support request to new sales enquiry); the enquiry is then reconciled again. All
three are recorded in the audit log with your name.

Resolving in the application does not change anything in Dynamics.

## Approval Centre (reviewers)

| Section | What it holds |
| --- | --- |
| Awaiting approval | Actions proposed by a rule or workflow, waiting for a decision |
| Approved, not executed | Approved, but a safety gate is closed (emergency stop on, the Dynamics writes switch off, or the environment gate off). It waits and can be executed once the gates are open. Ask an administrator |
| Failed | The action could not be completed |
| Outcome unknown | The request was sent to Dynamics but no answer was recorded |
| Enquiries needing manual review | Uncertain classifications or matches |

To decide an action:

1. Read the summary, then open the enquiry and check the explanation and evidence.
2. **Approve** or **Reject**. Your name and the time are recorded.
3. Approval is of that one action only. If a matching lead has appeared in Dynamics since the
   proposal, nothing is created and the action is closed as no longer needed.

**Outcome unknown — take care.** Look for the record in Dynamics first. If it exists, leave or
reject the action and resolve the enquiry. Only if it does not exist, tick the confirmation and
choose *Send again*.

The application can only create a lead or a task. It never updates, merges, deletes, reassigns or
disqualifies a Dynamics record; "recommend owner assignment" is advice for you to act on in
Dynamics.

## Missing Leads

Sales enquiries with no Dynamics record, plus counts of those that **could not be verified** and
those **still inside the processing allowance**. A sudden rise usually means a form-to-CRM
automation has stopped: compare by original source on the Command Centre and tell the owner of that
automation.

## Dynamics Tasks

Enquiries needing follow-up, and findings across tasks: open leads with no task; overdue tasks;
tasks with no owner or an unsuitable owner; duplicate open tasks on one record; tasks outside the
allowed categories; tasks completed with no follow-up while the lead is still open; tasks not
linked to any record. These are findings, not changes.

## Duplicate Detection

- Enquiries seen through several channels (already grouped as one).
- **Uncertain groupings awaiting a decision** — a reviewer chooses whether two enquiries are the
  same. Two enquiries from one customer about different things, or at different times, are
  deliberately kept separate.
- **Possible duplicate Dynamics leads.**

Grouping happens only inside the application. Nothing in Dynamics is merged or deleted.

## Other pages you may use

| Page | For |
| --- | --- |
| Lead Reconciliation | Everything not yet confirmed as correctly handled; *Reconcile now* and *Historical reconciliation* (reviewers) |
| Validation Centre | Incomplete or invalid details, wrong field values, assignment problems |
| Monitoring | Health of every connection and of background jobs |
| Lead Sources (Source Connections) | Reviewers can *Check now* and import a CSV (3 MB limit) |

## Daily Reports

A report for the previous UTC day is generated each morning and emailed to the configured
recipients. It contains: total unique enquiries; figures by original source and by connection;
reconciled; missing records; missing tasks; potential duplicates; unassigned; overdue; source
failures; automation failures; approvals waiting; and each outstanding exception with its reason
and recommended action.

- If any source failed, the subject and body say **Incomplete**. Treat the figures as a minimum.
- The Daily Reports page keeps the history and, if your role may download customer data, offers a
  CSV download of each report.
- Reviewers can **Generate** a report for a chosen day, optionally emailing it.
- In a mock deployment the report is stored and nothing is emailed.

## A sensible daily routine

1. Command Centre — read the banners.
2. Approval Centre — decide pending actions; look at *Failed* and *Outcome unknown*.
3. Missing Leads and Dynamics Tasks — follow up what is outstanding.
4. Daily Reports — yesterday's report exists and is marked *Complete*.

## More in this release

A later change in this release adds service-level (SLA) tracking, notifications and a journey
timeline for each enquiry. They are documented in [AUTOMATION-RULES](AUTOMATION-RULES.md) and are
not described here.

## Added on 17 December 2026

- **Search** finds an enquiry by name, email address, company or reference across the last year. Save
  a search you use often; saved views are private to you.
- **Lead Assistant** answers questions such as "What is happening with ENQ-42?" or "Which leads are
  missing from Dynamics this week?". It answers only from what LeadFlow holds, lists the records it
  used, and cannot change anything. Answers marked "AI-generated" were worded by a language model:
  check the linked records before relying on them. Reviewers can turn an answer into a follow-up
  proposal, which waits in the Approval Centre like any other.
- **Executive Report** compares a period with the one before it. "Observed" figures are counted from
  records; "Estimate" is a calculation from an assumption shown on the page. Yellow notes at the top
  say when figures are incomplete.
- **Enrichment** on an enquiry's page gives hints about the email domain. They are unverified, never
  applied automatically, and a mail-server check never shows that a mailbox exists.
- **Validation results** may now include your organisation's own rules, with the rule's name, what
  was observed and what to do.
- **Your department.** If your account is limited to a department you see only its enquiries,
  approvals and alerts. Daily Reports and Dynamics-wide task findings are not available to you.
- All times are UK time.
- You can import an Excel workbook (`.xlsx`) as well as CSV on Lead Sources.

## Installing the app

You can add the application to your phone, tablet or computer so that it opens in its own window
with its own icon. Open the **install address** your administrator gave you (it ends in `/install`),
or choose **Install app** at the foot of the menu.

- **iPhone or iPad:** open the address in Safari, tap Share, then "Add to Home Screen".
- **Android:** open it in Chrome and tap "Install the app", or use the ⋮ menu and "Install app".
- **Windows or Mac:** open it in Edge or Chrome and select "Install the app", or the install icon
  at the right of the address bar. In Safari on a Mac, use File, then "Add to Dock".

On a phone the app has a bar at the foot of the screen for Home, Enquiries, Approvals, Alerts and
Search; everything else is under **Menu**. The app needs a connection and keeps nothing on your
device. It updates itself. Removing it deletes nothing from the system.

## Good to know

- Nothing here has yet been run against the organisation's live systems; see
  [PRODUCTION-READINESS](PRODUCTION-READINESS.md). Until that is done, treat figures from live
  connections with care and report anything that looks wrong.
- Recommendations are advice with evidence, not decisions. If the evidence does not convince you,
  reject the action or mark the enquiry for review.
