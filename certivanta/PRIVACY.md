# Privacy

The website's privacy, cookie and terms pages are **drafts for a qualified adviser**. This file describes what the software does.

## Roles

Certivanta is controller for enquiries, bookings, accounts and its own business records. For content that customers put in their workspace it is expected to be processor, which needs a written agreement. No template agreement has been written.

## What is held

| Data | Why | Kept for |
|---|---|---|
| Enquiry: name, email, company, answers | Reply, send a requested report | 24 months, then deleted by the scheduled job. Enquiries that became customers are kept until you delete them |
| Marketing choice | Separate, optional, unticked by default | With the enquiry |
| Account: name, email, password hash | Sign-in | Until removed |
| Sessions: hashed token, address, browser | Security | 30 days after they expire |
| Workspace records and files | The service | Until the customer deletes them |
| Training results and certificates | The service, public checks | With the workspace |
| Audit log | Accountability | Set by each organisation |
| Notifications | Reminders | 180 days |
| Page views | Counts by page and source, no cookies or identifiers | See the analytics page |

The scheduled job must run for these deletions to happen.

## Rights

- **Copy**: an administrator can export the whole organisation as JSON, and each register as XLSX or CSV.
- **Deletion**: an administrator requests it in Settings. After 30 days the job erases the organisation, its files, and accounts that belong to no other organisation. It can be cancelled before then. Backups keep the data until they expire, so set a backup lifetime.
- **Other requests** need a person. Complaints must be acknowledged within 30 days (reported in force from 19 June 2026, check with the ICO).

## Certificate checks

The public page shows a shortened name, the course, the date and whether the certificate is valid. It does not show the employer or email.

## Assistant

By default nothing leaves the platform. With an outside provider, the question and matching records are sent after names, emails, phone, National Insurance and card numbers are replaced. Free text can still identify someone, so customers must be told, and each organisation can turn the assistant off.

## Before launch

- Register with the ICO and pay the fee if it applies.
- Write the processor agreement and the list of subprocessors.
- Complete an impact assessment for the assistant.
- Confirm hosting regions and transfer terms.
- Have an adviser review the three public pages.
