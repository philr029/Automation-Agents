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
| Audit log | Actor names and record references | **Not pruned** | Kept indefinitely. A period must be decided (BACKLOG item 9); because the log is hash-chained, pruning has to archive and re-anchor rather than delete rows |
| Sessions | User name, roles | 8 hours | Cookie expires |
| Connector secrets | No | Until replaced or the source is deleted | Stored encrypted |

## Not stored

- Mailbox content beyond the messages that match a parser rule for an enquiry mailbox.
- Email attachments.
- Synthetic test leads from the Testing Lab.
- Prompts or responses of AI calls (only token counts are metered).

## Requests from individuals

To erase one person's data before the period ends: find their enquiries (All Enquiries, search by
email), and have a system administrator delete them from the database, then record the request
outside LeadFlow. There is no in-app erase button yet. Dynamics, the source systems and mailbox
copies are outside LeadFlow and must be handled there.

## Backups

Backups keep deleted data for as long as the backup lasts. Set backup retention with that in mind
(BACKUP-RECOVERY.md).
