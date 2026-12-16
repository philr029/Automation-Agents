-- Row-level security tests. Run by scripts/test-db.sh after the stub and the
-- migrations. Any failed assertion raises and stops psql with a non-zero exit.
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'alice@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'bob@example.com');

create function pg_temp.act_as(who uuid, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', who, 'aal', aal)::text, false);
$$;
create function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED: %', what; end if;
  raise notice 'ok - %', what;
end $$;
-- Runs a statement that must be refused by RLS or a privilege check.
create function pg_temp.expect_denied(stmt text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when insufficient_privilege or check_violation then
    raise notice 'ok - %', what;
    return;
  end;
  raise exception 'FAILED (statement was allowed): %', what;
end $$;

-- 1. Every public table has RLS enabled and forced.
select pg_temp.expect(
  (select count(*) = 17 and bool_and(relrowsecurity and relforcerowsecurity)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'),
  'all 17 tables have row-level security enabled and forced');

set role authenticated;

-- 2. Alice creates data.
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
insert into public.accounts (id, name, type, provider) values ('10000000-0000-4000-8000-00000000000a', 'Alice ISA', 'stocks_shares_isa', 'Example');
insert into public.holdings (account_id, name, kind, asset_class, units, price, price_date, book_cost) values ('10000000-0000-4000-8000-00000000000a', 'Global tracker', 'etf', 'equity', 10, 100, '2026-12-16', 900);
insert into public.settings (data) values ('{}');
insert into public.audit_log (action, entity) values ('create', 'accounts');
select pg_temp.expect((select count(*) = 1 from public.accounts), 'owner reads her own account');

-- 3. Bob sees nothing of Alice's and cannot touch it.
select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
select pg_temp.expect((select count(*) = 0 from public.accounts), 'another user reads no accounts');
select pg_temp.expect((select count(*) = 0 from public.holdings), 'another user reads no holdings');
select pg_temp.expect((select count(*) = 0 from public.settings), 'another user reads no settings');
select pg_temp.expect((select count(*) = 0 from public.audit_log), 'another user reads no audit entries');
update public.accounts set name = 'stolen';
delete from public.accounts;
select pg_temp.expect_denied(
  $$insert into public.accounts (user_id, name, type) values ('00000000-0000-4000-8000-00000000000a', 'forged', 'current')$$,
  'cannot insert a row owned by someone else');
select pg_temp.expect_denied(
  $$insert into public.holdings (account_id, name, kind, asset_class, units, price, price_date, book_cost) values ('10000000-0000-4000-8000-00000000000a', 'parasite', 'etf', 'equity', 1, 1, '2026-12-16', 1)$$,
  'cannot attach a holding to someone else''s account');

-- 4. Alice's data is intact; the audit log is append-only.
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a');
select pg_temp.expect((select name = 'Alice ISA' from public.accounts), 'other user''s update and delete changed nothing');
update public.audit_log set action = 'tampered';
delete from public.audit_log;
select pg_temp.expect((select count(*) = 1 and bool_and(action = 'create') from public.audit_log), 'audit log cannot be edited or deleted by its owner');

-- 5. Once a second factor is verified, an aal1 session is locked out.
reset role;
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-4000-8000-00000000000a', 'verified');
set role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a', 'aal1');
select pg_temp.expect((select count(*) = 0 from public.accounts), 'password-only session reads nothing once MFA is enrolled');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a', 'aal2');
select pg_temp.expect((select count(*) = 1 from public.accounts), 'MFA-verified session reads normally');

-- 6. Duplicate-execution guard for jobs.
insert into public.job_runs (job_key, period_key, status, attempts, trigger, started_at) values ('daily_dashboard', '2026-12-16', 'running', 0, 'schedule', now());
do $$
begin
  begin
    insert into public.job_runs (job_key, period_key, status, attempts, trigger, started_at) values ('daily_dashboard', '2026-12-16', 'running', 0, 'schedule', now());
  exception when unique_violation then
    raise notice 'ok - a second run for the same job and period is rejected';
    return;
  end;
  raise exception 'FAILED: duplicate job run was accepted';
end $$;

-- 7. Unauthenticated access.
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_denied('select count(*) from public.accounts', 'anonymous role has no table access');
select pg_temp.expect_denied('select public.delete_my_data()', 'anonymous role cannot call delete_my_data');

-- 8. Erasure removes everything the caller owns, including the audit log, and nothing else.
reset role;
set role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-00000000000b');
insert into public.accounts (name, type) values ('Bob current', 'current');
select pg_temp.act_as('00000000-0000-4000-8000-00000000000a', 'aal2');
select public.delete_my_data();
reset role;
select pg_temp.expect(
  (select count(*) = 0 from public.accounts where user_id = '00000000-0000-4000-8000-00000000000a')
  and (select count(*) = 0 from public.holdings)
  and (select count(*) = 0 from public.audit_log)
  and (select count(*) = 0 from public.settings)
  and (select count(*) = 0 from public.job_runs),
  'delete_my_data removes all of the caller''s rows');
select pg_temp.expect((select count(*) = 1 from public.accounts where user_id = '00000000-0000-4000-8000-00000000000b'), 'delete_my_data leaves other users untouched');

\echo 'All row-level security tests passed.'
