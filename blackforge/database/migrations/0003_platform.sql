-- Jobs, automation, notifications, intelligence, AI, Microsoft.
create table public.jobs (
  kind text not null, payload jsonb not null default '{}', status text not null default 'queued' check (status in ('queued','running','complete','failed','cancelled')),
  attempts int not null default 0, max_attempts int not null default 3, run_at timestamptz not null default now(),
  locked_by text, locked_until timestamptz, started_at timestamptz, finished_at timestamptz, error text, result jsonb, dedupe_key text
); select app.base_columns('jobs');
create index jobs_due on public.jobs (run_at) where status = 'queued';
create unique index jobs_dedupe on public.jobs (org_id, dedupe_key) where status in ('queued','running') and dedupe_key is not null;
create table public.schedules (
  name text not null check (length(name) between 1 and 200), kind text not null, cron text not null, timezone text not null default 'Europe/London',
  payload jsonb not null default '{}', enabled boolean not null default true, next_run_at timestamptz, last_run_at timestamptz, last_job_id uuid
); select app.base_columns('schedules');
create table public.workflows (
  name text not null check (length(name) between 1 and 200), description text, trigger text not null, conditions jsonb not null default '[]', actions jsonb not null default '[]', enabled boolean not null default false
); select app.base_columns('workflows');
create table public.workflow_runs (
  workflow_id uuid not null references public.workflows(id) on delete cascade, status text not null check (status in ('complete','skipped','failed')), context jsonb not null default '{}', steps jsonb not null default '[]'
); select app.base_columns('workflow_runs');
create index on public.workflow_runs (workflow_id, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, kind text not null, title text not null, body text, href text check (href is null or href ~ '^/([^/]|$)'),
  read_at timestamptz, created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.integrations (
  key text not null, enabled boolean not null default false, config jsonb not null default '{}', status text not null default 'unknown', detail text, last_checked_at timestamptz, last_success_at timestamptz
); select app.base_columns('integrations');
create unique index on public.integrations (org_id, key);

-- Public intelligence is shared: it holds nothing about any organisation.
create table public.intel_feeds (
  source text primary key, name text not null, url text not null, attribution text not null, last_attempt_at timestamptz, last_success_at timestamptz, last_error text,
  etag text, last_modified text, item_count int not null default 0, origin text
);
insert into public.intel_feeds (source, name, url, attribution) values
 ('cisa_kev','CISA Known Exploited Vulnerabilities','https://www.cisa.gov/known-exploited-vulnerabilities-catalog','U.S. Cybersecurity and Infrastructure Security Agency. Public domain (CC0).'),
 ('nvd','NIST National Vulnerability Database','https://nvd.nist.gov','This product uses the NVD API but is not endorsed or certified by the NVD.'),
 ('msrc','Microsoft Security Response Center','https://msrc.microsoft.com/update-guide','Microsoft Security Update Guide.'),
 ('ncsc','UK National Cyber Security Centre','https://www.ncsc.gov.uk','Contains public sector information licensed under the Open Government Licence v3.0.'),
 ('attack','MITRE ATT&CK Enterprise','https://attack.mitre.org','© The MITRE Corporation. Reproduced and distributed with the permission of The MITRE Corporation.');
create table public.advisories (
  id uuid primary key default gen_random_uuid(), source text not null references public.intel_feeds(source), external_id text not null, title text not null, summary text,
  severity text check (severity in ('info','low','medium','high','critical')), cvss_score numeric(3,1), cvss_vector text, vendor text, products text[] not null default '{}',
  published_at timestamptz, modified_at timestamptz, known_exploited boolean not null default false, due_on date, remediation text, patch_available boolean, reference_urls text[] not null default '{}', url text,
  fetched_at timestamptz not null default now(), unique (source, external_id),
  search tsvector generated always as (to_tsvector('simple', external_id || ' ' || title || ' ' || coalesce(vendor,'') || ' ' || left(coalesce(summary,''), 20000))) stored
);
create index on public.advisories using gin (search); create index on public.advisories (published_at desc); create index on public.advisories (lower(vendor));
create table public.attack_techniques (id text primary key, name text not null, tactics text[] not null, description text, platforms text[] not null default '{}', is_subtechnique boolean not null default false, url text);
create table public.attack_coverage (technique_id text not null references public.attack_techniques(id) on delete cascade, level int not null default 0 check (level between 0 and 3), notes text);
select app.base_columns('attack_coverage'); create unique index on public.attack_coverage (org_id, technique_id);
create table public.watchlist_items (kind text not null check (kind in ('vendor','product','cve','keyword')), value text not null check (length(value) between 2 and 200));
select app.base_columns('watchlist_items'); create unique index on public.watchlist_items (org_id, kind, lower(value));
create table public.saved_advisories (advisory_id uuid not null references public.advisories(id) on delete cascade, status text not null default 'to_review' check (status in ('to_review','reviewing','actioned','not_applicable')), notes text);
select app.base_columns('saved_advisories'); create unique index on public.saved_advisories (org_id, advisory_id);
create table public.software_inventory (name text not null check (length(name) between 1 and 200), vendor text, version text, host text, notes text);
select app.base_columns('software_inventory');

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organisations(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade default app.uid(),
  title text not null default 'New conversation', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.ai_conversations(id) on delete cascade, role text not null check (role in ('user','assistant')), content text not null,
  provider text, model text, sources jsonb not null default '[]', redactions jsonb not null default '{}', stop_reason text, created_at timestamptz not null default clock_timestamp()
);
create index on public.ai_messages (conversation_id, created_at);
-- Kept when a conversation is deleted so spending totals stay right. Holds no content.
create table public.ai_usage (
  id bigint generated always as identity primary key, org_id uuid not null references public.organisations(id) on delete cascade, user_id uuid, provider text not null, model text not null,
  input_tokens int not null default 0, output_tokens int not null default 0, cache_read_tokens int not null default 0, cache_write_tokens int not null default 0, estimated_cost_usd numeric(12,6) not null default 0, created_at timestamptz not null default now()
);
create index on public.ai_usage (org_id, created_at);
create table public.msft_snapshots (label text not null, origin text not null check (origin in ('synthetic','import','graph')), report text not null default 'tenant', data jsonb not null);
select app.base_columns('msft_snapshots');

create table public.tool_favourites (user_id uuid references auth.users(id) on delete cascade default app.uid(), slug text not null check (length(slug) <= 80), created_at timestamptz not null default now(), primary key (user_id, slug));
-- Which tool and when. Inputs and outputs are never recorded.
create table public.tool_usage (id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete cascade default app.uid(), slug text not null check (length(slug) <= 80), used_at timestamptz not null default now());
create index on public.tool_usage (user_id, used_at desc);
create table public.dashboard_layouts (user_id uuid primary key references auth.users(id) on delete cascade default app.uid(), layout jsonb not null, updated_at timestamptz not null default now());
-- Makes signed upload tickets single use.
create table app.used_tickets (nonce text primary key, used_at timestamptz not null default now());
