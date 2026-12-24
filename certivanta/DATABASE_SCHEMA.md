# Database schema

PostgreSQL 16. Migrations in `db/migrations` run in order and are recorded, so each runs once.

## Roles

| Role | Used for | Row-level security |
|---|---|---|
| `certivanta_app` | Every signed-in page, export and assistant question | Always applies |
| `certivanta_owner` | Migrations, sign-in, public forms, marking, jobs | Bypassed |

## How isolation works

Each transaction sets the user and organisation. SQL functions `app_user()`, `app_org()`, `app_role()` and `app_platform_role()` look up the real membership from those values, so a made-up role has no effect. Policies compare `org_id` with `app_org()` and check the role. With nothing set, every table is empty.

- Registers are created by `make_register()`, which gives them the same columns, policies and references.
- Foreign keys between customer tables include `org_id`, so a record cannot point into another organisation.
- `audit_log` can be added to and read, but not changed or deleted by the app role.
- Integration secrets are encrypted, and the app role has no right to read that column.
- Exam attempts and certificates are written only by the marking service.

Run `npm run docs` after a migration.

<!-- generated below by npm run docs -->

## Tables (70)

RLS with no policy means the restricted role can read nothing.

| Table | RLS | Policies | Columns |
|---|---|---|---|
| actions | on | 3 | id, org_id, ref, title, detail, priority, status, due_date, root_cause, source_type, source_id, completed_at, verified_by, owner_id, created_by, created_at, updated_at, archived_at |
| ai_messages | on | 2 | id, org_id, user_id, role, content, sources, provider, tokens_in, tokens_out, cost_pence, created_at, proposal |
| ai_use_cases | on | 3 | id, org_id, ref, title, department, technology, vendor, purpose, data_involved, personal_data, risk_class, approval, human_oversight, dpia_status, eu_exposure, review_date, annual_benefit, annual_cost, status, owner_id, created_by, created_at, updated_at, archived_at |
| assessment_answers | on | 3 | assessment_id, org_id, question_id, answer, note, assessor_comment, verified, updated_by, updated_at |
| assessment_versions | on | 3 | id, org_id, assessment_id, version, reason, answers, result, created_by, created_at |
| assessments | on | 3 | id, org_id, ref, framework, framework_version, title, scope, status, previous_id, reviewer_comment, score, completeness, confidence, blockers, created_by, submitted_by, submitted_at, approved_by, approved_at, created_at, updated_at, archived_at |
| assets | on | 3 | id, org_id, ref, name, type, quantity, vendor, version, department, location, in_scope, supported_until, last_patched, auto_update, firewall_on, malware_protection, encrypted, mfa_enforced, admin_account, data_held, status, notes, owner_id, created_by, created_at, updated_at, archived_at, classification |
| attempts | on | 1 | id, org_id, enrolment_id, answers, score, passed, at |
| audit_items | on | 4 | id, org_id, audit_id, position, question, reference, result, notes, evidence_note, interviewee, updated_at |
| audit_log | on | 2 | id, org_id, user_id, actor, action, entity, entity_id, detail, at |
| audits | on | 3 | id, org_id, ref, title, type, framework, objective, scope, criteria, lead_auditor_id, auditee_department, planned_start, planned_end, status, independence_confirmed, conflict_note, summary, conclusion, closed_by, closed_at, owner_id, created_by, created_at, updated_at, archived_at |
| auth_tokens | on | 0 | id, kind, token_hash, email, user_id, org_id, role, created_at, expires_at, used_at |
| bookings | on | 1 | id, ref, name, email, company, service, starts_at, minutes, status, notes, assignee_id, created_by, created_at, updated_at, archived_at |
| certificates | on | 1 | id, code, org_id, enrolment_id, person_name, course_title, score, issued_on, expires_on, revoked_at |
| clients | on | 1 | id, ref, name, org_id, contact_name, contact_email, industry, status, acquired_on, churned_on, notes, assignee_id, created_by, created_at, updated_at, archived_at |
| contracts | on | 1 | id, ref, title, client_name, starts_on, ends_on, value, notice_days, status, notes, assignee_id, created_by, created_at, updated_at, archived_at |
| controls | on | 3 | id, org_id, ref, title, description, status, frequency, last_reviewed, next_review, question_ids, owner_id, created_by, created_at, updated_at, archived_at |
| courses | on | 3 | slug, title, category, status, version, price_pence, pass_mark, refresher_months, max_attempts, minutes, flagship, content, updated_by, updated_at |
| deals | on | 1 | id, ref, title, client_name, lead_id, stage, service, value, probability, expected_close, closed_on, lost_reason, notes, assignee_id, created_by, created_at, updated_at, archived_at |
| enrolments | on | 3 | id, org_id, person_id, course_slug, mandatory, due_date, status, score, assigned_by, created_at, started_at, completed_at, refresher_due, archived_at |
| evidence | on | 3 | id, org_id, ref, title, description, kind, file_id, url, collected_on, expires_on, status, question_ids, owner_id, created_by, created_at, updated_at, archived_at, classification |
| expenses | on | 1 | id, ref, supplier, category, service, amount, spent_on, notes, assignee_id, created_by, created_at, updated_at, archived_at |
| files | on | 3 | id, org_id, name, mime, size, sha256, storage_key, scan_status, text_content, uploaded_by, created_at |
| findings | on | 3 | id, org_id, ref, title, audit_id, type, detail, reference, correction, root_cause, due_date, status, follow_up_on, closure_note, closed_by, closed_at, owner_id, created_by, created_at, updated_at, archived_at |
| incidents | on | 3 | id, org_id, ref, title, type, severity, occurred_at, detail, personal_data, regulator_assessed, containment, root_cause, lessons, status, reported_by, closed_at, owner_id, created_by, created_at, updated_at, archived_at |
| integration_checks | on | 3 | id, org_id, provider, check_key, label, value, status, detail, is_mock, at |
| integrations | on | 3 | org_id, provider, mode, status, settings, secret, connected_by, last_sync_at, last_error |
| invoices | on | 1 | id, ref, client_name, org_id, service, description, net, vat_rate, vat, gross, third_party, status, issued_on, due_on, paid_on, provider_ref, assignee_id, created_by, created_at, updated_at, archived_at |
| leads | on | 1 | id, ref, name, email, company, phone, employees, source, interest, message, score, status, marketing_consent, consent_at, assessment, notes, delete_after, assignee_id, created_by, created_at, updated_at, archived_at |
| lesson_progress | on | 2 | org_id, enrolment_id, lesson_slug, completed_at |
| management_reviews | on | 3 | id, org_id, ref, title, framework, held_on, attendees, inputs, decisions, next_review, status, owner_id, created_by, created_at, updated_at, archived_at |
| mapping_reviews | on | 2 | theme, verified_by, verified_name, note, verified_at |
| memberships | on | 2 | user_id, org_id, role, active, created_at |
| notifications | on | 2 | id, org_id, user_id, title, body, href, read_at, created_at |
| objectives | on | 3 | id, org_id, ref, title, framework, metric, unit, target, current, due_date, status, owner_id, created_by, created_at, updated_at, archived_at |
| org_frameworks | on | 4 | org_id, code, scope, scope_exclusions, owner_id, target_date, renewal_date, certification_body, status, created_at |
| organisations | on | 2 | id, name, slug, industry, employee_count, is_demo, plan, brand_colour, retention_months, risk_escalation_score, ai_enabled, ai_monthly_messages, require_mfa, dashboard_widgets, created_at, deletion_requested_at |
| outbox | on | 0 | id, org_id, recipient, subject, body, status, created_at, attempts |
| page_views | on | 1 | day, path, source, views |
| people | on | 3 | id, org_id, ref, name, email, department, job_title, user_id, started_on, status, created_by, created_at, updated_at, archived_at |
| policies | on | 4 | id, org_id, ref, title, category, template, body, status, version, review_date, requires_ack, ai_assisted, approved_by, approved_at, published_at, owner_id, created_by, created_at, updated_at, archived_at |
| policy_acks | on | 2 | org_id, policy_id, version, person_id, user_id, at |
| policy_versions | on | 3 | id, org_id, policy_id, version, title, body, change_note, approved_by, created_by, created_at |
| price_items | on | 1 | code, name, category, amount, unit, from_price, description, features, active, position, updated_at |
| projects | on | 1 | id, ref, title, client_name, service, starts_on, due_on, budget_days, used_days, status, notes, assignee_id, created_by, created_at, updated_at, archived_at |
| proposals | on | 1 | id, ref, title, kind, client_name, client_email, summary, items, third_party_note, vat_rate, status, valid_until, assignee_id, created_by, created_at, updated_at, archived_at |
| rate_limits | on | 0 | key, window_start, count |
| record_links | on | 4 | org_id, a_type, a_id, b_type, b_id, created_by, created_at |
| ref_counters | on | 0 | org_id, prefix, value |
| reports | on | 3 | id, org_id, ref, type, title, version, status, snapshot, approved_by, approved_at, created_by, created_at, archived_at |
| response_templates | on | 1 | id, ref, title, body, assignee_id, created_by, created_at, updated_at, archived_at |
| risk_history | on | 1 | id, org_id, risk_id, inherent, residual, status, note, changed_by, at |
| risks | on | 3 | id, org_id, ref, title, description, category, likelihood, impact, existing_controls, residual_likelihood, residual_impact, inherent_score, residual_score, treatment, treatment_plan, acceptance_note, accepted_by, accepted_at, review_date, status, escalated_at, owner_id, created_by, created_at, updated_at, archived_at |
| schema_migrations | **off** | 0 | name, applied_at |
| service_incidents | on | 1 | id, title, component, impact, status, body, started_at, resolved_at |
| sessions | on | 0 | id, token_hash, user_id, org_id, mfa_passed, ip, user_agent, created_at, last_seen_at, expires_at, revoked_at |
| settings | on | 1 | key, value, updated_at |
| site_content | on | 1 | key, value, label, updated_by, updated_at |
| subscriptions | on | 1 | id, org_id, client_name, plan, monthly, status, started_on, ended_on, provider, provider_ref |
| suppliers | on | 3 | id, org_id, ref, name, service, criticality, data_access, contact_email, certifications, contract_end, review_date, rating, notes, status, owner_id, created_by, created_at, updated_at, archived_at |
| ticket_messages | on | 2 | id, ticket_id, author_id, author_name, internal, body, file_id, created_at |
| tickets | on | 3 | id, ref, org_id, requester_id, requester_email, type, subject, priority, status, assignee_id, first_response_due, first_response_at, resolved_at, created_at, updated_at |
| training_seats | on | 3 | id, org_id, course_slug, quantity, source, invoice_id, created_at |
| upload_parts | on | 2 | upload_id, org_id, n, storage_key |
| uploads | on | 3 | id, org_id, user_id, name, size, created_at |
| user_identities | on | 0 | provider, subject, user_id, created_at |
| users | on | 1 | id, email, name, password_hash, platform_role, mfa_secret, mfa_enabled, mfa_last_step, recovery_codes, email_verified_at, failed_logins, locked_until, created_at, disabled_at |
| webhook_events | on | 0 | id, provider, type, received_at |
| workflow_runs | on | 1 | id, org_id, workflow_id, dedupe_key, summary, outcome, at |
| workflows | on | 3 | id, org_id, name, trigger, condition, steps, enabled, created_by, created_at, archived_at |
