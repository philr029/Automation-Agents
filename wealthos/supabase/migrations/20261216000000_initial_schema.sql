-- PR AI — WealthOS: initial schema.
--
-- Principles
--   * Every table carries user_id and has row-level security ENABLED and FORCED.
--   * Policies allow only the owner, and require an MFA-verified session (aal2)
--     once the user has enrolled a second factor.
--   * Column names match src/lib/data/schema.ts exactly.
--   * Money is numeric(14,2); units numeric(20,6). No floats in storage.

create schema if not exists private;

-- True when the session satisfies MFA: aal2 if the user has a verified factor,
-- otherwise any authenticated session. SECURITY DEFINER so it can read auth.mfa_factors.
create or replace function private.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    )
    then coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    else true
  end;
$$;

revoke all on function private.mfa_ok() from public;
grant usage on schema private to authenticated;
grant execute on function private.mfa_ok() to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  provider text not null default '',
  type text not null check (type in (
    'current','savings','cash_isa','stocks_shares_isa','lifetime_isa','gia','other_investment',
    'workplace_pension','sipp','property','other_asset','credit_card','loan','mortgage')),
  balance numeric(14,2) not null default 0,
  platform_fee_pct numeric(7,4) not null default 0,
  interest_rate_pct numeric(7,4) not null default 0,
  is_emergency_fund boolean not null default false,
  include_in_net_worth boolean not null default true,
  archived boolean not null default false,
  notes text not null default ''
);

create table public.holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  symbol text not null default '',
  kind text not null check (kind in ('etf','fund','share','bond','cash','other')),
  asset_class text not null check (asset_class in ('equity','bond','cash','property','commodity','multi_asset','other')),
  units numeric(20,6) not null check (units >= 0),
  price numeric(14,4) not null check (price >= 0),
  price_date date not null,
  book_cost numeric(14,2) not null check (book_cost >= 0),
  ocf_pct numeric(7,4) not null default 0,
  region text not null default '',
  sector text not null default '',
  region_weights jsonb,
  sector_weights jsonb
);

create table public.investment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  holding_id uuid references public.holdings (id) on delete set null,
  date date not null,
  type text not null check (type in ('contribution','withdrawal','buy','sell','dividend','interest','fee')),
  amount numeric(14,2) not null check (amount >= 0),
  units numeric(20,6) check (units is null or units >= 0),
  notes text not null default ''
);

create table public.valuations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  date date not null,
  value numeric(14,2) not null
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null check (kind in ('income','expense')),
  "group" text not null default 'discretionary' check ("group" in ('essential','discretionary')),
  monthly_budget numeric(14,2) not null default 0 check (monthly_budget >= 0)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  account_id uuid references public.accounts (id) on delete set null,
  category_id uuid references public.categories (id) on delete set null,
  date date not null,
  description text not null check (char_length(description) between 1 and 200),
  amount numeric(14,2) not null,
  type text not null check (type in ('income','expense','transfer')),
  notes text not null default ''
);

create table public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null check (kind in ('income','expense')),
  amount numeric(14,2) not null check (amount >= 0),
  frequency text not null check (frequency in ('weekly','fortnightly','four_weekly','monthly','quarterly','annual')),
  next_date date not null,
  category_id uuid references public.categories (id) on delete set null,
  active boolean not null default true,
  is_salary boolean not null default false,
  notes text not null default ''
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('ai','software','streaming','gaming','training','mobile','other')),
  amount numeric(14,2) not null check (amount >= 0),
  frequency text not null check (frequency in ('weekly','fortnightly','four_weekly','monthly','quarterly','annual')),
  next_renewal date not null,
  status text not null default 'active' check (status in ('active','paused','cancelled')),
  value_rating smallint check (value_rating between 1 and 5),
  cancel_candidate boolean not null default false,
  usage_notes text not null default '',
  price_history jsonb not null default '[]'::jsonb
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null,
  target_amount numeric(14,2) not null check (target_amount >= 0),
  current_amount numeric(14,2) not null default 0 check (current_amount >= 0),
  linked_account_id uuid references public.accounts (id) on delete set null,
  deadline date,
  monthly_contribution numeric(14,2) not null default 0 check (monthly_contribution >= 0),
  expected_return_pct numeric(7,4) not null default 0,
  notes text not null default ''
);

create table public.scenarios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  params jsonb not null
);

create table public.net_worth_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  date date not null,
  assets numeric(14,2) not null,
  liabilities numeric(14,2) not null,
  net_worth numeric(14,2) not null,
  breakdown jsonb not null default '{}'::jsonb,
  unique (user_id, date)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null,
  title text not null,
  body text not null default '',
  href text not null default '',
  read boolean not null default false,
  dedupe_key text not null default ''
);

create table public.job_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  job_key text not null,
  enabled boolean not null,
  unique (user_id, job_key)
);

-- The unique constraint is the duplicate-execution guard: a second run of the
-- same job for the same period cannot be inserted.
create table public.job_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  job_key text not null,
  period_key text not null,
  status text not null check (status in ('running','succeeded','failed')),
  attempts integer not null default 0,
  trigger text not null check (trigger in ('schedule','manual')),
  started_at timestamptz not null,
  finished_at timestamptz,
  log text not null default '',
  error text not null default '',
  unique (user_id, job_key, period_key)
);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  agent text not null,
  role text not null check (role in ('user','assistant')),
  content text not null,
  provider text not null default ''
);

-- Append-only: there are no UPDATE or DELETE policies for this table.
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  action text not null,
  entity text not null,
  entity_id text not null default '',
  detail text not null default ''
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index on public.accounts (user_id);
create index on public.holdings (user_id, account_id);
create index on public.investment_transactions (user_id, date desc);
create index on public.investment_transactions (account_id);
create index on public.investment_transactions (holding_id);
create index on public.valuations (user_id, account_id, date);
create index on public.categories (user_id);
create index on public.transactions (user_id, date desc);
create index on public.transactions (account_id);
create index on public.transactions (category_id);
create index on public.recurring_items (user_id);
create index on public.recurring_items (category_id);
create index on public.subscriptions (user_id);
create index on public.goals (user_id);
create index on public.goals (linked_account_id);
create index on public.scenarios (user_id);
create index on public.notifications (user_id, created_at desc);
create index on public.job_runs (user_id, started_at desc);
create index on public.ai_messages (user_id, agent, created_at);
create index on public.audit_log (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'settings','accounts','holdings','investment_transactions','valuations','categories','transactions',
    'recurring_items','subscriptions','goals','scenarios','net_worth_snapshots','notifications',
    'job_settings','job_runs','ai_messages','audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format(
      'create policy "owner can read" on public.%I for select to authenticated
         using ((select auth.uid()) = user_id and (select private.mfa_ok()))', t);
    execute format(
      'create policy "owner can insert" on public.%I for insert to authenticated
         with check ((select auth.uid()) = user_id and (select private.mfa_ok()))', t);
    if t <> 'audit_log' then
      execute format(
        'create policy "owner can update" on public.%I for update to authenticated
           using ((select auth.uid()) = user_id and (select private.mfa_ok()))
           with check ((select auth.uid()) = user_id)', t);
      execute format(
        'create policy "owner can delete" on public.%I for delete to authenticated
           using ((select auth.uid()) = user_id and (select private.mfa_ok()))', t);
    end if;
  end loop;
end
$$;

-- Child rows must point at parents owned by the same user. Without this a
-- crafted request could attach a holding to someone else's account id.
create or replace function private.owns_account(account uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select account is null or exists (
    select 1 from public.accounts a where a.id = account and a.user_id = (select auth.uid())
  );
$$;
revoke all on function private.owns_account(uuid) from public;
grant execute on function private.owns_account(uuid) to authenticated;

create policy "parent account is owned" on public.holdings as restrictive for insert to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned on update" on public.holdings as restrictive for update to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned" on public.investment_transactions as restrictive for insert to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned on update" on public.investment_transactions as restrictive for update to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned" on public.valuations as restrictive for insert to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned on update" on public.valuations as restrictive for update to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned" on public.transactions as restrictive for insert to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned on update" on public.transactions as restrictive for update to authenticated
  with check ((select private.owns_account(account_id)));
create policy "parent account is owned" on public.goals as restrictive for insert to authenticated
  with check ((select private.owns_account(linked_account_id)));
create policy "parent account is owned on update" on public.goals as restrictive for update to authenticated
  with check ((select private.owns_account(linked_account_id)));

-- ---------------------------------------------------------------------------
-- Right to erasure: delete every record the caller owns, in one transaction.
-- SECURITY INVOKER, so row-level security still applies to each delete.
-- The audit log is removed by a definer helper because it has no delete policy.
-- ---------------------------------------------------------------------------
create or replace function private.purge_audit_log()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.audit_log where user_id = (select auth.uid());
$$;
revoke all on function private.purge_audit_log() from public;
grant execute on function private.purge_audit_log() to authenticated;

create or replace function public.delete_my_data()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated';
  end if;
  delete from public.ai_messages where user_id = (select auth.uid());
  delete from public.notifications where user_id = (select auth.uid());
  delete from public.job_runs where user_id = (select auth.uid());
  delete from public.job_settings where user_id = (select auth.uid());
  delete from public.net_worth_snapshots where user_id = (select auth.uid());
  delete from public.scenarios where user_id = (select auth.uid());
  delete from public.goals where user_id = (select auth.uid());
  delete from public.subscriptions where user_id = (select auth.uid());
  delete from public.recurring_items where user_id = (select auth.uid());
  delete from public.transactions where user_id = (select auth.uid());
  delete from public.categories where user_id = (select auth.uid());
  delete from public.accounts where user_id = (select auth.uid()); -- cascades to holdings, investment transactions, valuations
  delete from public.settings where user_id = (select auth.uid());
  perform private.purge_audit_log();
end;
$$;
revoke all on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;
