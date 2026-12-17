# Production readiness

Target: operational in **January 2027**. Status as of this build: the application is complete and
tested on synthetic data; **no integration has been connected to a real system and nothing has been
deployed**. The checklist below is what stands between this build and production. Nothing on it should
be skipped to meet the date.

## Phases

### Phase 1 — Core reconciliation, read-only (build: done · validation: outstanding)

Delivered: connector architecture; unified model; ingestion and de-duplication; correlation;
classification; Dynamics snapshot; reconciliation with 16 explained statuses; missing-lead and
missing-task detection; task monitoring; dashboard and all pages; source monitoring; daily report;
audit log; roles; mock connectors; 42 automated tests.

Exit criteria:
- [ ] Test environment deployed (DEPLOYMENT.md)
- [ ] Each connector verified against its real system (TESTING.md steps 1–5); every ⚠ item in INTEGRATIONS.md closed
- [ ] Dataverse metadata inspected; mappings in DATA-MAPPING.md confirmed by the Dynamics owner
- [ ] Email templates match the organisation's real notification emails
- [ ] Departments, owner lists and integration-user ids configured
- [ ] Two-week parallel run: daily report agrees with the manual check; thresholds tuned; false positives/negatives recorded and acceptable to sales management

### Phase 2 — Recommendations and approvals (build: done · rollout: outstanding)

Delivered: automation rules; dry-run; review queue; approvals; execution log; retries; emergency stop.

Exit criteria:
- [ ] Rules run in dry-run for two weeks and the log matches what staff would have done
- [ ] Reviewers trained; approval responsibilities assigned
- [ ] Dry-run switched off so proposals require approval (still no Dynamics writes)

### Phase 3 — Approved writes to Dynamics (build: done · must not be enabled yet)

Delivered: gated, idempotent create-lead and create-task.

Exit criteria:
- [ ] Sandbox testing of writes complete (TESTING.md step 7), including interrupted execution
- [ ] Custom security role extended with create privileges, reviewed by security
- [ ] Written business approval naming who may approve actions
- [ ] `DYNAMICS_WRITE_ENABLED=true` set in production by change control; in-app switch turned on by an administrator
- [ ] First week: every executed action checked in Dynamics

Optional, any time after Phase 1 and separate approval: AI suggestions.

## Go-live checklist

Added December 2026 (details and owners in [BACKLOG](BACKLOG.md)):

- [ ] SLA targets, working hours and next year's bank holidays agreed and entered
- [ ] Users assigned to the six app roles; export and audit roles limited to those who need them
- [ ] Separate Entra app registration for background access
- [ ] Alert recipients set; email alert delivery tested from a non-mock deployment
- [ ] Audit-log retention period decided
- [ ] Emergency stop tested by an automation administrator and released by a system administrator
- [ ] Platform timer calls the scheduler at least every five minutes
- [ ] DAST scan run and findings resolved


**Security and compliance**
- [ ] DPIA completed; processing recorded; retention periods agreed with the DPO
- [ ] Application permissions verified: mailbox scope via Exchange RBAC (`Test-ServicePrincipalAuthorization`), no tenant-wide mail grant, Dataverse custom role, no admin roles
- [ ] Certificate credential in use; secrets in Key Vault; rotation schedule set
- [ ] Independent security review / penetration test; DAST scan run and findings fixed
- [ ] WAF / network restrictions in place; webhook paths reachable only as intended
- [ ] App role assignment required; users and groups assigned; leavers process covers LeadFlow
- [ ] `audit_log` UPDATE/DELETE revoked for the application role; log forwarding decided

**Automation suite**
- [ ] Each integration in use shows *healthy* from a real connectivity check; provider request formats marked ⚠ confirmed
- [ ] AI provider approved, recorded as a processor, region confirmed; or AI left switched off
- [ ] Testing Centre regression pack passes in the test environment with production-like settings
- [ ] Every workflow promoted to production was run in testing against sandbox data and reviewed by a second administrator
- [ ] Workflow webhook secrets set; unused webhook-triggered workflows paused
- [ ] Official PR AI logo files placed in `public/brand/`
- [ ] Alerts on dead-lettered runs and failing integrations

**Operations**
- [ ] Availability test on `/api/health`; alert on failing sources and on scheduler inactivity
- [ ] Backup restore tested
- [ ] Runbook owner and out-of-hours expectations agreed
- [ ] Rollback rehearsed (slot swap / previous revision; emergency stop)
- [ ] No mock source exists in production (the application refuses to create one; confirm none was migrated)

**Business**
- [ ] Sales management sign-off on the parallel run results
- [ ] Report recipients confirmed
- [ ] Process agreed for new forms and landing pages to be registered before launch

## Suggested timeline to January 2027

| When | Milestone |
| --- | --- |
| Week 1 | Request access: Dynamics sandbox + application user, test mailbox + Exchange role, Freshdesk API key, WordPress staging, Leadpages test webhook. Start the DPIA. |
| Weeks 1–2 | Deploy the test environment. Verify connectors one by one; close the ⚠ items. |
| Weeks 2–4 | Read-only parallel run in test, then production read-only. Tune. Security review and scan. |
| Weeks 4–5 | Phase 2: rules in dry-run, then approvals. Reviewer training. |
| After sign-off | Phase 3 in sandbox, then production by change control. |

The dates are tight. The critical path is access to real environments (risk 17), not software.
