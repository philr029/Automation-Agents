-- Notes point at any record type, so a foreign key cannot remove them. This does, including when a parent cascades.
create function app.delete_notes() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notes where entity_type = tg_argv[0] and entity_id = old.id and org_id = old.org_id;
  return old;
end $$;
revoke all on function app.delete_notes() from public;

create trigger delete_notes after delete on public.engagements for each row execute function app.delete_notes('engagement');
create trigger delete_notes after delete on public.incidents for each row execute function app.delete_notes('incident');
create trigger delete_notes after delete on public.cases for each row execute function app.delete_notes('case');
create trigger delete_notes after delete on public.captures for each row execute function app.delete_notes('capture');
create trigger delete_notes after delete on public.findings for each row execute function app.delete_notes('finding');
create trigger delete_notes after delete on public.alerts for each row execute function app.delete_notes('alert');
create trigger delete_notes after delete on public.log_imports for each row execute function app.delete_notes('log_import');
