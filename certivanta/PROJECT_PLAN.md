# Project plan

## Aim

Sell preparation services, training and software to UK organisations of 5 to 500 people from one platform, with recurring income from subscriptions and managed support.

## Phases

| Phase | Scope | State |
|---|---|---|
| 1 | Research, brand, Figma, architecture | Done |
| 2 | Public website, forms, free tools | Done |
| 3 | Sign-in, database, organisations, permissions | Done |
| 4 | Cyber Essentials, ISO 9001 and AI maturity assessments | Done |
| 5 | Evidence, actions, risks, reports | Done |
| 6 | Consultant portal, CRM, bookings, proposals, admin | Done |
| 7 | Academy: 3 flagship and 35 further courses | Done, needs expert review before sale |
| 8 | Remaining ISO modules and evidence mapping | Done, 40 mappings still draft |
| 9 | Assistant, policy drafting, workflows | Done |
| 10 | Microsoft 365 and subscription billing | Code done, needs credentials to prove |
| 11 | Security, accessibility and performance testing | Automated checks done, independent test outstanding |
| 12 | Deployment preparation and documents | Prepared, nothing published |

## Decisions that shaped the build

| Decision | Reason |
|---|---|
| Isolation in PostgreSQL row-level security, not only in code | A missed filter in a page cannot leak another customer's data |
| Own email sign-in on PostgreSQL instead of Supabase Auth | Works on any PostgreSQL host and can be fully tested offline. Supabase remains a supported database and file host |
| Own components instead of shadcn/ui | Smaller, and the design needed few of its parts |
| The assistant works with no AI provider | No cost, no data leaves, and answers are always cited. A provider is optional |
| Content in versioned files, business data in the database | Changes to requirements are reviewed like code |
| Every email goes to an outbox | Nothing can be sent by accident |

## Gates before launch

1. Name decision (BUSINESS_PLAN.md).
2. Named consultant reviews requirements, courses and policies (CONTENT_REGISTER.md).
3. Legal adviser reviews privacy, terms, contracts and processor terms (PRIVACY.md).
4. Independent security test (SECURITY.md).
5. Hosting, email, scanning and backups configured (DEPLOYMENT.md).
