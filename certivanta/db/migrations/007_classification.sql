-- How carefully each piece of evidence and each asset must be handled.
alter table evidence add column classification text not null default 'internal' check (classification in ('public','internal','confidential','restricted'));
alter table assets add column classification text not null default 'internal' check (classification in ('public','internal','confidential','restricted'));
