# Data mapping

## Unified enquiry model

One **enquiry** is one request from one person, however many systems reported it. Each report is a
**source event**. Provenance records which event supplied each field; `inferred` lists any field that
was derived instead of supplied.

| Enquiry field | Meaning |
| --- | --- |
| `ref` | Sequential reference shown as ENQ-n |
| `originalSource` | Where the customer actually submitted: wordpress_form, leadpages, freshdesk, direct_email, referral_partner, webhook, csv |
| `ingestionChannel` | How LeadFlow first learned of it: flamingo, cf7_webhook, graph_mail, freshdesk_api, leadpages_webhook, webhook, csv |
| `website`, `formName` | Site host and form / landing page title |
| `contactName`, `email`, `phone`, `company` | As submitted (normalised copies are kept for matching) |
| `description`, `productService` | Enquiry text and stated interest |
| `department` | From the source's configured department or keyword rules |
| `submittedAt`, `ingestedAt` | When the customer submitted; when LeadFlow received it |
| `campaign` | `utm_*` and campaign values |
| `consent` | Consent / acceptance values as submitted |
| `category`, `categoryConfidence` | Classification |
| `status`, `explanation`, `evidence`, `recommendation`, `flags` | Reconciliation outcome |
| `validation` | Per-field checks: email format, UK/international phone format, name, description, contactable |
| `dynamicsLeadId`, `dynamicsContactId`, `dynamicsAccountId`, `dynamicsTaskIds`, `assignedOwner` | Matched Dynamics records |
| `matchConfidence` | 0–1 score of the lead match |
| `resolvedAt`, `resolvedBy`, `resolution` | Reviewer decision |

**Original source precedence.** When several events describe one enquiry the original source is the
most specific system of entry: a form, landing-page or ticket record outranks the notification email
about it. The email remains attached as a "duplicate notification".

## Source → enquiry

### WordPress (Flamingo / Contact Form 7, via plugin)

| Plugin field | Enquiry field | Note |
| --- | --- | --- |
| `id` | event id `flamingo:{id}`; ref `flamingoId` | |
| `hash` | ref `cf7Hash` | Shared by the CF7 push event and the Flamingo message |
| `form_title` / `channel` | `formName` | |
| `submitted_at` | `submittedAt` | UTC |
| `from_name`, `from_email` | `contactName`, `email` | Used when the form fields do not supply them |
| `fields.*` | name, email, phone, company, description, product, consent, UTM | By conventional field name (`your-name`, `your-email`, `your-tel`, `your-message`, …) |
| `url` | page URL (event meta) | |
| `status` | flag `mail_failed` when `mail_failed` | |
| `spam` | category spam | |
| `consent` | `consent` | |

### Microsoft 365 notification emails

Parsed with configurable templates (`emailTemplates`): a template matches on sender / subject / body
patterns and extracts fields with anchored patterns. Defaults cover Contact Form 7's standard mail
layout, Leadpages lead notifications and Freshdesk ticket notifications.

| Message property | Use |
| --- | --- |
| `internetMessageId` | Event id |
| `receivedDateTime` | `submittedAt` when the body carries no submission time (marked inferred) |
| `from`, `subject` | Template matching; event meta (`notificationSender`, `subject`) |
| body text | Field extraction; extraction confidence is recorded and low confidence is flagged |
| Reply-To / extracted email | Customer email — the sending website address is never treated as the customer |

### Freshdesk ticket

| Ticket field | Enquiry field |
| --- | --- |
| `id` | event id; ref `freshdeskTicketId`; link to the ticket |
| `subject` | `formName` / product hint |
| `description_text` | `description` |
| `requester.name/email/phone/mobile` | contact |
| `created_at` | `submittedAt` |
| `type`, `tags`, `spam` | classification inputs |
| `status`, `priority`, `source`, `group_id`, `responder_id`, `updated_at` | event meta |
| `custom_fields` | event meta, allow-listed names only |

### Leadpages webhook / custom webhook / CSV

Mapped by conventional field name (case and nesting insensitive):

| Recognised names | Enquiry field |
| --- | --- |
| `email`, `e_mail`, `email_address` | email |
| `phone`, `tel`, `telephone`, `mobile`, `phone_number` | phone |
| `name`, `full_name` or `first_name` + `last_name` | contactName |
| `company`, `company_name`, `organisation`, `business` | company |
| `message`, `enquiry`, `comments`, `description`, `details`, `notes` | description |
| `product`, `service`, `subject`, `interest`, `topic` | productService |
| `form`, `form_name`, `form_title` | formName |
| `page`, `page_name`, `landing_page`, `page_url`, `url` | website / page |
| `id`, `submission_id`, `lead_id`, `uuid`, `entry_id` | event id and ref `submissionId` |
| `timestamp`, `submitted_at`, `created_at`, `date` | submittedAt (else receipt time, marked inferred) |
| `utm_source` … `utm_content`, `campaign` | campaign |
| `consent`, `gdpr`, `marketing_consent`, `opt_in` | consent |

Anything else is discarded.

## Dynamics 365 → snapshot

| Table | Columns read |
| --- | --- |
| lead | leadid, fullname, emailaddress1, telephone1, mobilephone, companyname, subject, description, createdon, modifiedon, statecode, leadsourcecode, ownerid, parentcontactid, parentaccountid, and the configured source-id column |
| task | activityid, subject, description, scheduledend, actualend, statecode, prioritycode, category, createdon, regardingobjectid, ownerid |
| contact | contactid, fullname, emailaddress1, telephone1, createdon, parentcustomerid |
| account | accountid, name, emailaddress1, telephone1, createdon |
| systemuser / team | id, name, disabled flag, business unit |

State values used: lead `statecode` 0 open, 1 qualified, 2 disqualified; task `statecode` 0 open,
1 completed, 2 cancelled; task `prioritycode` 0 low, 1 normal, 2 high.

## Enquiry → Dynamics (approved actions only)

**Create lead**

| Dynamics column | Value |
| --- | --- |
| firstname, lastname | Split from the contact name (last name falls back to the email address) |
| emailaddress1, telephone1, companyname | As submitted |
| subject | Rule template, default "{form} enquiry (ENQ-n)" |
| description | Enquiry text (first 1,900 characters) |
| configured source-id column | `ENQ-n`, only if `crm.sourceIdField` is set |

**Create task**

| Dynamics column | Value |
| --- | --- |
| subject, description | Rule templates |
| scheduledend | Now + `dueInHours` |
| prioritycode | Rule `priority` (0/1/2) |
| category | Rule `category` |
| regardingobjectid | The matched lead, contact or account |
| ownerid | Rule `ownerId` / `ownerType` when given; otherwise Dynamics' default (the application user) |

Confirm these mappings with the Dynamics owner before any write is enabled — especially required
custom columns and business rules on the lead form.
