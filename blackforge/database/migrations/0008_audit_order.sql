-- The identity value used to be taken before the per-organisation lock, so two events written at once could be
-- stored out of chain order, and an untouched log then failed verification. Taking the id under the lock keeps
-- id order and chain order the same.
create or replace function app.audit_chain() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.org_id::text, 7));
  new.id := nextval('public.audit_events_id_seq');
  new.created_at := clock_timestamp();
  new.prev_hash := (select e.hash from public.audit_events e where e.org_id = new.org_id order by e.id desc limit 1);
  new.hash := app.audit_hash(new);
  return new;
end $$;
