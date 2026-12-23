-- Content is global and read-only to users. Answers are not readable: the API grades with the service role.
create table public.learning_paths (slug text primary key, title text not null, summary text not null, domain text not null, level text not null, position int not null default 0, certification text, disclaimer text, prerequisites text[] not null default '{}');
create table public.lessons (path_slug text not null references public.learning_paths(slug) on delete cascade, slug text not null, position int not null, title text not null, minutes int not null, xp int not null, objectives text[] not null, body text not null, primary key (path_slug, slug));
create table public.flashcards (id text primary key, path_slug text not null, lesson_slug text not null, front text not null, back text not null, foreign key (path_slug, lesson_slug) references public.lessons on delete cascade);
create table public.questions (id text primary key, path_slug text not null, lesson_slug text not null, position int not null, kind text not null, prompt text not null, options jsonb not null, foreign key (path_slug, lesson_slug) references public.lessons on delete cascade);
create table public.question_answers (question_id text primary key references public.questions(id) on delete cascade, answer text[] not null, explanation text not null);
create table public.labs (slug text primary key, title text not null, summary text not null, topic text not null, level text not null, minutes int not null, xp int not null, position int not null, content jsonb not null);
create table public.lab_answers (lab_slug text primary key references public.labs(slug) on delete cascade, answers jsonb not null, feedback jsonb not null);
create table public.achievements (key text primary key, name text not null, description text not null, position int not null default 0);
insert into public.achievements values
 ('first_lesson','First heat','Complete your first lesson',1),('first_lab','Hands on','Complete your first lab',2),('path_complete','Tempered','Finish every lesson in a path',3),
 ('streak_7','Seven-day streak','Study seven days in a row',4),('streak_30','Thirty-day streak','Study thirty days in a row',5),('xp_1000','Four figures','Earn 1,000 XP',6),
 ('labs_5','Case load','Pass five labs',7),('perfect_lab','Clean strike','Score full marks in a lab',8),('cards_100','Recall','Review 100 flashcards',9);

-- Personal progress: visible to its owner only, never to the organisation.
create function app.personal_columns(tbl text) returns void language plpgsql as $$
begin
  execute format('alter table public.%I add column id uuid primary key default gen_random_uuid(), add column user_id uuid not null default app.uid() references auth.users(id) on delete cascade, add column created_at timestamptz not null default now(), add column updated_at timestamptz not null default now()', tbl);
  execute format('create index on public.%I (user_id)', tbl);
  execute format('create trigger touch before update on public.%I for each row execute function app.touch()', tbl);
end $$;
create table public.lesson_progress (path_slug text not null, lesson_slug text not null, status text not null default 'started' check (status in ('started','complete')), completed_at timestamptz, foreign key (path_slug, lesson_slug) references public.lessons on delete cascade);
select app.personal_columns('lesson_progress'); create unique index on public.lesson_progress (user_id, path_slug, lesson_slug);
create table public.question_attempts (question_id text not null references public.questions(id) on delete cascade, chosen text[] not null, correct boolean not null);
select app.personal_columns('question_attempts');
create table public.flashcard_reviews (flashcard_id text not null references public.flashcards(id) on delete cascade, interval_days int not null default 0, ease numeric(3,2) not null default 2.5, repetitions int not null default 0, due_on date not null default current_date, reviews int not null default 0);
select app.personal_columns('flashcard_reviews'); create unique index on public.flashcard_reviews (user_id, flashcard_id);
create table public.lab_attempts (lab_slug text not null references public.labs(slug) on delete cascade, score int not null, max_score int not null, passed boolean not null, responses jsonb not null, results jsonb not null);
select app.personal_columns('lab_attempts');
create table public.xp_events (reason text not null, ref text not null, amount int not null check (amount > 0));
select app.personal_columns('xp_events'); create unique index on public.xp_events (user_id, reason, ref);
create table public.user_achievements (achievement_key text not null references public.achievements(key) on delete cascade);
select app.personal_columns('user_achievements'); create unique index on public.user_achievements (user_id, achievement_key);
create table public.study_sessions (studied_on date not null default current_date, minutes int not null check (minutes between 1 and 1440), topic text not null default '', planned boolean not null default false, notes text);
select app.personal_columns('study_sessions');
create table public.learning_goals (week_start date not null, title text not null check (length(title) between 1 and 200), target int not null default 1 check (target > 0), progress int not null default 0 check (progress >= 0));
select app.personal_columns('learning_goals');
create table public.certifications (name text not null check (length(name) between 1 and 200), provider text, status text not null default 'planned' check (status in ('planned','studying','booked','passed','expired')), target_on date, passed_on date, expires_on date, path_slug text references public.learning_paths(slug) on delete set null, notes text);
select app.personal_columns('certifications');
create table public.external_progress (platform text not null check (platform in ('tryhackme','hackthebox','other')), handle text, rank text, rooms_completed int not null default 0 check (rooms_completed >= 0), points int not null default 0 check (points >= 0), recorded_on date not null default current_date, notes text);
select app.personal_columns('external_progress');
create table public.lesson_notes (path_slug text not null, lesson_slug text not null, body text not null default '' check (length(body) <= 50000), foreign key (path_slug, lesson_slug) references public.lessons on delete cascade);
select app.personal_columns('lesson_notes'); create unique index on public.lesson_notes (user_id, path_slug, lesson_slug);
