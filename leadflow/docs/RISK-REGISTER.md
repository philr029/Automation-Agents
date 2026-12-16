# Risk register

Likelihood / impact: L low, M medium, H high. Owner roles are suggestions for the organisation to assign.

| # | Risk | L | I | Mitigation in place | Remaining action | Owner |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Live connectors behave differently from the documentation they were written against (none has been run against a real system) | H | H | Connectors fail loudly; mock/live separation; metadata inspection | Complete "Testing against real systems" for every connector before relying on any figure | Integration lead |
| 2 | Leadpages signature header and payload keys unconfirmed; REST API not implemented | H | M | URL-token fallback; CSV import; notification-email path | Capture a test delivery; confirm plan includes webhooks; decide whether CSV back-fill is acceptable | Marketing systems owner |
| 3 | A failed integration is read as "no missing leads" | M | H | Failures never return empty; "unknown" counts; incomplete-report marking; `source_unavailable` status | Add platform alerting (availability test + alert on failed sources) | Operations |
| 4 | False "missing lead" (lead exists but was not matched) wastes sales time | M | M | Multi-signal scoring; review band; evidence shown; configurable thresholds | Tune during the parallel run; configure `sourceIdField` if a submission id is stored on leads | Sales operations |
| 5 | False "reconciled" (wrong lead matched) hides a lost enquiry | L | H | Time window required; one lead per enquiry; email alone never matches | Sample-check reconciled enquiries weekly during the parallel run | Sales operations |
| 6 | Duplicate or unwanted records created in Dynamics | L | H | Writes off by default; three gates + human approval; idempotency key; pre-write re-check; Dynamics duplicate detection not suppressed; no merge/delete code | Enable writes in sandbox first; business sign-off before production | Dynamics owner |
| 7 | Over-privileged application identity (tenant-wide mail access, admin role in Dataverse) | M | H | Design requires Exchange RBAC scope and a custom security role; documented | Security team verifies the actual grants before go-live | Security |
| 8 | Personal data held longer or more widely than needed | M | M | Field allow-lists; unmatched mail not stored; retention job; payload redaction | Complete DPIA; confirm retention periods with the DPO | DPO |
| 9 | Prompt injection or malicious content in emails, forms and tickets | M | M | Text-only rendering; deterministic parsing; AI off by default, schema-validated, advisory only | Keep AI off until security approves the specific Azure OpenAI resource | Security |
| 10 | Webhook endpoint abused (spoofing, replay, flooding) | M | M | Signatures, replay table, size limit, rate limit, generic errors, audit | Put WAF rate limits in front; Freshdesk/Leadpages rely on a shared secret/token — rotate periodically | Security |
| 11 | Credential leak | L | H | AES-GCM at rest; Key Vault; write-only UI; nothing secret in logs | Certificate credential for Entra; rotation schedule | Operations |
| 12 | Scheduler stops and nobody notices | M | H | Monitoring shows overdue checks and worker activity; stuck jobs are re-queued | External availability test and alert on "not synchronising" | Operations |
| 13 | Vendor API change or rate-limit tightening | M | M | Per-connector isolation; throttling honoured; errors surfaced | Subscribe to vendor change notices; review connectors quarterly | Integration lead |
| 14 | WordPress plugin conflict or site security plugin blocks the route | M | M | Read-only, single route, standard permission callback; health route | Test on staging for each site; add the plugin to the site's update testing | Web team |
| 15 | New form or email layout silently unparsed | M | M | Low-confidence flag; manual-review status; unknown mail ignored rather than misread | Change process: new forms are registered in LeadFlow before launch | Marketing |
| 16 | Single instance failure | L | M | Stateless web tier; database is the only state; restart resumes from checkpoints | Decide availability target; add a second instance + external timer if needed | Operations |
| 17 | Timeline: January 2027 readiness with integrations still untested | H | H | Phased plan; core works end to end on mock data | Start environment access requests immediately (see PRODUCTION-READINESS) | Project sponsor |
| 18 | Staff treat recommendations as decisions | L | M | Explanations and evidence on every item; approvals named and audited | Short training for reviewers | Sales management |
| 19 | Audit log tampering by a database administrator | L | M | Hash chain detects it | Revoke UPDATE/DELETE for the app role; forward to SIEM | Security |
| 20 | Dependency vulnerability | M | M | Small dependency set; `npm audit` in CI (0 findings at build time) | Enable automated dependency updates | Engineering |
