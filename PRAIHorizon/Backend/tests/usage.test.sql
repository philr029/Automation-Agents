do $$
declare
  ok boolean;
  n integer;
begin
  set local role service_role;
  assert public.horizon_ai_reserve('all', '2026-12-18', 2, 3), 'first reservation fits';
  assert not public.horizon_ai_reserve('all', '2026-12-18', 2, 3), 'second would exceed the limit';
  assert public.horizon_ai_reserve('all', '2026-12-18', 1, 3), 'the remainder fits';
  assert public.horizon_ai_reserve('all', '2026-12-19', 3, 3), 'a new window starts from zero';
  assert not public.horizon_ai_reserve('x', 'w', 0, 3), 'zero is refused';
  assert not public.horizon_ai_reserve('x', 'w', -5, 3), 'negative amounts are refused';
  assert not public.horizon_ai_reserve('x', 'w', 4, 3), 'more than the limit is refused';
  perform public.horizon_ai_release('all', '2026-12-18', 2);
  assert public.horizon_ai_reserve('all', '2026-12-18', 2, 3), 'released allowance can be used again';
  perform public.horizon_ai_release('all', '2026-12-18', 99);
  select total into n from public.horizon_ai_usage where key = 'all' and usage_window = '2026-12-18';
  assert n = 0, 'a counter never goes below zero';
  reset role;

  update public.horizon_ai_usage set updated_at = now() - interval '4 days' where usage_window = '2026-12-19';
  set local role service_role;
  perform public.horizon_ai_reserve('tidy', 'w', 1, 3);
  reset role;
  select count(*) into n from public.horizon_ai_usage where usage_window = '2026-12-19';
  assert n = 0, 'old rows are removed';
  raise notice 'ok - counters reserve, refuse, release and tidy up';

  for ok in select has_function_privilege(r, 'public.horizon_ai_reserve(text, text, integer, integer)', 'execute')
              or has_function_privilege(r, 'public.horizon_ai_release(text, text, integer)', 'execute')
              or has_table_privilege(r, 'public.horizon_ai_usage', 'select, insert, update, delete')
            from unnest(array['anon', 'authenticated']) r loop
    assert not ok, 'anon and authenticated have no access';
  end loop;
  select count(*) into n from pg_class where oid = 'public.horizon_ai_usage'::regclass and relrowsecurity and relforcerowsecurity;
  assert n = 1, 'row-level security is enabled and forced';
  raise notice 'ok - anon and authenticated are locked out; row-level security is forced';
end $$;
