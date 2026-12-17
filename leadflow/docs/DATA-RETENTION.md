# Data retention

What LeadFlow stores, for how long, and what removes it. Periods are settings (Settings → `retention`)
and the defaults below are starting points: the organisation's data-protection owner should confirm
them before go-live. Nothing here is a statement of UK GDPR compliance.

The retention job runs once a day and writes an audit entry with the counts (never the content).

| Data | Contains personal data | Default | What happens |
| --- | --- | --- | --- |
| Enquiries, with their events, matches, proposals and history | Yes | 730 days from submission (`enquiryDays`, minimum 30) | Deleted |
| Raw source payloads on events | Yes | 180 days (`eventPayloadDays`, minimum 7) | Payload replaced with a redaction marker; the event row, ids and timestamps stay so de-duplication keeps working |
| Dynamics snapshots (leads, tasks, owners) | Yes | 30 days since last seen (`crmSnapshotDays`) | Deleted. Dynamics stays the system of record |
| Daily reports | Yes (outstanding enquiries by contact name) | Same as enquiries | Deleted |
| Workflow runs and step history | Possibly | 180 days, or the enquiry period if shorter | Deleted |
| Notifications | No (references only) | 180 days after acknowledgement | Deleted. Open alerts are kept |
| Usage metering | No | 400 days | Deleted |
| Audit log | Actor names and record references | Kept (`auditDays` = 0) | When `auditDays` is set, entries older than that are removed oldest-first and a hash anchor is stored so the rest of the chain still verifies. Nothing is removed if the chain does not verify. Export the log to CSV first if an archive is required |
| Lead Assistant questions and answers | Possibly (whatever the person typed) | 90 days | Deleted. Visible only to the person who asked |
| Incidents (connection outages) | No | 400 days after they close | Deleted |
| Enrichment hints | Email domain, guessed company | With the enquiry | Deleted with the enquiry |
| Saved views | Search text the person typed | Until the person removes them | Not pruned |
| Sessions | User name, email, roles, departments | 8 hours of validity; row kept 30 days | Cookie expires; an administrator can end a session early; the row is deleted 30 days after expiry |
| WordPress site request nonces | No | 24 hours | Deleted |
| WordPress site reports (plugin errors) | Should not: plugins are told not to send visitor data | 90 days | Deleted |
| Catalogue records read from Dynamics (courses, prices, course dates) | No | While the mapping exists; replaced at each sync | Overwritten |
| Catalogue sync results | No | 90 days | Deleted |
| Booking requests (name, email, telephone, organisation) | Yes | 1 year; an administrator can remove the contact details earlier | Deleted, or contact details replaced |
| Customer portal access list (email, organisation) | Yes | Until an administrator removes it | Deleted |
| Website enquiries held in the Lead Capture plugin's queue (on the WordPress site) | Yes | Until delivered, then the number of days set in the plugin | Deleted |
| Discovered Dataverse table and column definitions | No (structure only, no records) | Until the next discovery replaces them | Replaced |
| Set-aside background jobs | Payload references only | 30 days | Deleted |
| Connector secrets | No | Until replaced or the source is deleted | Stored encrypted |

## Not stored

- Mailbox content beyond the messages that match a parser rule for an enquiry mailbox.
- Email attachments.
- Synthetic test leads from the Testing Lab.
- Prompts or responses of AI calls (only token counts are metered).

## Requests from individuals

To erase one person's data before the period ends: find their enquiries (Search, by email address),
open each one and use **Erase this enquiry** (system administrators only; typed confirmation and a
reason are required).

Erasing removes the enquiry, its proposals, workflow runs and alerts. Its source events are kept as
tombstones holding only the source's record id, source, channel and time, so the same record is not
imported again at the next poll. The audit log records that ENQ-n was erased, by whom and the reason.

What erasing does **not** do:

- It does not touch Dynamics 365, the mailbox, Freshdesk, WordPress or Leadpages. Handle those there.
- Earlier audit entries about the enquiry remain. They hold ids and decisions, not contact details,
  with one exception: a reviewer's free-text note (for example when resolving) is stored in the audit
  entry as typed. If a note contains personal details, it stays until audit retention removes it.
- Stored daily reports that listed the enquiry keep their line until the report is deleted by
  retention or regenerated.
- Lead Assistant history may mention the reference (never contact details) until it expires.
- Backups keep it for as long as the backup lasts.

## Backups

Backups keep deleted data for as long as the backup lasts. Set backup retention with that in mind
(BACKUP-RECOVERY.md).
