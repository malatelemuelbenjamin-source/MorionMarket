-- ACTIVE (Phase 10/11 base-table hardening): removes the six Phase 1-2 permissive
-- INSERT policies (deliveries, rides, reviews, store_questions, store_requests,
-- storefront_qr_scans) and replaces them with authenticated, bound and validated
-- versions. Prioritizes deliveries and rides, including their read and update
-- exposure. Additive and safe to re-run: policies are dropped first, functions
-- use create or replace, triggers are dropped first, and new columns use
-- add column if not exists. No existing row is updated or deleted.
-- Depends on: schema.sql, Phase 3-9 migrations (needs stores, admin_users,
-- is_admin()).
-- Run AFTER 20261228_phase9z_rls_hardening.sql.
--
-- Rollback: re-apply the original "create policy" statements from schema.sql
-- (deliveries/rides/reviews/store_questions/store_requests) and
-- supabase/migrations/20261221_smart_qr_nfc.sql (qr scans), drop the guard
-- triggers and functions added below, and drop the reviews.author_email column
-- only if it is no longer needed. Rollback re-opens the old permissive
-- policies, so only use it on an isolated test project.
-- NOTE: this file never touches production data. It changes policies, functions,
-- triggers, grants and one additive column only. No row in any business table
-- is updated or deleted.

/* ============================================================
   0) ADDITIVE COLUMN: reviews.author_email (traceability / binding)
   ------------------------------------------------------------ */
alter table public.reviews add column if not exists author_email text not null default '';

/* ============================================================
   1) DELIVERIES (High risk) — insert, read and update
   ============================================================ */

create or replace function public.phase_base_guard_delivery()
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
    -- Bind the buyer to the signed-in JWT email when it is present.
    new.buyer_email := lower(btrim(coalesce(auth.jwt() ->> 'email', new.buyer_email, '')));
    if new.buyer_email = '' then
      new.buyer_email := lower(btrim(coalesce(new.buyer_email, '')));
    end if;
    -- Force a new delivery request into its initial, unassigned state.
    new.status := 'requested';
    new.rider_email := '';
    -- Basic field validation.
    if length(coalesce(new.buyer_name, '')) < 1 or length(coalesce(new.buyer_name, '')) > 120 then
      raise exception 'invalid delivery buyer name';
    end if;
    if length(coalesce(new.phone, '')) > 40 then
      raise exception 'invalid delivery phone';
    end if;
    if length(coalesce(new.town, '')) > 80 or length(coalesce(new.address, '')) > 240 then
      raise exception 'delivery field too long';
    end if;
    if coalesce(new.fee, 0) < 0 or coalesce(new.total, 0) < 0 then
      raise exception 'invalid delivery amount';
    end if;
    return new;
  end if;

  -- UPDATE: freeze identity and money fields for non-admin, non-owner callers.
  if not exists (
    select 1 from public.stores s
    where s.id = new.store_id
      and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    new.buyer_email := old.buyer_email;
    new.store_id := old.store_id;
    new.store_name := old.store_name;
    new.fee := old.fee;
    new.total := old.total;
    new.created_at := old.created_at;
  end if;
  -- A buyer may not assign rider identity or change delivery status.
  if lower(coalesce(old.buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
     and not public.is_admin()
     and not exists (
       select 1 from public.stores s
       where s.id = new.store_id
         and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
     ) then
    new.rider_email := old.rider_email;
    new.status := old.status;
  end if;
  return new;
end;
$$;

drop trigger if exists deliveries_base_guard_trg on public.deliveries;
create trigger deliveries_base_guard_trg
  before insert or update on public.deliveries
  for each row execute function public.phase_base_guard_delivery();

-- Hardened insert: authenticated buyer bound to the JWT email.
drop policy if exists "deliveries insert" on public.deliveries;
create policy "deliveries insert" on public.deliveries for insert with check (
  (public.is_admin()
   or (auth.role() = 'authenticated'
       and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  and lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
  and coalesce(status, 'requested') = 'requested'
  and coalesce(rider_email, '') = ''
);

-- Read: no anonymous exposure of requested rows.
drop policy if exists "deliveries read" on public.deliveries;
create policy "deliveries read" on public.deliveries for select using (
  public.is_admin()
  or (auth.role() = 'authenticated' and status = 'requested')
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(rider_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and exists (
        select 1 from public.stores s
        where s.id = deliveries.store_id
          and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
      ))
);

-- Update: no anonymous or arbitrary requested-row updates.
drop policy if exists "deliveries update" on public.deliveries;
create policy "deliveries update" on public.deliveries for update using (
  public.is_admin()
  or (auth.role() = 'authenticated' and status = 'requested')
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(rider_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and exists (
        select 1 from public.stores s
        where s.id = deliveries.store_id
          and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
      ))
) with check (
  public.is_admin()
  or (auth.role() = 'authenticated' and status in ('requested', 'accepted'))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(rider_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and exists (
        select 1 from public.stores s
        where s.id = deliveries.store_id
          and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
      ))
);

/* ============================================================
   2) RIDES (High risk) — insert, read and update
   ============================================================ */

create or replace function public.phase_base_guard_ride()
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
    new.buyer_email := lower(btrim(coalesce(auth.jwt() ->> 'email', new.buyer_email, '')));
    if new.buyer_email = '' then
      new.buyer_email := lower(btrim(coalesce(new.buyer_email, '')));
    end if;
    new.status := 'requested';
    new.driver_email := '';
    if length(coalesce(new.buyer_name, '')) < 1 or length(coalesce(new.buyer_name, '')) > 120 then
      raise exception 'invalid ride buyer name';
    end if;
    if length(coalesce(new.phone, '')) > 40 then
      raise exception 'invalid ride phone';
    end if;
    if length(coalesce(new.from_town, '')) > 80 or length(coalesce(new.to_town, '')) > 80 then
      raise exception 'ride town field too long';
    end if;
    if coalesce(new.fare, 0) < 0 then
      raise exception 'invalid ride fare';
    end if;
    return new;
  end if;

  -- Freeze identity and money fields for non-admin callers.
  new.buyer_email := old.buyer_email;
  new.from_town := old.from_town;
  new.to_town := old.to_town;
  new.vehicle := old.vehicle;
  new.fare := old.fare;
  new.created_at := old.created_at;
  -- A buyer may not assign driver identity or change ride status.
  if lower(coalesce(old.buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
     and not public.is_admin() then
    new.driver_email := old.driver_email;
    new.status := old.status;
  end if;
  return new;
end;
$$;

drop trigger if exists rides_base_guard_trg on public.rides;
create trigger rides_base_guard_trg
  before insert or update on public.rides
  for each row execute function public.phase_base_guard_ride();

drop policy if exists "rides insert" on public.rides;
create policy "rides insert" on public.rides for insert with check (
  (public.is_admin()
   or (auth.role() = 'authenticated'
       and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  and lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
  and coalesce(status, 'requested') = 'requested'
  and coalesce(driver_email, '') = ''
);

drop policy if exists "rides read" on public.rides;
create policy "rides read" on public.rides for select using (
  public.is_admin()
  or (auth.role() = 'authenticated' and status = 'requested')
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(driver_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

drop policy if exists "rides update" on public.rides;
create policy "rides update" on public.rides for update using (
  public.is_admin()
  or (auth.role() = 'authenticated' and status = 'requested')
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(driver_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
) with check (
  public.is_admin()
  or (auth.role() = 'authenticated' and status in ('requested', 'accepted'))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(driver_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  or (lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

/* ============================================================
   3) REVIEWS (base store reviews) — require authentication
   ============================================================ */

create or replace function public.phase_base_guard_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if coalesce(auth.jwt() ->> 'email', '') <> '' then
    new.author_email := lower(btrim(auth.jwt() ->> 'email'));
  else
    new.author_email := lower(btrim(coalesce(new.author_email, '')));
  end if;
  if tg_op = 'UPDATE' then
    new.author_email := old.author_email;
  end if;
  if length(coalesce(new.by_name, '')) < 1 or length(coalesce(new.by_name, '')) > 120 then
    raise exception 'invalid review author name';
  end if;
  if length(coalesce(new.text, '')) > 2000 then
    raise exception 'review text too long';
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_base_guard_trg on public.reviews;
create trigger reviews_base_guard_trg
  before insert or update on public.reviews
  for each row execute function public.phase_base_guard_review();

drop policy if exists "reviews insert" on public.reviews;
create policy "reviews insert" on public.reviews for insert with check (
  public.is_admin()
  or (auth.role() = 'authenticated'
      and lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
      and lower(coalesce(author_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

/* ============================================================
   4) STORE_QUESTIONS — bind asker, force reply fields empty
   ============================================================ */

create or replace function public.phase_base_guard_question()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if coalesce(auth.jwt() ->> 'email', '') <> '' then
    new.asker_email := lower(btrim(auth.jwt() ->> 'email'));
  else
    new.asker_email := lower(btrim(coalesce(new.asker_email, '')));
  end if;
  -- Force reply fields empty on insert; only the store owner may reply via update.
  if tg_op = 'INSERT' then
    new.reply := '';
    new.replied_by := '';
    new.replied_at := '';
  end if;
  if length(coalesce(new.question, '')) < 1 or length(coalesce(new.question, '')) > 1000 then
    raise exception 'invalid question text';
  end if;
  if length(coalesce(new.asked_by, '')) < 1 or length(coalesce(new.asked_by, '')) > 120 then
    raise exception 'invalid question author';
  end if;
  return new;
end;
$$;

drop trigger if exists store_questions_base_guard_trg on public.store_questions;
create trigger store_questions_base_guard_trg
  before insert or update on public.store_questions
  for each row execute function public.phase_base_guard_question();

drop policy if exists "questions insert" on public.store_questions;
create policy "questions insert" on public.store_questions for insert with check (
  (public.is_admin()
   or (auth.role() = 'authenticated'
       and lower(coalesce(asker_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  and lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
);

/* ============================================================
   5) STORE_REQUESTS — force status = pending (guest form kept)
   ============================================================ */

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
create policy "requests insert" on public.store_requests for insert with check (
  coalesce(status, 'pending') = 'pending' or public.is_admin()
);

/* ============================================================
   6) STOREFRONT_QR_SCANS — keep anonymous, validate and force scanned_at
   ============================================================ */

create or replace function public.phase_base_guard_qr_scan()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Force server-side scan time; ignore client-supplied value.
  new.scanned_at := now();
  if length(coalesce(new.visitor_hash, '')) > 128 then
    raise exception 'qr scan visitor hash too long';
  end if;
  if length(coalesce(new.device, '')) > 80 then
    raise exception 'qr scan device too long';
  end if;
  if length(coalesce(new.source, '')) > 40 then
    raise exception 'qr scan source too long';
  end if;
  if length(coalesce(new.slug, '')) > 120 then
    raise exception 'qr scan slug too long';
  end if;
  return new;
end;
$$;

drop trigger if exists storefront_qr_scans_base_guard_trg on public.storefront_qr_scans;
create trigger storefront_qr_scans_base_guard_trg
  before insert on public.storefront_qr_scans
  for each row execute function public.phase_base_guard_qr_scan();

drop policy if exists "qr scans insert" on public.storefront_qr_scans;
create policy "qr scans insert" on public.storefront_qr_scans for insert with check (
  length(coalesce(visitor_hash, '')) <= 128
  and length(coalesce(device, '')) <= 80
  and length(coalesce(source, '')) <= 40
  and length(coalesce(slug, '')) <= 120
);

/* ============================================================
   7) REVOKE ANONYMOUS WRITE ACCESS where no anon workflow exists
   ============================================================ */
revoke insert, update, delete, truncate, references, trigger on public.deliveries from anon;
revoke insert, update, delete, truncate, references, trigger on public.rides from anon;
revoke insert, update, delete, truncate, references, trigger on public.reviews from anon;
revoke insert, update, delete, truncate, references, trigger on public.store_questions from anon;

/* ============================================================
   8) TRIGGER FUNCTION PRIVILEGES
   ============================================================ */
revoke all on function public.phase_base_guard_delivery() from public, anon, authenticated;
revoke all on function public.phase_base_guard_ride() from public, anon, authenticated;
revoke all on function public.phase_base_guard_review() from public, anon, authenticated;
revoke all on function public.phase_base_guard_question() from public, anon, authenticated;
revoke all on function public.phase_base_guard_request() from public, anon, authenticated;
revoke all on function public.phase_base_guard_qr_scan() from public, anon, authenticated;

notify pgrst, 'reload schema';
