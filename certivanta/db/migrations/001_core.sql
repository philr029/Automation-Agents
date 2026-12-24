-- Core identity, tenancy and audit. Runs as the owner ("service") role.
-- The application connects as certivanta_app: no ownership, no BYPASSRLS.
create extension if not exists citext;
create extension if not exists pgcrypto;

create type org_role as enum ('org_admin','compliance_manager','internal_auditor','department_manager','employee','reviewer','consultant');
create type platform_role as enum ('owner','admin','consultant');

create table organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 120),
  slug citext not null unique,
  industry text, employee_count int check (employee_count between 1 and 100000),
  is_demo boolean not null default false,
  plan text not null default 'starter' check (plan in ('starter','professional','business','enterprise')),
  brand_colour text not null default '#2563EB' check (brand_colour ~ '^#[0-9A-Fa-f]{6}$'),
  retention_months int not null default 84 check (retention_months between 6 and 240),
  risk_escalation_score int not null default 15 check (risk_escalation_score between 5 and 25),
  ai_enabled boolean not null default true,
  ai_monthly_messages int not null default 200,
  require_mfa boolean not null default false,
  dashboard_widgets text[] not null default array['readiness','next','counts','risk','training','trend','activity'],
  created_at timestamptz not null default now(),
  deletion_requested_at timestamptz
);
create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  name text not null,
  password_hash text,
  platform_role platform_role,
  mfa_secret text, mfa_enabled boolean not null default false, mfa_last_step bigint,
  recovery_codes text[] not null default '{}',
  email_verified_at timestamptz,
  failed_logins int not null default 0, locked_until timestamptz,
  created_at timestamptz not null default now(), disabled_at timestamptz
);
create table memberships (
  user_id uuid not null references users on delete cascade,
  org_id uuid not null references organisations on delete cascade,
  role org_role not null, active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, org_id)
);
create index on memberships (org_id);
create table sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references users on delete cascade,
  org_id uuid references organisations on delete set null,
  mfa_passed boolean not null default false,
  ip text, user_agent text,
  created_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null, revoked_at timestamptz
);
create index on sessions (user_id);
create table auth_tokens (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('reset','verify','invite')),
  token_hash text not null unique, email citext not null,
  user_id uuid references users on delete cascade,
  org_id uuid references organisations on delete cascade, role org_role,
  created_at timestamptz not null default now(), expires_at timestamptz not null, used_at timestamptz
);
create table rate_limits (key text primary key, window_start timestamptz not null, count int not null);
create table audit_log (
  id bigint generated always as identity primary key,
  org_id uuid references organisations on delete cascade,
  user_id uuid references users on delete set null, actor text,
  action text not null, entity text, entity_id text, detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on audit_log (org_id, at desc);
create table outbox (
  id uuid primary key default gen_random_uuid(), org_id uuid references organisations on delete cascade,
  recipient text not null, subject text not null, body text not null,
  status text not null default 'captured' check (status in ('captured','sent','failed')),
  created_at timestamptz not null default now()
);
create table ref_counters (org_id uuid not null, prefix text not null, value int not null, primary key (org_id, prefix));

-- Request context. Set with set_config(..., true) inside each transaction.
create function app_user() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create function app_org() returns uuid language sql stable as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;
-- Role is looked up from memberships, never trusted from the client or the GUC.
create function app_role() returns org_role language sql stable security definer set search_path = public as
$$ select m.role from memberships m join users u on u.id = m.user_id
   where m.user_id = app_user() and m.org_id = app_org() and m.active and u.disabled_at is null $$;
create function app_platform_role() returns platform_role language sql stable security definer set search_path = public as
$$ select platform_role from users where id = app_user() and disabled_at is null $$;

-- Human readable references such as R-014, unique per organisation and prefix.
create function next_ref(p_org uuid, p_prefix text) returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if app_user() is not null and p_org is distinct from app_org() and app_platform_role() is null then raise exception 'wrong organisation'; end if;
  insert into ref_counters values (coalesce(p_org, '00000000-0000-0000-0000-000000000000'), p_prefix, 1)
    on conflict (org_id, prefix) do update set value = ref_counters.value + 1 returning value into n;
  return p_prefix || '-' || lpad(n::text, 3, '0');
end $$;
create function touch() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
