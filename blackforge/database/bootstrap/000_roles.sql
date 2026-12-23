-- LOCAL AND CI ONLY. Supabase provisions these roles for you in the cloud.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then
    create role supabase_auth_admin login noinherit createrole password 'local-only';
  end if;
end $$;
create schema if not exists auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = 'auth';
do $$ begin execute format('grant create on database %I to supabase_auth_admin', current_database()); end $$;
