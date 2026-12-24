# Changelog

## 0.1.0, 24 December 2026

First complete build. Not deployed.

- Brand, Figma file, design tokens and components
- Public website, 10 free tools, 12 articles, 20 help articles
- 17 assessments: Cyber Essentials, Plus, nine ISO standards and AI
- Evidence, controls, risks, actions, audits, policies, assets, suppliers, incidents and AI use cases
- 13 reports in PDF, DOCX, XLSX and CSV
- 38 courses with exams and certificates that can be checked publicly
- Assistant, workflows, calendar, notifications, support
- Admin portal for sales, delivery, finance, content and prices
- Microsoft 365 checks, sign-in providers, webhooks and Stripe test mode, not yet tested with real accounts
- Tests, encrypted backups, restore drill, CI

### Fixed during testing
- Files over 10 MB failed to upload on any host, although the app promised 25 MB. Large files now go in small parts, with progress and retries
- Backups made with PostgreSQL tools newer than the server could not be restored to it. The scripts now say so
- Hero and price rows were wider than small screens
- A deletion promise had no code behind it. The scheduled job now erases organisations after 30 days
- Demo mode skipped two-step setup for every administrator. It now applies to demo accounts only
- Demo policies showed an approved version before approval
- Booking offered bank holidays
- Dependency alerts for unzipper and uuid
