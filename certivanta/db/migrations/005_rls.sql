-- Every table has RLS on. A table with no policy is closed to the app role.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations' loop execute format('alter table %I enable row level security', t.tablename); end loop;
end $$;
revoke all on all tables in schema public from public;
revoke execute on all functions in schema public from public;
grant usage on schema public to certivanta_app;
grant execute on function app_user(), app_org(), app_role(), app_platform_role(), next_ref(uuid, text), touch(), guard_policy() to certivanta_app;
grant usage on all sequences in schema public to certivanta_app;

-- Registers: who may read and who may write, per table.
do $$
declare
  staff text := $q$'{org_admin,compliance_manager,internal_auditor,department_manager,reviewer,consultant}'$q$;
  managers text := $q$'{org_admin,compliance_manager,consultant}'$q$;
  contributors text := $q$'{org_admin,compliance_manager,consultant,department_manager,internal_auditor}'$q$;
  auditors text := $q$'{org_admin,compliance_manager,consultant,internal_auditor}'$q$;
  t text; r text; w text;
  spec text[][] := array[
    ['org_frameworks',managers],['assessments',managers],['assessment_answers',contributors],['assessment_versions',contributors],['evidence',contributors],['files',contributors],
    ['controls',managers],['risks',contributors],['actions',contributors],['audits',auditors],['audit_items',auditors],['findings',auditors],['policies',managers],['policy_versions',managers],
    ['assets',contributors],['suppliers',managers],['ai_use_cases',contributors],['objectives',managers],['management_reviews',managers],['record_links',contributors],['reports',contributors],
    ['workflows',managers],['integration_checks',managers],['training_seats',managers]];
begin
  for i in 1 .. array_length(spec, 1) loop
    t := spec[i][1]; w := spec[i][2]; r := staff;
    execute format('grant select, insert, update on %I to certivanta_app', t);
    execute format('create policy read_own_org on %I for select using (org_id = (select app_org()) and (select app_role()) = any (%s::org_role[]))', t, r);
    execute format('create policy insert_own_org on %I for insert with check (org_id = (select app_org()) and (select app_role()) = any (%s::org_role[]))', t, w);
    execute format('create policy update_own_org on %I for update using (org_id = (select app_org()) and (select app_role()) = any (%s::org_role[])) with check (org_id = (select app_org()))', t, w);
  end loop;
end $$;
grant delete on record_links, audit_items, org_frameworks to certivanta_app;
create policy delete_own_org on record_links for delete using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','department_manager','internal_auditor'));
create policy delete_own_org on audit_items for delete using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','internal_auditor'));
create policy delete_own_org on org_frameworks for delete using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant'));
-- History rows are append only.
revoke update on assessment_versions, policy_versions, integration_checks, training_seats from certivanta_app;

-- Organisation and people
grant select on organisations to certivanta_app;
grant update (name, industry, employee_count, brand_colour, retention_months, risk_escalation_score, ai_enabled, require_mfa, dashboard_widgets, deletion_requested_at) on organisations to certivanta_app;
create policy read_own on organisations for select using (id = (select app_org()) and (select app_role()) is not null);
create policy admin_update on organisations for update using (id = (select app_org()) and (select app_role()) = 'org_admin') with check (id = (select app_org()));
grant select (id, name, email, platform_role, mfa_enabled) on users to certivanta_app;
create policy same_org on users for select using (id = (select app_user()) or exists (select 1 from memberships m where m.user_id = users.id and m.org_id = (select app_org())) and (select app_role()) is not null or (select app_platform_role()) is not null and platform_role is not null);
grant select, update (role, active) on memberships to certivanta_app;
create policy read_own on memberships for select using (user_id = (select app_user()) or org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','reviewer','internal_auditor','department_manager'));
create policy admin_update on memberships for update using (org_id = (select app_org()) and (select app_role()) = 'org_admin' and user_id <> (select app_user())) with check (org_id = (select app_org()));
grant select, insert, update on people to certivanta_app;
create policy read_people on people for select using (org_id = (select app_org()) and ((select app_role()) in ('org_admin','compliance_manager','consultant','internal_auditor','department_manager','reviewer') or user_id = (select app_user())));
create policy write_people on people for insert with check (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant'));
create policy update_people on people for update using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant')) with check (org_id = (select app_org()));

-- Employees: published policies, their own acknowledgements, their own incident reports, their own training.
create policy employee_read_published on policies for select using (org_id = (select app_org()) and status = 'published' and archived_at is null and (select app_role()) = 'employee');
grant select, insert on policy_acks to certivanta_app;
create policy read_acks on policy_acks for select using (org_id = (select app_org()) and ((select app_role()) <> 'employee' or user_id = (select app_user())));
create policy own_ack on policy_acks for insert with check (org_id = (select app_org()) and user_id = (select app_user()) and (select app_role()) is not null
  and exists (select 1 from people p where p.id = person_id and p.user_id = (select app_user()))
  and exists (select 1 from policies p where p.id = policy_id and p.version = policy_acks.version and p.status = 'published'));
grant select, insert, update on incidents to certivanta_app;
create policy read_incidents on incidents for select using (org_id = (select app_org()) and ((select app_role()) <> 'employee' or reported_by = (select app_user())));
create policy report_incident on incidents for insert with check (org_id = (select app_org()) and (select app_role()) <> 'reviewer' and reported_by = (select app_user()));
create policy manage_incidents on incidents for update using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','department_manager','internal_auditor')) with check (org_id = (select app_org()));
grant select on risk_history to certivanta_app;
create policy read_history on risk_history for select using (org_id = (select app_org()) and (select app_role()) <> 'employee');

grant select on courses to certivanta_app;
grant insert, update on courses to certivanta_app;
create policy read_courses on courses for select using (status = 'published' or (select app_platform_role()) is not null);
create policy author_courses on courses for insert with check ((select app_platform_role()) is not null);
create policy edit_courses on courses for update using ((select app_platform_role()) is not null);
grant select, insert, update on enrolments to certivanta_app;
create function my_person() returns uuid language sql stable security definer set search_path = public as $$ select id from people where user_id = app_user() and org_id = app_org() and archived_at is null $$;
revoke execute on function my_person() from public; grant execute on function my_person() to certivanta_app;
create policy read_enrolments on enrolments for select using (org_id = (select app_org()) and ((select app_role()) in ('org_admin','compliance_manager','consultant','department_manager','internal_auditor','reviewer') or person_id = (select my_person())));
create policy assign on enrolments for insert with check (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','department_manager'));
create policy manage_enrolments on enrolments for update using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','department_manager')) with check (org_id = (select app_org()));
grant select, insert on lesson_progress to certivanta_app;
create policy read_progress on lesson_progress for select using (org_id = (select app_org()) and exists (select 1 from enrolments e where e.id = enrolment_id));
create policy own_progress on lesson_progress for insert with check (org_id = (select app_org()) and exists (select 1 from enrolments e where e.id = enrolment_id and e.person_id = (select my_person())));
grant select on attempts, certificates to certivanta_app;   -- written only by the marking service
create policy read_attempts on attempts for select using (org_id = (select app_org()) and exists (select 1 from enrolments e where e.id = enrolment_id));
create policy read_certs on certificates for select using (org_id = (select app_org()) and exists (select 1 from enrolments e where e.id = enrolment_id));

-- Append-only audit trail
grant select, insert on audit_log to certivanta_app;
create policy read_audit on audit_log for select using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant','internal_auditor','reviewer') or org_id is null and (select app_platform_role()) in ('owner','admin'));
create policy write_audit on audit_log for insert with check (user_id = (select app_user()) and (org_id = (select app_org()) or org_id is null and (select app_platform_role()) is not null));
grant select, update (read_at) on notifications to certivanta_app;
create policy own_notifications on notifications for select using (user_id = (select app_user()) and org_id = (select app_org()));
create policy mark_read on notifications for update using (user_id = (select app_user()) and org_id = (select app_org()));
grant select on workflow_runs to certivanta_app;
create policy read_runs on workflow_runs for select using (org_id = (select app_org()) and (select app_role()) <> 'employee');
-- The encrypted secret column is never granted to the app role.
grant select (org_id, provider, mode, status, settings, connected_by, last_sync_at, last_error), insert (org_id, provider, mode, status, settings, connected_by), update (mode, status, settings, last_sync_at, last_error) on integrations to certivanta_app;
create policy read_integrations on integrations for select using (org_id = (select app_org()) and (select app_role()) in ('org_admin','compliance_manager','consultant'));
create policy add_integrations on integrations for insert with check (org_id = (select app_org()) and (select app_role()) = 'org_admin');
create policy edit_integrations on integrations for update using (org_id = (select app_org()) and (select app_role()) = 'org_admin') with check (org_id = (select app_org()));
grant select, insert on ai_messages to certivanta_app;
create policy own_messages on ai_messages for select using (org_id = (select app_org()) and user_id = (select app_user()));
create policy write_messages on ai_messages for insert with check (org_id = (select app_org()) and user_id = (select app_user()) and (select app_role()) is not null);

-- Support: customers see their own organisation's tickets and never internal notes.
grant select, insert, update on tickets to certivanta_app; grant select, insert on ticket_messages to certivanta_app;
create policy see_tickets on tickets for select using ((select app_platform_role()) is not null or org_id = (select app_org()) and (requester_id = (select app_user()) or (select app_role()) in ('org_admin','compliance_manager')));
create policy raise_ticket on tickets for insert with check (requester_id = (select app_user()) and org_id = (select app_org()) and (select app_role()) is not null);
create policy work_ticket on tickets for update using ((select app_platform_role()) is not null);
create policy see_messages on ticket_messages for select using (exists (select 1 from tickets t where t.id = ticket_id) and (not internal or (select app_platform_role()) is not null));
create policy add_message on ticket_messages for insert with check (author_id = (select app_user()) and exists (select 1 from tickets t where t.id = ticket_id) and (not internal or (select app_platform_role()) is not null));

-- Certivanta's own business records: platform staff only; money: owner and admin only.
do $$ declare t text; begin
  foreach t in array array['leads','clients','deals','bookings','proposals','contracts','projects','response_templates','service_incidents'] loop
    execute format('grant select, insert, update on %I to certivanta_app', t);
    execute format('create policy platform_staff on %I using ((select app_platform_role()) is not null) with check ((select app_platform_role()) is not null)', t);
  end loop;
  foreach t in array array['invoices','expenses','subscriptions','price_items','settings','site_content'] loop
    execute format('grant select, insert, update on %I to certivanta_app', t);
    execute format('create policy platform_admin on %I using ((select app_platform_role()) in (''owner'',''admin'')) with check ((select app_platform_role()) in (''owner'',''admin''))', t);
  end loop;
end $$;
grant select, insert, update, delete on mapping_reviews to certivanta_app;
create policy read_mapping on mapping_reviews for select using ((select app_role()) is not null or (select app_platform_role()) is not null);
create policy verify_mapping on mapping_reviews using ((select app_platform_role()) is not null) with check (verified_by = (select app_user()) and (select app_platform_role()) is not null);
grant select on page_views to certivanta_app;
create policy staff_views on page_views for select using ((select app_platform_role()) is not null);
