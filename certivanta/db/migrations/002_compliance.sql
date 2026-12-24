create table people (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, ref text,
  name text not null, email citext, department text, job_title text,
  user_id uuid references users on delete set null, started_on date,
  status text not null default 'active', created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz,
  unique (org_id, email), unique (org_id, id)
);
create table files (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade,
  name text not null, mime text not null, size int not null check (size between 1 and 26214400), sha256 text not null,
  storage_key text not null unique, scan_status text not null default 'pending' check (scan_status in ('pending','clean','rejected','not_scanned')),
  text_content text, uploaded_by uuid, created_at timestamptz not null default now(), unique (org_id, id)
);
create table org_frameworks (
  org_id uuid not null references organisations on delete cascade, code text not null,
  scope text, scope_exclusions text, owner_id uuid, target_date date, renewal_date date, certification_body text,
  status text not null default 'preparing', created_at timestamptz not null default now(), primary key (org_id, code),
  foreign key (org_id, owner_id) references people (org_id, id)
);
create table assessments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, ref text not null,
  framework text not null, framework_version text not null, title text not null, scope text,
  status text not null default 'draft' check (status in ('draft','submitted','returned','approved')),
  previous_id uuid references assessments, reviewer_comment text,
  score int, completeness int, confidence int, blockers int,
  created_by uuid, submitted_by uuid, submitted_at timestamptz, approved_by uuid, approved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz, unique (org_id, id)
);
create table assessment_answers (
  assessment_id uuid not null, org_id uuid not null, question_id text not null,
  answer text check (answer in ('yes','partial','no','unknown','na')), note text, assessor_comment text,
  verified boolean not null default false, updated_by uuid, updated_at timestamptz not null default now(),
  primary key (assessment_id, question_id), foreign key (org_id, assessment_id) references assessments (org_id, id) on delete cascade
);
create table assessment_versions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, assessment_id uuid not null, version int not null,
  reason text not null, answers jsonb not null, result jsonb not null, created_by uuid, created_at timestamptz not null default now(),
  unique (assessment_id, version), foreign key (org_id, assessment_id) references assessments (org_id, id) on delete cascade
);
-- Shared shape for register tables.
create function make_register(t text, cols text) returns void language plpgsql as $$
begin
  execute format('create table %I (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, ref text not null, %s,
    owner_id uuid, created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz,
    unique (org_id, id), unique (org_id, ref), foreign key (org_id, owner_id) references people (org_id, id))', t, cols);
  execute format('create index on %I (org_id) where archived_at is null', t);
  execute format('create trigger touch before update on %I for each row execute function touch()', t);
end $$;
select make_register('evidence', $c$title text not null, description text, kind text not null default 'document', file_id uuid, url text check (url ~ '^https?://'),
  collected_on date, expires_on date, status text not null default 'current', question_ids text[] not null default '{}', foreign key (org_id, file_id) references files (org_id, id)$c$);
create index on evidence using gin (question_ids);
select make_register('controls', $c$title text not null, description text, status text not null default 'planned', frequency text, last_reviewed date, next_review date, question_ids text[] not null default '{}'$c$);
select make_register('risks', $c$title text not null, description text, category text, likelihood int not null default 3 check (likelihood between 1 and 5), impact int not null default 3 check (impact between 1 and 5),
  existing_controls text, residual_likelihood int not null default 3 check (residual_likelihood between 1 and 5), residual_impact int not null default 3 check (residual_impact between 1 and 5),
  inherent_score int generated always as (likelihood * impact) stored, residual_score int generated always as (residual_likelihood * residual_impact) stored,
  treatment text not null default 'mitigate', treatment_plan text, acceptance_note text, accepted_by uuid, accepted_at timestamptz, review_date date, status text not null default 'open', escalated_at timestamptz$c$);
create table risk_history (id bigint generated always as identity primary key, org_id uuid not null, risk_id uuid not null, inherent int not null, residual int not null, status text not null, note text, changed_by uuid, at timestamptz not null default now(),
  foreign key (org_id, risk_id) references risks (org_id, id) on delete cascade);
create function log_risk() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or (old.inherent_score, old.residual_score, old.status) is distinct from (new.inherent_score, new.residual_score, new.status) then
    insert into risk_history (org_id, risk_id, inherent, residual, status, changed_by) values (new.org_id, new.id, new.inherent_score, new.residual_score, new.status, app_user());
  end if; return null; end $$;
create trigger log_risk after insert or update on risks for each row execute function log_risk();
select make_register('actions', $c$title text not null, detail text, priority text not null default 'medium', status text not null default 'open', due_date date, root_cause text, source_type text, source_id uuid, completed_at timestamptz, verified_by uuid$c$);
select make_register('audits', $c$title text not null, type text not null default 'internal' check (type in ('internal','supplier','readiness')), framework text, objective text, scope text, criteria text,
  lead_auditor_id uuid, auditee_department text, planned_start date, planned_end date, status text not null default 'planned', independence_confirmed boolean not null default false, conflict_note text,
  summary text, conclusion text, closed_by uuid, closed_at timestamptz, foreign key (org_id, lead_auditor_id) references people (org_id, id)$c$);
create table audit_items (id uuid primary key default gen_random_uuid(), org_id uuid not null, audit_id uuid not null, position int not null default 0, question text not null, reference text,
  result text not null default 'not_tested' check (result in ('not_tested','conforms','observation','improvement','minor','major')), notes text, evidence_note text, interviewee text, updated_at timestamptz not null default now(),
  foreign key (org_id, audit_id) references audits (org_id, id) on delete cascade);
create index on audit_items (audit_id);
select make_register('findings', $c$title text not null, audit_id uuid, type text not null default 'minor' check (type in ('major','minor','observation','improvement')), detail text, reference text, correction text, root_cause text, due_date date,
  status text not null default 'open', follow_up_on date, closure_note text, closed_by uuid, closed_at timestamptz, foreign key (org_id, audit_id) references audits (org_id, id)$c$);
select make_register('policies', $c$title text not null, category text, template text, body text not null default '', status text not null default 'draft' check (status in ('draft','in_review','approved','published')),
  version int not null default 1, review_date date, requires_ack boolean not null default true, ai_assisted boolean not null default false, approved_by uuid, approved_at timestamptz, published_at timestamptz$c$);
create table policy_versions (id uuid primary key default gen_random_uuid(), org_id uuid not null, policy_id uuid not null, version int not null, title text not null, body text not null, change_note text, approved_by uuid, created_by uuid, created_at timestamptz not null default now(),
  unique (policy_id, version), foreign key (org_id, policy_id) references policies (org_id, id) on delete cascade);
create table policy_acks (org_id uuid not null, policy_id uuid not null, version int not null, person_id uuid not null, user_id uuid not null, at timestamptz not null default now(), primary key (policy_id, version, person_id),
  foreign key (org_id, policy_id) references policies (org_id, id) on delete cascade, foreign key (org_id, person_id) references people (org_id, id));
-- An AI-assisted document can never go live without a named human approver.
create function guard_policy() returns trigger language plpgsql as $$
begin
  if new.status in ('approved','published') and new.approved_by is null then raise exception 'A named person must approve this document first'; end if;
  return new; end $$;
create trigger guard_policy before insert or update on policies for each row execute function guard_policy();
select make_register('assets', $c$name text not null, type text not null default 'laptop', quantity int not null default 1 check (quantity > 0), vendor text, version text, department text, location text, in_scope boolean not null default true,
  supported_until date, last_patched date, auto_update boolean, firewall_on boolean, malware_protection boolean, encrypted boolean, mfa_enforced boolean, admin_account boolean not null default false, data_held text, status text not null default 'active', notes text$c$);
select make_register('suppliers', $c$name text not null, service text, criticality text not null default 'medium', data_access text not null default 'none', contact_email text, certifications text, contract_end date, review_date date, rating text not null default 'not_reviewed', notes text, status text not null default 'active'$c$);
select make_register('incidents', $c$title text not null, type text not null default 'security', severity text not null default 'medium', occurred_at date, detail text, personal_data boolean not null default false, regulator_assessed boolean not null default false,
  containment text, root_cause text, lessons text, status text not null default 'reported', reported_by uuid, closed_at timestamptz$c$);
select make_register('ai_use_cases', $c$title text not null, department text, technology text, vendor text, purpose text, data_involved text, personal_data boolean not null default false, risk_class text not null default 'unassessed', approval text not null default 'proposed',
  human_oversight text, dpia_status text not null default 'not_assessed', eu_exposure boolean not null default false, review_date date, annual_benefit numeric(12,2), annual_cost numeric(12,2), status text not null default 'active'$c$);
select make_register('objectives', $c$title text not null, framework text, metric text, unit text, target numeric, current numeric, due_date date, status text not null default 'on_track'$c$);
select make_register('management_reviews', $c$title text not null, framework text, held_on date, attendees text, inputs text, decisions text, next_review date, status text not null default 'scheduled'$c$);
create table record_links (org_id uuid not null references organisations on delete cascade, a_type text not null, a_id uuid not null, b_type text not null, b_id uuid not null, created_by uuid, created_at timestamptz not null default now(), primary key (org_id, a_type, a_id, b_type, b_id));
create table reports (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, ref text not null, type text not null, title text not null, version int not null default 1, status text not null default 'draft' check (status in ('draft','approved')),
  snapshot jsonb not null, approved_by uuid, approved_at timestamptz, created_by uuid, created_at timestamptz not null default now(), archived_at timestamptz);
create table workflows (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, name text not null, trigger text not null, condition jsonb not null default '{}', steps jsonb not null default '[]', enabled boolean not null default true, created_by uuid, created_at timestamptz not null default now(), archived_at timestamptz, unique (org_id, id));
create table workflow_runs (id uuid primary key default gen_random_uuid(), org_id uuid not null, workflow_id uuid not null, dedupe_key text not null, summary text not null, outcome jsonb not null default '[]', at timestamptz not null default now(), unique (workflow_id, dedupe_key),
  foreign key (org_id, workflow_id) references workflows (org_id, id) on delete cascade);
create table notifications (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, user_id uuid not null references users on delete cascade, title text not null, body text, href text, read_at timestamptz, created_at timestamptz not null default now());
create index on notifications (user_id, read_at);
create table integrations (org_id uuid not null references organisations on delete cascade, provider text not null, mode text not null default 'mock' check (mode in ('mock','live')), status text not null default 'connected', settings jsonb not null default '{}', secret text, connected_by uuid, last_sync_at timestamptz, last_error text, primary key (org_id, provider));
create table integration_checks (id bigint generated always as identity primary key, org_id uuid not null references organisations on delete cascade, provider text not null, check_key text not null, label text not null, value text not null, status text not null, detail text, is_mock boolean not null, at timestamptz not null default now());
create table ai_messages (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, user_id uuid not null references users on delete cascade, role text not null check (role in ('user','assistant')), content text not null, sources jsonb not null default '[]', provider text, tokens_in int not null default 0, tokens_out int not null default 0, cost_pence numeric(10,4) not null default 0, created_at timestamptz not null default now());
create index on ai_messages (org_id, created_at);
