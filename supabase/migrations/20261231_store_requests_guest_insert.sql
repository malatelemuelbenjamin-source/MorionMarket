-- Fix: allow guests (anon) to submit store requests.
-- The live policy rejected anonymous inserts, which broke the documented guest
-- flow ("A guest can send a store request without an account"). Reset the
-- INSERT policy to permissive and rely on the guard trigger to force
-- status = 'pending' for non-admins and validate field lengths.
-- Safe to re-run: objects are dropped first. No table, column or row is changed.

create or replace function public.phase_base_guard_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
  end if;
  if length(coalesce(new.store, '')) < 1 or length(coalesce(new.store, '')) > 120 then
    raise exception 'invalid request store';
  end if;
  if length(coalesce(new.owner, '')) < 1 or length(coalesce(new.owner, '')) > 120 then
    raise exception 'invalid request owner';
  end if;
  if length(coalesce(new.email, '')) > 254 then
    raise exception 'invalid request email';
  end if;
  if length(coalesce(new.phone, '')) > 40 then
    raise exception 'invalid request phone';
  end if;
  if length(coalesce(new.cat, '')) > 60 or length(coalesce(new.town, '')) > 80 then
    raise exception 'request field too long';
  end if;
  return new;
end;
$$;

drop trigger if exists store_requests_base_guard_trg on public.store_requests;
create trigger store_requests_base_guard_trg
  before insert or update on public.store_requests
  for each row execute function public.phase_base_guard_request();

drop policy if exists "requests insert" on public.store_requests;
create policy "requests insert" on public.store_requests for insert to anon, authenticated with check (true);

notify pgrst, 'reload schema';
