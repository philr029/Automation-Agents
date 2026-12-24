# Progress

State on 24 December 2026. Not deployed. All sample data is fictional.

## Feature status

**Working** means used through the interface and covered by tests or direct checks.

| Feature | Status |
|---|---|
| Public website, search data, sitemap, dark and light, installable app | Working |
| Ten free tools, contact, booking, consent, CRM capture | Working |
| Accounts, two-step sign-in, roles, invitations, sessions | Working |
| 17 assessments with blockers, history, review and comparison | Working. Requirements need expert sign-off |
| Evidence, controls, risks, actions, audits, policies, assets, suppliers, incidents, AI register | Working |
| 13 reports in four formats | Working |
| Academy: 38 courses, exams, assignment, refreshers, certificates | Working. Content needs expert sign-off |
| Course authoring | Working |
| Assistant with built-in answers | Working |
| Workflows, calendar, notifications | Working. Need the scheduled job when hosted |
| Support centre and helpdesk | Working |
| Admin: leads, pipeline, proposals, contracts, invoices, projects, expenses, finance, content, prices | Working |
| Data export and deletion, retention, backup and restore | Working |
| Interactive product demonstrations on the website | Demonstration, labelled |
| Google Workspace checks | Demonstration, labelled |
| Microsoft 365 checks | Needs credentials. Sample data until then |
| Microsoft and Google sign-in | Needs credentials |
| Subscription payments | Needs a Stripe test key. Simulated checkout until then |
| Outgoing email | Needs credentials. Captured in the outbox until then |
| Assistant with an outside AI model | Needs credentials |
| Malware scanning | Needs a scanner. Files say "not scanned" |
| Supabase Storage | Needs credentials. Local disk until then |
| Cross-framework mappings | Incomplete: 40 drafts, none verified |
| SharePoint, Outlook, Teams, Dynamics, Xero, Calendly, Zoom, Slack | Not built, marked planned |
| Course and help videos | Not made |
| Native apps | Not built |

## Continue from here

1. `npm run db:local && npm run db:reset && npm run dev`
2. Read CLAUDE.md, then take the first open item in TASKS.md.
3. When credentials arrive, test one integration at a time and update this table and INTEGRATIONS.md.

Branch: `claude/eager-babbage-38d4yn`.
