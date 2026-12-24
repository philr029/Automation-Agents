-- Two database roles. The owner role runs migrations, agent ingestion and scheduled jobs. The app role serves signed-in people and can only see rows these policies allow.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'sentinelpatch_app') then create role sentinelpatch_app login nosuperuser nobypassrls nocreatedb nocreaterole; end if; end $$;
grant usage on schema public to sentinelpatch_app;
create function app_user() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create function app_org() returns uuid language sql stable as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;
/* The person's role in one organisation: a direct membership, or their role at the managed service provider that looks after it. */
create function role_in(o uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select m.role from memberships m join users u on u.id = m.user_id where m.org_id = o and m.user_id = app_user() and m.active and u.disabled_at is null),
    (select case p.role when 'msp_admin' then 'org_admin' when 'msp_technician' then 'technician' else 'auditor' end from organisations g join provider_members p on p.provider_id = g.provider_id join users u on u.id = p.user_id where g.id = o and p.user_id = app_user() and u.disabled_at is null)) $$;
create function app_role() returns text language sql stable as $$ select role_in(app_org()) $$;
create function provider_role(p uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$ select role from provider_members where provider_id = p and user_id = app_user() $$;
revoke execute on function role_in(uuid), provider_role(uuid) from public;
grant execute on function role_in(uuid), provider_role(uuid), app_role(), app_org(), app_user() to sentinelpatch_app;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations' loop execute format('alter table %I enable row level security', t); end loop;
  -- Everyone in the organisation reads. Administrators and technicians change these.
  foreach t in array array['device_groups','devices','software','device_updates','assessments','findings','finding_events','posture_daily','tasks','ce_answers','ce_evidence','ce_actions'] loop
    execute format('grant select on %I to sentinelpatch_app', t);
    execute format('create policy org_read on %I for select using (org_id = (select app_org()) and (select app_role()) is not null)', t);
  end loop;
  foreach t in array array['device_groups','tasks','ce_answers','ce_evidence','ce_actions'] loop
    execute format('grant insert, update, delete on %I to sentinelpatch_app', t);
    execute format('create policy staff_write on %I for all using (org_id = (select app_org()) and (select app_role()) in (''org_admin'',''technician'')) with check (org_id = (select app_org()) and (select app_role()) in (''org_admin'',''technician''))', t);
  end loop;
end $$;
-- Collected facts cannot be edited by people. Only the fields a person decides can change.
grant update (group_id, owner_name, owner_email, status) on devices to sentinelpatch_app;
grant update (status, task_id, note, exception_until, due_on, resolved_at) on findings to sentinelpatch_app;
create policy staff_update on devices for update using (org_id = (select app_org()) and (select app_role()) in ('org_admin','technician')) with check (org_id = (select app_org()));
create policy staff_update on findings for update using (org_id = (select app_org()) and (select app_role()) in ('org_admin','technician')) with check (org_id = (select app_org()));
grant insert on finding_events to sentinelpatch_app;
create policy staff_add on finding_events for insert with check (org_id = (select app_org()) and (select app_role()) in ('org_admin','technician'));

grant select on device_certs to sentinelpatch_app; grant update (revoked_at, revoked_reason) on device_certs to sentinelpatch_app;
create policy org_read on device_certs for select using (org_id = (select app_org()) and (select app_role()) is not null);
create policy staff_revoke on device_certs for update using (org_id = (select app_org()) and (select app_role()) in ('org_admin','technician')) with check (revoked_at is not null);
grant select, insert on enrolment_tokens to sentinelpatch_app; grant update (revoked_at) on enrolment_tokens to sentinelpatch_app;
create policy staff_tokens on enrolment_tokens for all using (org_id = (select app_org()) and (select app_role()) in ('org_admin','technician')) with check (org_id = (select app_org()) and (select app_role()) in ('org_admin','technician'));

grant select on organisations to sentinelpatch_app; grant update (name, ai_enabled, require_mfa, sla_critical, sla_high, sla_medium, sla_low, offline_hours, retention_days) on organisations to sentinelpatch_app;
create policy see on organisations for select using (role_in(id) is not null);
create policy admin_update on organisations for update using (id = (select app_org()) and (select app_role()) = 'org_admin') with check (id = (select app_org()));
grant select, insert, delete on memberships to sentinelpatch_app; grant update (role, active) on memberships to sentinelpatch_app;
create policy see on memberships for select using (user_id = (select app_user()) or (org_id = (select app_org()) and (select app_role()) is not null));
create policy admin_write on memberships for all using (org_id = (select app_org()) and (select app_role()) = 'org_admin') with check (org_id = (select app_org()) and (select app_role()) = 'org_admin');
grant select, insert, delete on invitations to sentinelpatch_app;
create policy admin_all on invitations for all using (org_id = (select app_org()) and (select app_role()) = 'org_admin') with check (org_id = (select app_org()) and (select app_role()) = 'org_admin');
grant select (id, email, name, mfa_enabled, disabled_at, created_at) on users to sentinelpatch_app;
create policy see on users for select using (id = (select app_user()) or ((select app_role()) is not null and (exists (select 1 from memberships m where m.user_id = users.id and m.org_id = (select app_org())))));
grant select on providers, provider_members to sentinelpatch_app;
create policy see on providers for select using (provider_role(id) is not null);
create policy see on provider_members for select using (provider_role(provider_id) is not null);

grant select on advisories, advisory_products, feed_runs to sentinelpatch_app;
create policy signed_in on advisories for select using ((select app_user()) is not null);
create policy signed_in on advisory_products for select using ((select app_user()) is not null);
create policy signed_in on feed_runs for select using ((select app_user()) is not null);

-- The audit log can be added to and read, never changed.
grant select, insert on audit_log, ai_requests to sentinelpatch_app;
create policy org_read on audit_log for select using (org_id = (select app_org()) and (select app_role()) in ('org_admin','auditor'));
create policy org_add on audit_log for insert with check (org_id = (select app_org()) and (select app_role()) is not null and user_id = (select app_user()));
create policy org_read on ai_requests for select using (org_id = (select app_org()) and (select app_role()) in ('org_admin','auditor'));
create policy org_add on ai_requests for insert with check (org_id = (select app_org()) and (select app_role()) is not null and user_id = (select app_user()));
create function no_change() returns trigger language plpgsql as $$ begin raise exception 'the audit log cannot be changed'; end $$;
create trigger audit_no_update before update on audit_log for each row when (new.user_id is not null or (old.at, old.actor, old.action, old.entity, old.entity_id, old.detail, old.org_id) is distinct from (new.at, new.actor, new.action, new.entity, new.entity_id, new.detail, new.org_id)) execute function no_change();
/* An organisation must always keep one active administrator, unless a provider looks after it. */
create function keep_admin() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$ begin
  if old.role = 'org_admin' and old.active and (tg_op = 'DELETE' or new.role <> 'org_admin' or not new.active)
    and exists (select 1 from organisations where id = old.org_id and provider_id is null)
    and not exists (select 1 from memberships where org_id = old.org_id and user_id <> old.user_id and role = 'org_admin' and active) then raise exception 'An organisation needs at least one administrator'; end if;
  return coalesce(new, old); end $$;
create trigger keep_admin before update or delete on memberships for each row execute function keep_admin();
