-- A note that is created or renamed now picks up links already written to its title, and drops links to its old one.
create function app.kb_relink_inbound() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.kb_links where to_id = new.id;
  insert into public.kb_links (org_id, from_id, to_id)
  select a.org_id, a.id, new.id from public.kb_articles a
  where a.org_id = new.org_id and a.id <> new.id and strpos(lower(a.body), lower(new.title)) > 0
    and exists (select 1 from regexp_matches(a.body, '\[\[([^\]\n]{1,255})\]\]', 'g') m where lower(trim(m[1])) = lower(new.title))
  on conflict do nothing;
  return null;
end $$;
revoke all on function app.kb_relink_inbound() from public;
create trigger kb_relink_inbound_new after insert on public.kb_articles for each row execute function app.kb_relink_inbound();
create trigger kb_relink_inbound_renamed after update of title on public.kb_articles for each row when (new.title is distinct from old.title) execute function app.kb_relink_inbound();
