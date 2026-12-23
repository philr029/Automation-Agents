# Database

Postgres 16 or later. SQL migrations in `database/migrations` run in name order with `python -m blackforge.cli migrate`. Each is recorded with its hash, and changing one after it was applied stops the next deployment.

- `public` holds records. Every table has row-level security.
- `app` holds helper functions, hidden from API roles.
- `auth` belongs to Supabase. The app reaches it only through a few `security definer` functions limited to the worker role.
- Organisation records carry `org_id`, and composite keys stop a record from pointing at another organisation.
- Audit and custody tables are append-only and hash-chained by triggers.
- `notes` is the general comment thread on any record. `kb_articles` is the knowledge base.

To change the schema, add a new numbered file, run the API tests, then run `scripts/reference.py`.

<!-- generated below by scripts/reference.py -->

75 tables, 249 row-level security policies. Links to `organisations` and `auth.users` are left out of the diagrams because nearly every table has them.

### Identity and access

```mermaid
erDiagram
  roles ||--o{ invitations : role
  roles ||--o{ memberships : role
  permissions ||--o{ role_permissions : permission
  roles ||--o{ role_permissions : role
```

| Table | Columns (* required) |
| --- | --- |
| `organisations` | id*, name*, storage_quota_bytes*, created_at* |
| `profiles` | id*, display_name*, timezone*, preferences*, created_at*, updated_at* |
| `roles` | key*, name*, description* |
| `permissions` | key*, description* |
| `role_permissions` | role*, permission* |
| `memberships` | org_id*, user_id*, role*, created_at* |
| `invitations` | id*, org_id*, email*, role*, token_hash*, invited_by, expires_at*, accepted_at, revoked_at, created_at* |
| `app_settings` | org_id*, key*, value*, updated_at* |
| `audit_events` | id*, org_id*, actor_id, action*, entity_type, entity_id, detail*, created_at*, prev_hash, hash* |
| `notifications` | id*, org_id*, user_id*, kind*, title*, body, href, read_at, created_at* |

### Assessments

```mermaid
erDiagram
  engagements ||--o{ assets : engagement_id
  engagements ||--o{ authorisations : engagement_id
  files ||--o{ authorisations : file_id
  engagements ||--o{ checklist_items : engagement_id
  clients ||--o{ engagements : client_id
  projects ||--o{ engagements : project_id
  assets ||--o{ findings : asset_id
  engagements ||--o{ findings : engagement_id
  findings ||--o{ retests : finding_id
  engagements ||--o{ tasks : engagement_id
  findings ||--o{ tasks : finding_id
  incidents ||--o{ tasks : incident_id
  projects ||--o{ tasks : project_id
```

| Table | Columns (* required) |
| --- | --- |
| `clients` | name*, contact_name, contact_email, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `projects` | name*, description, status*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `engagements` | client_id, project_id, name*, kind*, status*, methodology*, objectives, rules_of_engagement, executive_summary, starts_on, ends_on, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `authorisations` | engagement_id*, signatory_name*, signatory_role, reference, signed_on*, valid_from*, valid_to*, file_id, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `assets` | engagement_id, name*, kind*, identifier, scope*, criticality*, owner, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `checklist_items` | engagement_id*, phase*, title*, position*, status*, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `findings` | engagement_id, asset_id, title*, description, impact, recommendation, reference_links, severity*, cvss_vector, cvss_score, status*, category, source*, found_on*, due_on, remediated_on, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `retests` | finding_id*, tested_on*, result*, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `risks` | title*, description, category, likelihood*, impact*, treatment*, treatment_plan, owner, status*, review_on, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `tasks` | project_id, engagement_id, incident_id, finding_id, title*, description, status*, priority*, due_on, position*, source*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `notes` | entity_type*, entity_id*, body*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `software_inventory` | name*, vendor, version, host, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |

### Operations and forensics

```mermaid
erDiagram
  incidents ||--o{ alerts : incident_id
  log_imports ||--o{ alerts : import_id
  files ||--o{ captures : file_id
  evidence ||--o{ custody_events : evidence_id
  cases ||--o{ evidence : case_id
  engagements ||--o{ evidence : engagement_id
  evidence ||--o{ evidence : parent_id
  files ||--o{ evidence : file_id
  findings ||--o{ evidence : finding_id
  incidents ||--o{ evidence : incident_id
  evidence ||--o{ evidence_links : evidence_id
  evidence ||--o{ evidence_links : related_id
  incidents ||--o{ incident_events : incident_id
  log_imports ||--o{ log_events : import_id
  files ||--o{ log_imports : file_id
```

| Table | Columns (* required) |
| --- | --- |
| `alerts` | import_id, incident_id, rule_id*, title*, severity*, confidence*, confidence_reason*, summary*, evidence*, entities*, mitre*, first_seen, last_seen, status*, triage_note, triaged_at, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `incidents` | reference*, title*, description, category*, severity*, priority*, status*, assignee_id, detected_at*, resolved_at, resolution, review_what_happened, review_went_well, review_improve, review_completed_at, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `incident_events` | incident_id*, occurred_at*, kind*, title*, detail, source, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `log_imports` | file_id, name*, requested_format*, format, status*, error, event_count*, stats*, warnings*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `log_events` | id*, org_id*, import_id*, idx*, ts, source, category, action, outcome, username, src_ip, dst_ip, host, country, app, event_code, message, raw |
| `captures` | file_id, name*, description, status*, error, summary*, packets*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `cases` | reference*, title*, description, status*, lead_name, opened_on*, closed_on, retention_until, legal_hold*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `evidence` | reference*, case_id, incident_id, engagement_id, finding_id, title*, description, kind*, parent_id, file_id, sha256, collected_at*, collected_by, source_location, status*, last_verified_at, last_verified_ok, retention_until, legal_hold*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `custody_events` | id*, org_id*, evidence_id*, actor_id, action*, from_party, to_party, reason, sha256, occurred_at*, created_at* |
| `evidence_links` | evidence_id*, related_id*, relationship*, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `files` | storage_key*, original_name*, mime*, size_bytes*, sha256*, purpose*, entity_type, entity_id, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |

### Intelligence

```mermaid
erDiagram
  intel_feeds ||--o{ advisories : source
  attack_techniques ||--o{ attack_coverage : technique_id
  advisories ||--o{ saved_advisories : advisory_id
```

| Table | Columns (* required) |
| --- | --- |
| `intel_feeds` | source*, name*, url*, attribution*, last_attempt_at, last_success_at, last_error, etag, last_modified, item_count*, origin |
| `advisories` | id*, source*, external_id*, title*, summary, severity, cvss_score, cvss_vector, vendor, products*, published_at, modified_at, known_exploited*, due_on, remediation, patch_available, reference_urls*, url, fetched_at*, search |
| `saved_advisories` | advisory_id*, status*, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `watchlist_items` | kind*, value*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `attack_techniques` | id*, name*, tactics*, description, platforms*, is_subtechnique*, url |
| `attack_coverage` | technique_id*, level*, notes, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `integrations` | key*, enabled*, config*, status*, detail, last_checked_at, last_success_at, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `msft_snapshots` | label*, origin*, report*, data*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |

### Learning

```mermaid
erDiagram
  learning_paths ||--o{ certifications : path_slug
  flashcards ||--o{ flashcard_reviews : flashcard_id
  lessons ||--o{ flashcards : path_slug_lesson_slug
  labs ||--o{ lab_answers : lab_slug
  labs ||--o{ lab_attempts : lab_slug
  lessons ||--o{ lesson_notes : path_slug_lesson_slug
  lessons ||--o{ lesson_progress : path_slug_lesson_slug
  learning_paths ||--o{ lessons : path_slug
  questions ||--o{ question_answers : question_id
  questions ||--o{ question_attempts : question_id
  lessons ||--o{ questions : path_slug_lesson_slug
  achievements ||--o{ user_achievements : achievement_key
```

| Table | Columns (* required) |
| --- | --- |
| `learning_paths` | slug*, title*, summary*, domain*, level*, position*, certification, disclaimer, prerequisites* |
| `lessons` | path_slug*, slug*, position*, title*, minutes*, xp*, objectives*, body* |
| `flashcards` | id*, path_slug*, lesson_slug*, front*, back* |
| `questions` | id*, path_slug*, lesson_slug*, position*, kind*, prompt*, options* |
| `question_answers` | question_id*, answer*, explanation* |
| `lesson_progress` | path_slug*, lesson_slug*, status*, completed_at, id*, user_id*, created_at*, updated_at* |
| `lesson_notes` | path_slug*, lesson_slug*, body*, id*, user_id*, created_at*, updated_at* |
| `flashcard_reviews` | flashcard_id*, interval_days*, ease*, repetitions*, due_on*, reviews*, id*, user_id*, created_at*, updated_at* |
| `question_attempts` | question_id*, chosen*, correct*, id*, user_id*, created_at*, updated_at* |
| `study_sessions` | studied_on*, minutes*, topic*, planned*, notes, id*, user_id*, created_at*, updated_at* |
| `learning_goals` | week_start*, title*, target*, progress*, id*, user_id*, created_at*, updated_at* |
| `certifications` | name*, provider, status*, target_on, passed_on, expires_on, path_slug, notes, id*, user_id*, created_at*, updated_at* |
| `xp_events` | reason*, ref*, amount*, id*, user_id*, created_at*, updated_at* |
| `achievements` | key*, name*, description*, position* |
| `user_achievements` | achievement_key*, id*, user_id*, created_at*, updated_at* |
| `external_progress` | platform*, handle, rank, rooms_completed*, points*, recorded_on*, notes, id*, user_id*, created_at*, updated_at* |
| `labs` | slug*, title*, summary*, topic*, level*, minutes*, xp*, position*, content* |
| `lab_answers` | lab_slug*, answers*, feedback* |
| `lab_attempts` | lab_slug*, score*, max_score*, passed*, responses*, results*, id*, user_id*, created_at*, updated_at* |

### Knowledge, reports, automation, AI and tools

```mermaid
erDiagram
  ai_conversations ||--o{ ai_messages : conversation_id
  kb_folders ||--o{ kb_articles : folder_id
  kb_folders ||--o{ kb_folders : parent_id
  kb_articles ||--o{ kb_links : from_id
  kb_articles ||--o{ kb_links : to_id
  kb_articles ||--o{ kb_versions : article_id
  files ||--o{ reports : file_id
  workflows ||--o{ workflow_runs : workflow_id
```

| Table | Columns (* required) |
| --- | --- |
| `kb_folders` | name*, parent_id, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `kb_articles` | folder_id, title*, body*, kind*, tags*, bookmarked*, source_url, version*, search, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `kb_versions` | article_id*, version*, title*, body*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `kb_links` | org_id*, from_id*, to_id* |
| `reports` | title*, template*, format*, parameters*, status*, error, file_id, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `jobs` | kind*, payload*, status*, attempts*, max_attempts*, run_at*, locked_by, locked_until, started_at, finished_at, error, result, dedupe_key, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `schedules` | name*, kind*, cron*, timezone*, payload*, enabled*, next_run_at, last_run_at, last_job_id, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `workflows` | name*, description, trigger*, conditions*, actions*, enabled*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `workflow_runs` | workflow_id*, status*, context*, steps*, id*, org_id*, created_by, is_demo*, created_at*, updated_at* |
| `ai_conversations` | id*, org_id*, user_id*, title*, created_at*, updated_at* |
| `ai_messages` | id*, conversation_id*, role*, content*, provider, model, sources*, redactions*, stop_reason, created_at* |
| `ai_usage` | id*, org_id*, user_id, provider*, model*, input_tokens*, output_tokens*, cache_read_tokens*, cache_write_tokens*, estimated_cost_usd*, created_at* |
| `tool_usage` | id*, user_id*, slug*, used_at* |
| `tool_favourites` | user_id*, slug*, created_at* |
| `dashboard_layouts` | user_id*, layout*, updated_at* |
