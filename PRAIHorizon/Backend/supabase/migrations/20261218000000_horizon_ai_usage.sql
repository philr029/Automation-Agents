-- Usage counters for the Horizon AI backend. Only the edge function (service role) touches them.
create table if not exists public.horizon_ai_usage (
  key text not null,
  usage_window text not null,
  total integer not null default 0 check (total >= 0),
  updated_at timestamptz not null default now(),
  primary key (key, usage_window)
);

alter table public.horizon_ai_usage enable row level security;
alter table public.horizon_ai_usage force row level security;
-- No policies: anonymous and signed-in roles can read or write nothing.
revoke all on public.horizon_ai_usage from anon, authenticated;

-- Adds p_amount to a counter unless that would exceed p_limit. Atomic under concurrency.
create or replace function public.horizon_ai_reserve(p_key text, p_window text, p_amount integer, p_limit integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  reserved boolean;
begin
  if p_amount < 1 or p_amount > p_limit then
    return false;
  end if;
  delete from public.horizon_ai_usage where updated_at < now() - interval '3 days';
  insert into public.horizon_ai_usage as u (key, usage_window, total)
  values (p_key, p_window, p_amount)
  on conflict (key, usage_window) do update
    set total = u.total + excluded.total, updated_at = now()
    where u.total + excluded.total <= p_limit
  returning true into reserved;
  return coalesce(reserved, false);
end;
$$;

create or replace function public.horizon_ai_release(p_key text, p_window text, p_amount integer)
returns void
language sql
set search_path = ''
as $$
  update public.horizon_ai_usage
  set total = greatest(0, total - greatest(p_amount, 0)), updated_at = now()
  where key = p_key and usage_window = p_window;
$$;

revoke all on function public.horizon_ai_reserve(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.horizon_ai_release(text, text, integer) from public, anon, authenticated;
grant execute on function public.horizon_ai_reserve(text, text, integer, integer) to service_role;
grant execute on function public.horizon_ai_release(text, text, integer) to service_role;
