-- Row-level security. Anything not granted here is refused, including through Supabase's Data API.
grant usage on schema public, app to authenticated, service_role;
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
-- Migration helpers are for migrations only.
revoke execute on function app.base_columns(text), app.personal_columns(text) from authenticated;
grant all on all tables in schema public to service_role; grant select, insert, delete on app.used_tickets to service_role; grant usage on all sequences in schema public to service_role, authenticated;
do $$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' loop
  execute format('alter table public.%I enable row level security', t);
  -- Service role policy as well as BYPASSRLS, so self-hosted Postgres behaves the same.
  execute format('create policy service_all on public.%I to service_role using (true) with check (true)', t);
end loop; end $$;

-- The API never reads the auth schema directly. These are the only doors into it, and only the service role may use them.
create function app.directory(org uuid) returns table (id uuid, email text, display_name text, role text, preferences jsonb, created_at timestamptz) language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, p.display_name, m.role, p.preferences, m.created_at from public.memberships m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id where m.org_id = org order by m.created_at $$;
create function app.sessions_of(who uuid) returns table (id uuid, created_at timestamptz, last_used_at timestamptz, user_agent text, ip text) language sql stable security definer set search_path = '' as $$
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'utc', s.updated_at), s.user_agent, host(s.ip) from auth.sessions s where s.user_id = who order by 3 desc $$;
create function app.revoke_session(who uuid, sid uuid) returns boolean language plpgsql security definer set search_path = '' as $$
  begin delete from auth.sessions s where s.id = sid and s.user_id = who; return found; end $$;
create function app.member_by_email(mail text) returns table (org_id uuid, user_id uuid) language sql stable security definer set search_path = '' as $$
  select m.org_id, m.user_id from public.memberships m join auth.users u on u.id = m.user_id where lower(u.email) = lower(mail) limit 1 $$;
revoke execute on function app.directory(uuid), app.sessions_of(uuid), app.revoke_session(uuid, uuid), app.member_by_email(text) from public, authenticated;
grant execute on function app.directory(uuid), app.sessions_of(uuid), app.revoke_session(uuid, uuid), app.member_by_email(text) to service_role;

-- Organisation records.
do $$ declare t text; w text; begin
  foreach t in array array['files','clients','projects','engagements','authorisations','assets','checklist_items','findings','retests','incidents','incident_events','tasks',
    'alerts','log_imports','captures','cases','evidence','evidence_links','notes','risks','reports','kb_folders','kb_articles','attack_coverage','watchlist_items','saved_advisories','software_inventory','msft_snapshots','jobs','schedules','workflows','integrations'] loop
    w := case when t in ('cases','evidence','evidence_links') then 'evidence.manage' when t in ('jobs','schedules','workflows') then 'automation.manage' when t = 'integrations' then 'org.admin' else 'records.write' end;
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy read on public.%I for select to authenticated using (org_id in (select app.my_orgs(''records.read'')))', t);
    execute format('create policy ins on public.%I for insert to authenticated with check (org_id in (select app.my_orgs(%L)))', t, w);
    execute format('create policy upd on public.%I for update to authenticated using (org_id in (select app.my_orgs(%L))) with check (org_id in (select app.my_orgs(%L)))', t, w, w);
    execute format('create policy del on public.%I for delete to authenticated using (org_id in (select app.my_orgs(''records.delete'')) and org_id in (select app.my_orgs(%L)))', t, w);
  end loop;
  -- Read-only to users; written by triggers and workers.
  foreach t in array array['log_events','kb_versions','kb_links','workflow_runs','ai_usage','custody_events','app_settings','invitations'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy read on public.%I for select to authenticated using (org_id in (select app.my_orgs(%L)))', t, case when t='invitations' then 'org.admin' else 'records.read' end);
  end loop;
end $$;
-- Analysts queue import, capture and report jobs as part of ordinary work.
create policy ins_writer on public.jobs for insert to authenticated with check (kind in ('import_logs','analyse_capture','generate_report') and org_id in (select app.my_orgs('records.write')));
grant insert on public.custody_events to authenticated;
create policy ins on public.custody_events for insert to authenticated with check (org_id in (select app.my_orgs('evidence.manage')) and actor_id = app.uid()
  and exists (select 1 from public.evidence e where e.id = evidence_id and e.org_id = custody_events.org_id));

grant select on public.audit_events to authenticated;
create policy read on public.audit_events for select to authenticated using (org_id in (select app.my_orgs('audit.read')));

grant select on public.organisations, public.memberships, public.roles, public.permissions, public.role_permissions to authenticated;
create policy read on public.organisations for select to authenticated using (id in (select app.my_orgs('records.read')));
create policy read on public.memberships for select to authenticated using (org_id in (select app.my_orgs('records.read')));
create policy read on public.roles for select to authenticated using (true);
create policy read on public.permissions for select to authenticated using (true);
create policy read on public.role_permissions for select to authenticated using (true);
grant select on public.profiles to authenticated; grant update (display_name, timezone, preferences) on public.profiles to authenticated;
create policy read on public.profiles for select to authenticated using ((id = app.uid() and app.mfa_ok()) or app.shares_org(id));
create policy upd on public.profiles for update to authenticated using (id = app.uid() and app.mfa_ok()) with check (id = app.uid());

-- Personal rows.
do $$ declare t text; begin
  foreach t in array array['study_sessions','learning_goals','certifications','external_progress','lesson_notes','flashcard_reviews','tool_favourites','tool_usage','dashboard_layouts','ai_conversations'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy own on public.%I to authenticated using (user_id = app.uid() and app.mfa_ok()) with check (user_id = app.uid() and app.mfa_ok())', t);
  end loop;
  -- Graded server-side, so a user can read but not award themselves progress.
  foreach t in array array['lesson_progress','question_attempts','lab_attempts','xp_events','user_achievements'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy own on public.%I for select to authenticated using (user_id = app.uid() and app.mfa_ok())', t);
  end loop;
  foreach t in array array['learning_paths','lessons','flashcards','questions','labs','achievements','intel_feeds','advisories','attack_techniques'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy read on public.%I for select to authenticated using (app.mfa_ok())', t);
  end loop;
end $$;
-- A conversation must belong to an organisation the user is in.
create policy org_check on public.ai_conversations as restrictive for insert to authenticated with check (org_id in (select app.my_orgs('ai.use')));
grant select, insert on public.ai_messages to authenticated;
create policy own on public.ai_messages to authenticated using (conversation_id in (select id from public.ai_conversations)) with check (conversation_id in (select id from public.ai_conversations));
grant select on public.notifications to authenticated; grant update (read_at) on public.notifications to authenticated;
create policy read on public.notifications for select to authenticated using (user_id = app.uid() and app.mfa_ok());
create policy upd on public.notifications for update to authenticated using (user_id = app.uid() and app.mfa_ok()) with check (user_id = app.uid());

-- Child rows must point at parents in the same organisation. RLS alone does not check foreign keys.
create function app.same_org() returns trigger language plpgsql security definer set search_path = '' as $$
declare i int := 0; ref uuid; ok boolean;
begin
  while i < tg_nargs loop
    ref := (to_jsonb(new)->>tg_argv[i])::uuid;
    if ref is not null then
      execute format('select exists (select 1 from public.%I where id=$1 and org_id=$2)', tg_argv[i+1]) into ok using ref, new.org_id;
      if not ok then raise exception 'Related % not found', tg_argv[i+1] using errcode = 'foreign_key_violation'; end if;
    end if;
    i := i + 2;
  end loop;
  return new;
end $$;
do $$ declare r record; args text; begin
  for r in select c.conrelid::regclass::text rel, string_agg(format('%L,%L', a.attname, f.relname), ',') args
    from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1] join pg_class f on f.oid=c.confrelid join pg_namespace n on n.oid=f.relnamespace
    where c.contype='f' and array_length(c.conkey,1)=1 and n.nspname='public'
      and exists (select 1 from pg_attribute x where x.attrelid=c.conrelid and x.attname='org_id' and not x.attisdropped)
      and exists (select 1 from pg_attribute x where x.attrelid=c.confrelid and x.attname='org_id' and not x.attisdropped)
    group by 1 loop
    execute format('create trigger same_org before insert or update on %s for each row execute function app.same_org(%s)', r.rel, r.args);
  end loop;
end $$;
