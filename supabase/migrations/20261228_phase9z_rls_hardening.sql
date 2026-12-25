-- ACTIVE (Phase 8.2 / 9 hardening): repairs permissive Phase 3-7 RLS policies,
-- makes public.admin_users the one administrator source and adds a rate-limited
-- login-failure recorder for anonymous sign-in attempts.
-- Additive and safe to re-run: policies are dropped first, functions use
-- create or replace, and no existing table, row or column is removed.
-- Depends on: schema.sql, Phase 3-9 migrations (needs admin_users, deliveries,
-- stores, suki_*, review, promotion, order and security tables).
-- Run AFTER 20261228_phase9_security.sql.
--
-- Rollback: re-apply the original "create policy" statements from
-- 20261222_suki_rewards.sql .. 20261226_phase7_orders.sql for the policies
-- dropped below, then drop the two review/analytics guard functions and
-- public.comm_rpc_record_login_failure. Rollback re-opens the old permissive
-- policies, so only use it on an isolated test project.
-- NOTE: this file never touches production data. It changes policies, functions
-- and grants only. No row in any business table is updated or deleted.

/* ============================================================
   1) SINGLE ADMINISTRATOR SOURCE (public.admin_users)
   ------------------------------------------------------------
   public.is_admin() now reads public.admin_users. The two existing admin
   accounts are preserved. The table is not readable or writable by clients;
   callers only get a boolean from is_admin() / is_admin_email().
   ============================================================ */

do $$
begin
  if to_regclass('public.admin_users') is null then
    create table public.admin_users (email text primary key);
  end if;
end $$;

insert into public.admin_users (email)
values ('lemuelbenjamin.malate@gmail.com'), ('lemuebenjamin.malate@gmail.com')
on conflict (email) do nothing;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

revoke all on public.admin_users from public;
revoke all on public.admin_users from anon;
revoke all on public.admin_users from authenticated;
revoke all on public.admin_users from service_role;

/* ============================================================
   2) REMOVE ANONYMOUS WRITE ACCESS ON PHASE 3-9 TABLES
   ------------------------------------------------------------
   Phase 8/9 already rely on RLS, but anon must never hold INSERT/UPDATE/
   DELETE/TRUNCATE/REFERENCES/TRIGGER on these tables. Read access stays as
   the existing policies allow (for example public campaign and voucher reads).
   ============================================================ */

do $$
declare
  t text;
  tables text[] := array[
    'suki_campaigns', 'suki_accounts', 'suki_points_tx', 'suki_stamp_cards',
    'suki_stamp_tx', 'suki_vouchers', 'suki_voucher_claims', 'suki_redemptions', 'suki_audit',
    'product_reviews', 'seller_reviews', 'review_replies', 'review_reports',
    'customer_feedback', 'review_moderation_log',
    'promotions', 'promo_codes', 'coupon_redemptions', 'campaign_events',
    'analytics_events', 'business_alerts', 'report_records',
    'order_status_history', 'order_notes', 'order_issues', 'order_messages',
    'order_verifications', 'order_notifications',
    'conversations', 'messages', 'support_tickets', 'support_messages',
    'message_reports', 'communication_notifications', 'comm_audit_logs',
    'account_security', 'security_events', 'risk_events', 'security_reports',
    'security_audit_log', 'seller_trust', 'security_settings'
  ];
begin
  foreach t in array tables loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from anon', t);
    end if;
  end loop;
end $$;

/* ============================================================
   3) PHASE 3 — SUKI REWARDS POLICIES
   ------------------------------------------------------------
   Seller-owned loyalty writes stay with the store owner and admins.
   Customers may only claim and redeem their own rows.
   ============================================================ */

-- suki_accounts: owner or store owner or admin, both USING and WITH CHECK.
drop policy if exists "suki accounts write" on public.suki_accounts;
drop policy if exists "suki accounts insert" on public.suki_accounts;
drop policy if exists "suki accounts update" on public.suki_accounts;
create policy "suki accounts insert" on public.suki_accounts for insert with check (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or public.is_admin()
  or exists (select 1 from public.stores s where s.id = suki_accounts.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);
create policy "suki accounts update" on public.suki_accounts for update using (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or public.is_admin()
  or exists (select 1 from public.stores s where s.id = suki_accounts.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
) with check (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or public.is_admin()
  or exists (select 1 from public.stores s where s.id = suki_accounts.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

-- suki_points_tx: points may only be written by the store owner or an admin.
drop policy if exists "suki points tx insert" on public.suki_points_tx;
create policy "suki points tx insert" on public.suki_points_tx for insert with check (
  public.is_admin()
  or exists (select 1 from public.stores s where s.id = suki_points_tx.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

-- suki_stamp_cards: store owner or admin writes; customer may redeem own card.
drop policy if exists "suki stamp cards write" on public.suki_stamp_cards;
drop policy if exists "suki stamp cards insert" on public.suki_stamp_cards;
drop policy if exists "suki stamp cards update" on public.suki_stamp_cards;
drop policy if exists "suki stamp cards delete" on public.suki_stamp_cards;
create policy "suki stamp cards insert" on public.suki_stamp_cards for insert with check (
  public.is_admin()
  or exists (select 1 from public.stores s where s.id = suki_stamp_cards.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);
create policy "suki stamp cards update" on public.suki_stamp_cards for update using (
  public.is_admin()
  or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (select 1 from public.stores s where s.id = suki_stamp_cards.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
) with check (
  public.is_admin()
  or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (select 1 from public.stores s where s.id = suki_stamp_cards.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);
create policy "suki stamp cards delete" on public.suki_stamp_cards for delete using (
  public.is_admin()
  or exists (select 1 from public.stores s where s.id = suki_stamp_cards.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

-- suki_stamp_tx: read and insert only through the card's store owner/customer/admin.
drop policy if exists "suki stamp tx insert" on public.suki_stamp_tx;
drop policy if exists "suki stamp tx read" on public.suki_stamp_tx;
create policy "suki stamp tx insert" on public.suki_stamp_tx for insert with check (
  public.is_admin()
  or exists (
    select 1 from public.suki_stamp_cards c
    join public.stores s on s.id = c.store_id
    where c.id = suki_stamp_tx.card_id
      and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
);
create policy "suki stamp tx read" on public.suki_stamp_tx for select using (
  public.is_admin()
  or exists (
    select 1 from public.suki_stamp_cards c
    join public.stores s on s.id = c.store_id
    where c.id = suki_stamp_tx.card_id
      and (
        lower(c.customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        or lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
  )
);

-- suki_voucher_claims: only the customer claims for themselves; owner/admin manage.
drop policy if exists "suki voucher claims write" on public.suki_voucher_claims;
drop policy if exists "suki voucher claims insert" on public.suki_voucher_claims;
drop policy if exists "suki voucher claims update" on public.suki_voucher_claims;
drop policy if exists "suki voucher claims delete" on public.suki_voucher_claims;
create policy "suki voucher claims insert" on public.suki_voucher_claims for insert with check (
  public.is_admin()
  or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (
    select 1 from public.suki_vouchers v
    join public.stores s on s.id = v.store_id
    where v.id = suki_voucher_claims.voucher_id
      and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
);
create policy "suki voucher claims update" on public.suki_voucher_claims for update using (
  public.is_admin()
  or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (
    select 1 from public.suki_vouchers v
    join public.stores s on s.id = v.store_id
    where v.id = suki_voucher_claims.voucher_id
      and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
) with check (
  public.is_admin()
  or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (
    select 1 from public.suki_vouchers v
    join public.stores s on s.id = v.store_id
    where v.id = suki_voucher_claims.voucher_id
      and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
);
create policy "suki voucher claims delete" on public.suki_voucher_claims for delete using (
  public.is_admin()
  or exists (
    select 1 from public.suki_vouchers v
    join public.stores s on s.id = v.store_id
    where v.id = suki_voucher_claims.voucher_id
      and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
);

-- suki_redemptions: customer records own redemption; owner/admin may record too.
drop policy if exists "suki redemptions insert" on public.suki_redemptions;
create policy "suki redemptions insert" on public.suki_redemptions for insert with check (
  public.is_admin()
  or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (select 1 from public.stores s where s.id = suki_redemptions.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

-- suki_audit: the actor email must be the signed-in user; admins may record any.
drop policy if exists "suki audit insert" on public.suki_audit;
create policy "suki audit insert" on public.suki_audit for insert with check (
  public.is_admin()
  or lower(actor_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

/* ============================================================
   4) PHASE 4 — REVIEWS POLICIES AND GUARDS
   ------------------------------------------------------------
   Owners can edit their own review but cannot change status,
   verified_purchase, order_id or identity fields. A BEFORE trigger recomputes
   verified_purchase from delivered orders, so a client cannot forge it.
   ============================================================ */

drop policy if exists "product reviews update" on public.product_reviews;
create policy "product reviews update" on public.product_reviews for update using (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
) with check (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);

drop policy if exists "seller reviews update" on public.seller_reviews;
create policy "seller reviews update" on public.seller_reviews for update using (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
) with check (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);

drop policy if exists "review reports insert" on public.review_reports;
create policy "review reports insert" on public.review_reports for insert with check (
  lower(reporter_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);

create or replace function public.phase4_guard_product_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_verified boolean;
begin
  if public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.customer_email := lower(btrim(coalesce(new.customer_email, '')));
    select exists (
      select 1 from public.deliveries d
      where lower(coalesce(d.buyer_email, '')) = new.customer_email
        and d.store_id = new.store_id
        and d.status = 'delivered'
    ) into v_verified;
    new.verified_purchase := coalesce(v_verified, false);
    if not new.verified_purchase then
      new.order_id := null;
    end if;
    -- Match the table CHECK constraint: a non-admin insert is always published.
    -- A client cannot self-hide, self-remove or forge another status.
    if new.status is null or new.status <> 'published' then
      new.status := 'published';
    end if;
    return new;
  end if;
  new.id := old.id;
  new.product_id := old.product_id;
  new.store_id := old.store_id;
  new.customer_email := old.customer_email;
  new.verified_purchase := old.verified_purchase;
  new.order_id := old.order_id;
  new.status := old.status;
  new.created_at := old.created_at;
  return new;
end;
$$;

create or replace function public.phase4_guard_seller_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_verified boolean;
begin
  if public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.customer_email := lower(btrim(coalesce(new.customer_email, '')));
    select exists (
      select 1 from public.deliveries d
      where lower(coalesce(d.buyer_email, '')) = new.customer_email
        and d.store_id = new.store_id
        and d.status = 'delivered'
    ) into v_verified;
    new.verified_purchase := coalesce(v_verified, false);
    if not new.verified_purchase then
      new.order_id := null;
    end if;
    -- Match the table CHECK constraint: a non-admin insert is always published.
    -- A client cannot self-hide, self-remove or forge another status.
    if new.status is null or new.status <> 'published' then
      new.status := 'published';
    end if;
    return new;
  end if;
  new.id := old.id;
  new.store_id := old.store_id;
  new.customer_email := old.customer_email;
  new.verified_purchase := old.verified_purchase;
  new.order_id := old.order_id;
  new.status := old.status;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists product_reviews_guard_trg on public.product_reviews;
create trigger product_reviews_guard_trg before insert or update on public.product_reviews
  for each row execute function public.phase4_guard_product_review();

drop trigger if exists seller_reviews_guard_trg on public.seller_reviews;
create trigger seller_reviews_guard_trg before insert or update on public.seller_reviews
  for each row execute function public.phase4_guard_seller_review();

/* ============================================================
   5) PHASE 5 — PROMOTION EVENT INSERT
   ============================================================ */

drop policy if exists "campaign events insert" on public.campaign_events;
create policy "campaign events insert" on public.campaign_events for insert with check (
  public.is_admin()
  or lower(coalesce(customer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or exists (
    select 1 from public.promotions p
    where p.id = campaign_events.promotion_id
      and lower(p.seller_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
);

/* ============================================================
   6) PHASE 6 — ANALYTICS EVENT INSERT
   ------------------------------------------------------------
   Signed-in users only, for an existing store, with a small validated payload.
   Anonymous visits are not written to analytics_events.
   ============================================================ */

drop policy if exists "analytics events insert" on public.analytics_events;
create policy "analytics events insert" on public.analytics_events for insert with check (
  lower(coalesce(auth.jwt() ->> 'email', '')) <> ''
  and exists (select 1 from public.stores s where s.id = analytics_events.store_id)
  and (coalesce(customer_email, '') = '' or lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
);

create or replace function public.phase6_guard_analytics_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.event_type is null or new.event_type !~ '^[a-z0-9_]{1,40}$' then
    raise exception 'invalid analytics event type';
  end if;
  if length(coalesce(new.source, '')) > 80 or length(coalesce(new.product_id, '')) > 120 then
    raise exception 'analytics field too long';
  end if;
  if pg_column_size(coalesce(new.metadata, '{}'::jsonb)) > 4096 then
    raise exception 'analytics metadata too large';
  end if;
  new.customer_email := lower(coalesce(new.customer_email, ''));
  return new;
end;
$$;

drop trigger if exists analytics_events_guard_trg on public.analytics_events;
create trigger analytics_events_guard_trg before insert on public.analytics_events
  for each row execute function public.phase6_guard_analytics_event();

revoke all on function public.phase4_guard_product_review() from public, anon, authenticated;
revoke all on function public.phase4_guard_seller_review() from public, anon, authenticated;
revoke all on function public.phase6_guard_analytics_event() from public, anon, authenticated;

/* ============================================================
   7) LOGIN FAILURE RECORDER (anonymous-safe, rate limited)
   ------------------------------------------------------------
   Sign-in happens before a session exists, so anonymous callers must be able
   to record a failed attempt. The function only writes security_events rows,
   is rate limited per email, and raises one suspicious_login + risk_events row
   after repeated failures. It cannot read or change any other table.
   ============================================================ */

create or replace function public.comm_rpc_record_login_failure(
  p_email text,
  p_reason text default ''
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_reputed int;
  v_recent int;
  v_id uuid;
begin
  if v_email = '' or length(v_email) > 254
     or v_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then
    raise exception 'invalid email';
  end if;
  select count(*) into v_recent
    from public.security_events
   where email = v_email and event_type = 'login_failure'
     and created_at > now() - interval '15 minutes';
  if v_recent >= 20 then
    return null;
  end if;
  insert into public.security_events (email, event_type, risk_score, risk_level, reason, metadata)
  values (v_email, 'login_failure', 10, 'low', left(coalesce(p_reason, ''), 200), jsonb_build_object('source', 'auth'))
  returning id into v_id;
  select count(*) into v_reputed
    from public.security_events
   where email = v_email and event_type = 'login_failure'
     and created_at > now() - interval '15 minutes';
  if v_reputed >= 5 and not exists (
    select 1 from public.security_events
    where email = v_email and event_type = 'suspicious_login'
      and created_at > now() - interval '15 minutes'
  ) then
    insert into public.security_events (email, event_type, risk_score, risk_level, reason, metadata)
    values (v_email, 'suspicious_login', 60, 'medium', 'Repeated failed sign-in attempts',
            jsonb_build_object('failed_15m', v_reputed));
    insert into public.risk_events (category, risk_score, risk_level, detection_reason, related_account, recommended_action, metadata)
    values ('account', 60, 'medium', 'Repeated failed sign-in attempts', v_email, 'review',
            jsonb_build_object('failed_15m', v_reputed));
  end if;
  return v_id;
end;
$$;

revoke all on function public.comm_rpc_record_login_failure(text, text) from public;
grant execute on function public.comm_rpc_record_login_failure(text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
