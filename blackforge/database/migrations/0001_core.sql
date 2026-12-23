-- Identity, tenancy, permissions and audit.
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create schema if not exists app;

-- Request context. The API sets request.jwt.claims per transaction, exactly as Supabase does.
create function app.claims() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function app.uid() returns uuid language sql stable as
$$ select nullif(app.claims()->>'sub', '')::uuid $$;
create function app.mfa_ok() returns boolean language sql stable as
$$ select coalesce(app.claims()->>'aal', '') = 'aal2' $$;

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  storage_quota_bytes bigint not null default 2147483648 check (storage_quota_bytes >= 0),
  created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 120),
  timezone text not null default 'Europe/London',
  preferences jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.permissions (key text primary key, description text not null);
create table public.roles (key text primary key, name text not null, description text not null);
create table public.role_permissions (
  role text references public.roles(key) on delete cascade,
  permission text references public.permissions(key) on delete cascade,
  primary key (role, permission)
);
insert into public.permissions values
 ('records.read','View records'),('records.write','Create and edit records'),('records.delete','Delete records'),
 ('evidence.manage','Register evidence and custody events'),('ai.use','Use Forge AI'),
 ('automation.manage','Manage schedules, workflows and jobs'),('audit.read','Read the audit log'),('org.admin','Manage members, invitations and settings');
insert into public.roles values
 ('owner','Owner','Full control'),('admin','Administrator','Everything except ownership'),
 ('analyst','Analyst','Day-to-day investigation work'),('viewer','Viewer','Read only');
insert into public.role_permissions select r.key, p.key from public.roles r cross join public.permissions p where r.key in ('owner','admin');
insert into public.role_permissions select 'analyst', unnest(array['records.read','records.write','records.delete','evidence.manage','ai.use','automation.manage']);
insert into public.role_permissions values ('viewer','records.read');

create table public.memberships (
  org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null references public.roles(key),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships (user_id);
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  role text not null references public.roles(key) check (role <> 'owner'),
  token_hash text not null unique,
  invited_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz, revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- SECURITY DEFINER so policies can consult memberships without recursing into them.
create function app.my_orgs(perm text) returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.org_id from public.memberships m
  join public.role_permissions rp on rp.role = m.role and rp.permission = perm
  where m.user_id = app.uid() and app.mfa_ok()
$$;
create function app.shares_org(other uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.mfa_ok() and exists (select 1 from public.memberships a join public.memberships b using (org_id)
    where a.user_id = app.uid() and b.user_id = other)
$$;
-- Lets a revoked session be refused immediately instead of when its token expires.
create function app.session_active() returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from auth.sessions s where s.id = (app.claims()->>'session_id')::uuid and s.user_id = app.uid()
                 and (s.not_after is null or s.not_after > now()));
end $$;

-- Append-only, hash-chained per organisation.
create table public.audit_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organisations(id) on delete cascade,
  actor_id uuid,
  action text not null check (length(action) <= 80),
  entity_type text, entity_id text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default clock_timestamp(),
  prev_hash text, hash text not null
);
create index on public.audit_events (org_id, id desc);
create index on public.audit_events (entity_type, entity_id);
create function app.audit_hash(a public.audit_events) returns text language sql immutable as $$
  select encode(sha256(convert_to(concat_ws('|', coalesce(a.prev_hash,''), a.org_id, coalesce(a.actor_id::text,''), a.action,
    coalesce(a.entity_type,''), coalesce(a.entity_id,''), a.detail::text, extract(epoch from a.created_at)::text), 'UTF8')), 'hex')
$$;
create function app.audit_chain() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.org_id::text, 7));
  new.created_at := clock_timestamp();
  new.prev_hash := (select e.hash from public.audit_events e where e.org_id = new.org_id order by e.id desc limit 1);
  new.hash := app.audit_hash(new);
  return new;
end $$;
create trigger audit_chain before insert on public.audit_events for each row execute function app.audit_chain();
create function app.audit(org uuid, act text, etype text, eid text, det jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(app.claims()->>'role','') <> 'service_role' and not exists (select 1 from public.memberships where org_id = org and user_id = app.uid()) then raise insufficient_privilege; end if;
  insert into public.audit_events (org_id, actor_id, action, entity_type, entity_id, detail, hash)
  values (org, app.uid(), act, etype, eid, coalesce(det,'{}'), '');
end $$;
-- Returns the first event whose hash does not match, or null when the chain is intact.
create function app.audit_verify(org uuid) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare r public.audit_events; prev text := null;
begin
  if org not in (select app.my_orgs('audit.read')) then raise insufficient_privilege; end if;
  for r in select * from public.audit_events where org_id = org order by id loop
    if r.prev_hash is distinct from prev or r.hash <> app.audit_hash(r) then return r.id; end if;
    prev := r.hash;
  end loop;
  return null;
end $$;

create function app.forbid_change() returns trigger language plpgsql as $$
begin
  -- Cascades from deleting a whole organisation are the only way these rows go.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception '% is append-only', tg_table_name using errcode = 'restrict_violation';
end $$;
create trigger append_only before update or delete on public.audit_events for each row execute function app.forbid_change();
create function app.touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create table public.app_settings (
  org_id uuid not null references public.organisations(id) on delete cascade,
  key text not null, value jsonb not null, updated_at timestamptz not null default now(),
  primary key (org_id, key)
);
