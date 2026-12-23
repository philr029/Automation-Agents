-- Records. Every table here carries org_id and gets the same four policies in 0005.
create function app.base_columns(tbl text) returns void language plpgsql as $$
begin
  execute format('alter table public.%I
    add column id uuid primary key default gen_random_uuid(),
    add column org_id uuid not null references public.organisations(id) on delete cascade,
    add column created_by uuid references auth.users(id) on delete set null default app.uid(),
    add column is_demo boolean not null default false,
    add column created_at timestamptz not null default now(),
    add column updated_at timestamptz not null default now()', tbl);
  execute format('create index on public.%I (org_id, created_at desc)', tbl);
  execute format('create trigger touch before update on public.%I for each row execute function app.touch()', tbl);
end $$;

create domain app.severity as text check (value in ('info','low','medium','high','critical'));

create table public.files (
  storage_key text not null unique, original_name text not null check (length(original_name) between 1 and 255),
  mime text not null default 'application/octet-stream', size_bytes bigint not null check (size_bytes >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'), purpose text not null default 'attachment',
  entity_type text, entity_id uuid
); select app.base_columns('files');
create index on public.files (entity_type, entity_id);

create table public.clients (name text not null check (length(name) between 1 and 200), contact_name text, contact_email text, notes text);
select app.base_columns('clients');

create table public.projects (name text not null check (length(name) between 1 and 200), description text,
  status text not null default 'active' check (status in ('active','paused','complete','archived')));
select app.base_columns('projects');

create table public.engagements (
  client_id uuid references public.clients(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  name text not null check (length(name) between 1 and 200),
  kind text not null default 'assessment' check (kind in ('assessment','penetration_test','configuration_review','retest','imported_report')),
  status text not null default 'planning' check (status in ('planning','active','reporting','complete','archived')),
  methodology text not null default 'ptes', objectives text, rules_of_engagement text, executive_summary text,
  starts_on date, ends_on date, check (ends_on is null or starts_on is null or ends_on >= starts_on)
); select app.base_columns('engagements');

create table public.authorisations (
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  signatory_name text not null check (length(signatory_name) between 1 and 200), signatory_role text, reference text,
  signed_on date not null, valid_from date not null, valid_to date not null, file_id uuid references public.files(id) on delete set null, notes text,
  check (valid_to >= valid_from)
); select app.base_columns('authorisations');
create index on public.authorisations (engagement_id);

create table public.assets (
  engagement_id uuid references public.engagements(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  kind text not null default 'host' check (kind in ('host','network','web_application','api','cloud','identity','mobile','physical','other')),
  identifier text, scope text not null default 'in_scope' check (scope in ('in_scope','excluded','inventory')),
  criticality app.severity not null default 'medium', owner text, notes text
); select app.base_columns('assets');
create index on public.assets (engagement_id);

create table public.checklist_items (
  engagement_id uuid not null references public.engagements(id) on delete cascade,
  phase text not null, title text not null, position int not null default 0,
  status text not null default 'todo' check (status in ('todo','in_progress','done','not_applicable')), notes text
); select app.base_columns('checklist_items');
create index on public.checklist_items (engagement_id, position);

create table public.findings (
  engagement_id uuid references public.engagements(id) on delete cascade,
  asset_id uuid references public.assets(id) on delete set null,
  title text not null check (length(title) between 1 and 300), description text, impact text, recommendation text, reference_links text,
  severity app.severity not null default 'medium',
  cvss_vector text check (cvss_vector is null or length(cvss_vector) <= 200), cvss_score numeric(3,1) check (cvss_score between 0 and 10),
  status text not null default 'open' check (status in ('open','in_progress','remediated','accepted','closed','false_positive')),
  category text, source text not null default 'manual', found_on date not null default current_date, due_on date, remediated_on date
); select app.base_columns('findings');
create index on public.findings (engagement_id); create index on public.findings (org_id, status, severity);

create table public.retests (
  finding_id uuid not null references public.findings(id) on delete cascade, tested_on date not null default current_date,
  result text not null check (result in ('resolved','partially_resolved','not_resolved','not_tested')), notes text
); select app.base_columns('retests');
create index on public.retests (finding_id);

create table public.incidents (
  reference text not null default '', title text not null check (length(title) between 1 and 300), description text,
  category text not null default 'other' check (category in ('identity','malware','phishing','network','data','policy','availability','other')),
  severity app.severity not null default 'medium', priority text not null default 'p3' check (priority in ('p1','p2','p3','p4')),
  status text not null default 'new' check (status in ('new','investigating','contained','resolved','closed')),
  assignee_id uuid references auth.users(id) on delete set null,
  detected_at timestamptz not null default now(), resolved_at timestamptz, resolution text,
  review_what_happened text, review_went_well text, review_improve text, review_completed_at timestamptz
); select app.base_columns('incidents');
create index on public.incidents (org_id, status);

create table public.incident_events (
  incident_id uuid not null references public.incidents(id) on delete cascade, occurred_at timestamptz not null,
  kind text not null default 'observation' check (kind in ('observation','action','decision','communication','evidence','alert')),
  title text not null check (length(title) between 1 and 300), detail text, source text
); select app.base_columns('incident_events');
create index on public.incident_events (incident_id, occurred_at);

create table public.tasks (
  project_id uuid references public.projects(id) on delete cascade, engagement_id uuid references public.engagements(id) on delete cascade,
  incident_id uuid references public.incidents(id) on delete cascade, finding_id uuid references public.findings(id) on delete cascade,
  title text not null check (length(title) between 1 and 300), description text,
  status text not null default 'todo' check (status in ('todo','doing','review','done')),
  priority text not null default 'medium' check (priority in ('low','medium','high')), due_on date, position double precision not null default 0,
  source text not null default 'manual'
); select app.base_columns('tasks');
create index on public.tasks (org_id, status, position);

create table public.log_imports (
  file_id uuid references public.files(id) on delete set null, name text not null, requested_format text not null default 'auto', format text,
  status text not null default 'queued' check (status in ('queued','running','complete','failed')), error text,
  event_count int not null default 0, stats jsonb not null default '{}', warnings jsonb not null default '[]'
); select app.base_columns('log_imports');
create table public.log_events (
  id bigint generated always as identity primary key, org_id uuid not null references public.organisations(id) on delete cascade,
  import_id uuid not null references public.log_imports(id) on delete cascade, idx int not null,
  ts timestamptz, source text, category text, action text, outcome text, username text, src_ip text, dst_ip text, host text,
  country text, app text, event_code text, message text, raw text
);
create index on public.log_events (import_id, idx); create index on public.log_events (org_id, ts);

create table public.alerts (
  import_id uuid references public.log_imports(id) on delete cascade, incident_id uuid references public.incidents(id) on delete set null,
  rule_id text not null, title text not null, severity app.severity not null, confidence text not null check (confidence in ('low','medium','high')),
  confidence_reason text not null, summary text not null, evidence jsonb not null default '[]', entities jsonb not null default '{}', mitre jsonb not null default '[]',
  first_seen timestamptz, last_seen timestamptz,
  status text not null default 'new' check (status in ('new','triaged','escalated','dismissed')), triage_note text, triaged_at timestamptz
); select app.base_columns('alerts');
create index on public.alerts (org_id, status, severity);

create table public.captures (
  file_id uuid references public.files(id) on delete set null, name text not null check (length(name) between 1 and 200), description text,
  status text not null default 'queued' check (status in ('queued','running','complete','failed')), error text,
  summary jsonb not null default '{}', packets jsonb not null default '[]'
); select app.base_columns('captures');

create table public.cases (
  reference text not null default '', title text not null check (length(title) between 1 and 300), description text,
  status text not null default 'open' check (status in ('open','on_hold','closed')), lead_name text, opened_on date not null default current_date, closed_on date,
  retention_until date, legal_hold boolean not null default false
); select app.base_columns('cases');

create table public.evidence (
  reference text not null default '', case_id uuid references public.cases(id),
  incident_id uuid references public.incidents(id) on delete set null, engagement_id uuid references public.engagements(id) on delete set null,
  finding_id uuid references public.findings(id) on delete set null,
  title text not null check (length(title) between 1 and 300), description text,
  kind text not null default 'original' check (kind in ('original','derived')), parent_id uuid,
  file_id uuid references public.files(id), sha256 text, collected_at timestamptz not null default now(), collected_by text, source_location text,
  status text not null default 'registered' check (status in ('registered','in_review','reviewed','disposed')),
  last_verified_at timestamptz, last_verified_ok boolean,
  retention_until date, legal_hold boolean not null default false,
  check (kind = 'original' or parent_id is not null)
); select app.base_columns('evidence');
alter table public.evidence add foreign key (parent_id) references public.evidence(id);
create index on public.evidence (case_id);
create table public.custody_events (
  id bigint generated always as identity primary key, org_id uuid not null references public.organisations(id) on delete cascade,
  evidence_id uuid not null references public.evidence(id) on delete cascade, actor_id uuid default app.uid(),
  action text not null check (action in ('collected','registered','transferred','accessed','downloaded','verified','analysed','returned','disposed')),
  from_party text, to_party text, reason text, sha256 text, occurred_at timestamptz not null default now(), created_at timestamptz not null default clock_timestamp()
);
create index on public.custody_events (evidence_id, id);
create trigger append_only before update or delete on public.custody_events for each row execute function app.forbid_change();
create table public.evidence_links (
  evidence_id uuid not null references public.evidence(id) on delete cascade, related_id uuid not null references public.evidence(id) on delete cascade,
  relationship text not null check (relationship in ('derived_from','duplicates','corroborates','contradicts','related')), notes text, check (evidence_id <> related_id)
); select app.base_columns('evidence_links');

-- What was collected never changes after registration. Corrections go in notes or a new record.
create function app.evidence_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 or old.is_demo then return old; end if;
    raise exception 'Evidence cannot be deleted. Dispose of it instead, so the record survives.' using errcode = 'restrict_violation';
  end if;
  if (new.file_id is distinct from old.file_id and old.file_id is not null and new.status <> 'disposed') or new.sha256 is distinct from old.sha256
     or new.kind <> old.kind or new.parent_id is distinct from old.parent_id or new.reference <> old.reference or new.collected_at <> old.collected_at or new.is_demo <> old.is_demo then
    raise exception 'The original evidence record is immutable' using errcode = 'restrict_violation';
  end if;
  if new.status = 'disposed' and old.status <> 'disposed' and (old.legal_hold or coalesce(old.retention_until, current_date) > current_date) then
    raise exception 'Evidence is under legal hold or still within its retention period' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger evidence_guard before update or delete on public.evidence for each row execute function app.evidence_guard();
create function app.file_guard() returns trigger language plpgsql as $$
begin
  if new.storage_key <> old.storage_key or new.sha256 <> old.sha256 or new.size_bytes <> old.size_bytes then
    raise exception 'Stored files are immutable' using errcode = 'restrict_violation'; end if;
  return new;
end $$;
create trigger file_guard before update on public.files for each row execute function app.file_guard();

create function app.next_reference() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if new.reference = '' then
    perform pg_advisory_xact_lock(hashtextextended(new.org_id::text || tg_argv[0], 11));
    execute format('select coalesce(max(substring(reference from ''\d+$'')::int),0)+1 from public.%I where org_id=$1 and reference like $2', tg_table_name)
      into n using new.org_id, tg_argv[0] || '-%';
    new.reference := tg_argv[0] || '-' || lpad(n::text, 4, '0');
  end if;
  return new;
end $$;
create trigger ref before insert on public.incidents for each row execute function app.next_reference('INC');
create trigger ref before insert on public.cases for each row execute function app.next_reference('CASE');
create trigger ref before insert on public.evidence for each row execute function app.next_reference('EV');
create unique index on public.incidents (org_id, reference); create unique index on public.cases (org_id, reference); create unique index on public.evidence (org_id, reference);

create table public.notes (
  entity_type text not null, entity_id uuid not null, body text not null check (length(body) between 1 and 50000)
); select app.base_columns('notes');
create index on public.notes (entity_type, entity_id);

create table public.risks (
  title text not null check (length(title) between 1 and 300), description text, category text, likelihood int not null default 3 check (likelihood between 1 and 5),
  impact int not null default 3 check (impact between 1 and 5), treatment text not null default 'mitigate' check (treatment in ('mitigate','accept','transfer','avoid')),
  treatment_plan text, owner text, status text not null default 'open' check (status in ('open','treated','closed')), review_on date
); select app.base_columns('risks');

create table public.reports (
  title text not null check (length(title) between 1 and 300), template text not null, format text not null check (format in ('pdf','docx','csv','json')),
  parameters jsonb not null default '{}', status text not null default 'queued' check (status in ('queued','running','complete','failed')), error text,
  file_id uuid references public.files(id) on delete set null
); select app.base_columns('reports');

create table public.kb_folders (name text not null check (length(name) between 1 and 120), parent_id uuid);
select app.base_columns('kb_folders');
alter table public.kb_folders add foreign key (parent_id) references public.kb_folders(id) on delete cascade;
create table public.kb_articles (
  folder_id uuid references public.kb_folders(id) on delete set null, title text not null check (length(title) between 1 and 300), body text not null default '' check (length(body) <= 500000),
  kind text not null default 'note' check (kind in ('note','study','investigation','glossary','command','resource','template')),
  tags text[] not null default '{}', bookmarked boolean not null default false, source_url text, version int not null default 1,
  search tsvector generated always as (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', left(body, 200000)), 'B')) stored
); select app.base_columns('kb_articles');
create index on public.kb_articles using gin (search); create index on public.kb_articles using gin (tags);
create table public.kb_versions (
  article_id uuid not null references public.kb_articles(id) on delete cascade, version int not null, title text not null, body text not null, unique (article_id, version)
); select app.base_columns('kb_versions');
create table public.kb_links (
  org_id uuid not null references public.organisations(id) on delete cascade,
  from_id uuid not null references public.kb_articles(id) on delete cascade, to_id uuid not null references public.kb_articles(id) on delete cascade, primary key (from_id, to_id)
);
create index on public.kb_links (to_id);
-- Keep the previous text whenever an article's title or body changes.
create function app.kb_version() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.title <> old.title or new.body <> old.body then
    insert into public.kb_versions (org_id, created_by, article_id, version, title, body) values (old.org_id, app.uid(), old.id, old.version, old.title, old.body);
    new.version := old.version + 1;
  end if;
  return new;
end $$;
create trigger kb_version before update on public.kb_articles for each row execute function app.kb_version();
create function app.kb_relink() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.kb_links where from_id = new.id;
  insert into public.kb_links (org_id, from_id, to_id)
  select distinct new.org_id, new.id, a.id from regexp_matches(new.body, '\[\[([^\]\n]{1,255})\]\]', 'g') m
  join public.kb_articles a on a.org_id = new.org_id and lower(a.title) = lower(trim(m[1])) and a.id <> new.id;
  return new;
end $$;
create trigger kb_relink after insert or update of body, title on public.kb_articles for each row execute function app.kb_relink();
