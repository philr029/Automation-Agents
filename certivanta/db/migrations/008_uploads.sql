-- Large files arrive in parts, because hosts limit the size of one request. Parts are joined, checked and removed when the form is saved.
create table uploads (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, user_id uuid not null references users on delete cascade,
  name text not null check (length(name) between 1 and 255), size int not null check (size between 1 and 26214400), created_at timestamptz not null default now(), unique (org_id, id)
);
create table upload_parts (
  upload_id uuid not null, org_id uuid not null, n int not null check (n between 0 and 99), storage_key text not null unique,
  primary key (upload_id, n), foreign key (org_id, upload_id) references uploads (org_id, id) on delete cascade
);
create index on uploads (created_at);
alter table uploads enable row level security; alter table upload_parts enable row level security;
revoke all on uploads, upload_parts from public;
grant select, insert, delete on uploads to certivanta_app; grant select, insert on upload_parts to certivanta_app;
-- An unfinished upload belongs to one person in one organisation. Nobody else can see it, whatever their role.
-- Only roles that may add to files may start one.
create policy read_own on uploads for select using (org_id = (select app_org()) and user_id = (select app_user()) and (select app_role()) is not null);
create policy start_own on uploads for insert with check (org_id = (select app_org()) and user_id = (select app_user()) and (select app_role()) in ('org_admin','compliance_manager','consultant','department_manager','internal_auditor'));
create policy remove_own on uploads for delete using (org_id = (select app_org()) and user_id = (select app_user()));
create policy read_own on upload_parts for select using (org_id = (select app_org()) and exists (select 1 from uploads u where u.id = upload_id));
create policy add_own on upload_parts for insert with check (org_id = (select app_org()) and exists (select 1 from uploads u where u.id = upload_id));
