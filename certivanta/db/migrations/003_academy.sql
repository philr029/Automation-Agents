create table courses (
  slug text primary key, title text not null, category text not null, status text not null default 'draft' check (status in ('draft','published')),
  version int not null default 1, price_pence int not null default 1999, pass_mark int not null default 70, refresher_months int not null default 0, max_attempts int not null default 5,
  minutes int not null default 30, flagship boolean not null default false, content jsonb not null, updated_by uuid, updated_at timestamptz not null default now()
);
create table enrolments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, person_id uuid not null, course_slug text not null references courses,
  mandatory boolean not null default false, due_date date, status text not null default 'assigned' check (status in ('assigned','in_progress','completed')), score int,
  assigned_by uuid, created_at timestamptz not null default now(), started_at timestamptz, completed_at timestamptz, refresher_due date, archived_at timestamptz,
  unique (org_id, id), foreign key (org_id, person_id) references people (org_id, id) on delete cascade
);
create unique index one_open_enrolment on enrolments (person_id, course_slug) where status <> 'completed' and archived_at is null;
create table lesson_progress (org_id uuid not null, enrolment_id uuid not null, lesson_slug text not null, completed_at timestamptz not null default now(), primary key (enrolment_id, lesson_slug), foreign key (org_id, enrolment_id) references enrolments (org_id, id) on delete cascade);
create table attempts (id uuid primary key default gen_random_uuid(), org_id uuid not null, enrolment_id uuid not null, answers jsonb not null, score int not null, passed boolean not null, at timestamptz not null default now(), foreign key (org_id, enrolment_id) references enrolments (org_id, id) on delete cascade);
create table certificates (id uuid primary key default gen_random_uuid(), code text not null unique, org_id uuid not null, enrolment_id uuid not null unique, person_name text not null, course_title text not null, score int not null, issued_on date not null default current_date, expires_on date, revoked_at timestamptz, foreign key (org_id, enrolment_id) references enrolments (org_id, id) on delete cascade);
create table training_seats (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, course_slug text references courses, quantity int not null check (quantity > 0), source text not null, invoice_id uuid, created_at timestamptz not null default now());
