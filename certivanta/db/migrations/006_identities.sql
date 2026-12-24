-- External sign-in is keyed on the provider's permanent subject, never on an email address, which some providers let anyone set.
create table user_identities (provider text not null check (provider in ('microsoft','google')), subject text not null, user_id uuid not null references users on delete cascade, created_at timestamptz not null default now(), primary key (provider, subject));
alter table user_identities enable row level security;
revoke all on user_identities from public;
-- Which published version of the AI answer produced a proposal a person can approve.
alter table ai_messages add column proposal text;
alter table outbox add column attempts int not null default 0;
