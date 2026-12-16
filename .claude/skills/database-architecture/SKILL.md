---
name: database-architecture
description: Rules for the WealthOS data layer - Supabase Postgres migrations with forced row-level security, zod schemas, the Store interface and its Supabase and demo implementations. Use when adding or changing a table, column, constraint, policy, index, seed data or Store method, or when writing code that reads or writes stored records.
---

# Database architecture

## Purpose

Keep the database, the zod schemas, the demo store and the erasure function in step, and
guarantee that every row is readable and writable only by its owner.

## When to use

- Adding or altering a table, column, check constraint, index, policy or SQL function.
- Changing `wealthos/src/lib/data/schema.ts`, `store.ts`, `supabase-store.ts`,
  `demo-store.ts` or `seed.ts`.
- Writing a page, action, job, report or agent that needs stored data.
- Reviewing a migration before it is applied.

## Workflow

1. Read `wealthos/supabase/migrations/20261216000000_initial_schema.sql` and the five files in
   `wealthos/src/lib/data`. Column names in SQL and zod match exactly.
2. Write a new migration file in `wealthos/supabase/migrations`, named
   `YYYYMMDDHHMMSS_short_description.sql`. One folder, forward-only.
3. For a new table, the migration must include:
   - `id uuid primary key default gen_random_uuid()`,
     `user_id uuid not null default auth.uid() references auth.users (id) on delete cascade`,
     `created_at timestamptz not null default now()`.
   - `not null` with defaults, and `check` constraints mirroring the zod limits and enums.
   - `alter table … enable row level security` and `alter table … force row level security`.
   - `revoke all on … from anon`.
   - Owner policies for `authenticated`: select, insert, update, delete, each requiring
     `(select auth.uid()) = user_id and (select private.mfa_ok())`. Omit update and delete for
     append-only tables, as `audit_log` does.
   - If the table references a parent (for example `account_id`): restrictive insert and
     update policies using `private.owns_account(…)` or an equivalent `security definer`
     helper with `set search_path = ''`, so a row cannot point at another user's parent.
   - An index on `user_id` plus the columns the app filters or orders by.
   - An explicit `on delete cascade` or `on delete set null` on every foreign key.
4. Update the zod schema in `TABLES` in `src/lib/data/schema.ts` in the same change: same
   column names, same limits, same enum values. Never include `id`, `user_id` or `created_at`.
   Add the table to `USER_WRITABLE` only if users edit it through forms.
5. Keep `DemoStore` at parity: add any unique constraint to its `UNIQUE` map, mirror the
   `on delete` behaviour in `remove`, and confirm `list` filtering and ordering work on the
   new columns.
6. Update `buildDemoData` in `src/lib/data/seed.ts` so demo mode has realistic synthetic rows
   for the new table or column.
7. Add the table to `public.delete_my_data()` in the new migration (`create or replace`),
   ordered so children are deleted before parents or covered by a cascade.
8. If the column is numeric, add its name to the `NUMERIC` set in `supabase-store.ts` so
   PostgREST string values are coerced to numbers.
9. If pages need the data, load it in `loadDataset` in `src/lib/insights.ts` and derive
   figures there.
10. Apply the migration to a local or branch database, run the tests, then complete the
    Validation list. Update `wealthos/docs/SECURITY.md` if policies changed.

## Constraints

- Postgres through Supabase only. No second database, ORM or migration tool.
- Never edit a migration that has been applied anywhere. Fix forward with a new migration.
- Every table: `user_id` defaulting to `auth.uid()`, RLS enabled and forced, owner policies,
  no grants to `anon`. A table without all of these must not be merged.
- All application code uses the `Store` interface obtained from `getContext` /
  `requireContext` in `src/lib/session.ts`. Never import a Supabase client, write SQL or call
  PostgREST from a page, component, action, job, report or agent.
- `SupabaseStore` filters every query by `user_id` as well as relying on RLS, because jobs
  run it with the service-role client, which bypasses RLS. New Store methods keep both.
- Both stores validate writes with `TABLES[table].parse`; `update` persists only the keys the
  caller sent. Rows returned to the app never include `user_id`.
- Money is `numeric(14,2)`, units `numeric(20,6)`, rates `numeric(7,4)`. Never `float`,
  `real` or `double precision`. In TypeScript, money is a plain number in pounds.
- Calendar dates are `date` columns and ISO `YYYY-MM-DD` strings in the app, validated by the
  `isoDate` schema. Only instants (`created_at`, `started_at`) are `timestamptz`.
- User preferences live in the single `settings.data` JSON document, validated by
  `settingsSchema`; add a field there, with a default, before adding a column.
- Uniqueness that guards behaviour (`job_runs` on job and period, `net_worth_snapshots` on
  date) is enforced by a database constraint and surfaced as `DuplicateError`.
- `security definer` functions live in the `private` schema, set an empty `search_path`,
  revoke from `public` and grant execute only to `authenticated`.
- No destructive migration (drop table or column, type narrowing) without asking the user and
  confirming a backup exists.

## Validation

- The migration applies cleanly to an empty database after all earlier migrations.
- For each new table, with two test users on a local Postgres or Supabase stack: user B cannot
  select, update or delete user A's rows; an insert with another user's `user_id` fails; an
  insert pointing at another user's parent row fails; `anon` gets nothing.
- `select relrowsecurity, relforcerowsecurity from pg_class` is true and true for the table.
- Zod schema and SQL agree on names, nullability, limits and enums; `npm run typecheck`
  passes.
- Demo mode (`WEALTHOS_DEMO_MODE=true`) lists, creates, edits and deletes the new records, and
  deleting a parent behaves as the database would.
- `delete_my_data()` leaves no row for the user in any table, including the new one.
- `grep -rn "supabase" wealthos/src/app wealthos/src/components` shows no client usage outside
  the login actions.
- `npm test` passes.
