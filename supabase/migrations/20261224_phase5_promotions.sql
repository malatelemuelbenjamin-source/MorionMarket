-- Phase 5: Smart Promotions, Marketing Campaigns & Customer Engagement.
-- Additive only. Reuses existing stores/products/orders infrastructure.

-- marketing campaigns (promotions)
create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  seller_email text not null,
  name text not null,
  description text,
  type text not null default 'percentage',
  status text not null default 'draft',
  discount_type text not null default 'percentage',
  discount_value numeric not null default 0,
  min_purchase numeric not null default 0,
  max_discount numeric,
  usage_limit integer,
  per_customer_limit integer not null default 1,
  quantity_limit integer,
  start_at timestamptz,
  end_at timestamptz,
  banner_url text,
  eligible_products jsonb not null default '[]'::jsonb,
  eligible_categories jsonb not null default '[]'::jsonb,
  target_segments jsonb not null default '[]'::jsonb,
  stackable boolean not null default false,
  loyalty_only boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists promotions_store_idx on public.promotions(store_id);
create index if not exists promotions_status_idx on public.promotions(status);
create index if not exists promotions_dates_idx on public.promotions(start_at, end_at);

-- promo codes
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid references public.promotions(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  code text not null,
  discount_type text not null default 'percentage',
  discount_value numeric not null default 0,
  min_purchase numeric not null default 0,
  max_discount numeric,
  usage_limit integer,
  per_customer_limit integer not null default 1,
  start_at timestamptz,
  end_at timestamptz,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, code)
);
create index if not exists promo_codes_store_idx on public.promo_codes(store_id);
create index if not exists promo_codes_code_idx on public.promo_codes(code);

-- coupon redemptions
create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid references public.promo_codes(id) on delete cascade,
  promotion_id uuid references public.promotions(id) on delete cascade,
  store_id text not null,
  customer_email text not null,
  order_reference text,
  discount_applied numeric not null default 0,
  redeemed_at timestamptz not null default now()
);
create index if not exists coupon_redemptions_code_idx on public.coupon_redemptions(promo_code_id);
create index if not exists coupon_redemptions_customer_idx on public.coupon_redemptions(customer_email);

-- campaign events (analytics)
create table if not exists public.campaign_events (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid references public.promotions(id) on delete cascade,
  store_id text not null,
  event_type text not null,
  customer_email text,
  product_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists campaign_events_promo_idx on public.campaign_events(promotion_id);
create index if not exists campaign_events_type_idx on public.campaign_events(event_type);

-- RLS
alter table public.promotions enable row level security;
drop policy if exists "promotions read" on public.promotions;
create policy "promotions read" on public.promotions for select using (status = 'active' or status = 'scheduled' or public.is_admin() or lower(seller_email) = lower(coalesce(auth.jwt()->>'email','')));
drop policy if exists "promotions insert" on public.promotions;
create policy "promotions insert" on public.promotions for insert with check (lower(seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin());
drop policy if exists "promotions update" on public.promotions;
create policy "promotions update" on public.promotions for update using (lower(seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()) with check (lower(seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin());
drop policy if exists "promotions delete" on public.promotions;
create policy "promotions delete" on public.promotions for delete using (lower(seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin());

alter table public.promo_codes enable row level security;
drop policy if exists "promo codes read" on public.promo_codes;
create policy "promo codes read" on public.promo_codes for select using (status = 'active' or public.is_admin() or exists (select 1 from public.promotions p where p.id = promo_codes.promotion_id and lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists "promo codes insert" on public.promo_codes;
create policy "promo codes insert" on public.promo_codes for insert with check (exists (select 1 from public.promotions p where p.id = promo_codes.promotion_id and (lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin())));
drop policy if exists "promo codes update" on public.promo_codes;
create policy "promo codes update" on public.promo_codes for update using (exists (select 1 from public.promotions p where p.id = promo_codes.promotion_id and (lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()))) with check (exists (select 1 from public.promotions p where p.id = promo_codes.promotion_id and (lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin())));
drop policy if exists "promo codes delete" on public.promo_codes;
create policy "promo codes delete" on public.promo_codes for delete using (exists (select 1 from public.promotions p where p.id = promo_codes.promotion_id and (lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin())));

alter table public.coupon_redemptions enable row level security;
drop policy if exists "coupon redemptions read" on public.coupon_redemptions;
create policy "coupon redemptions read" on public.coupon_redemptions for select using (lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin() or exists (select 1 from public.promotions p where p.id = coupon_redemptions.promotion_id and lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists "coupon redemptions insert" on public.coupon_redemptions;
create policy "coupon redemptions insert" on public.coupon_redemptions for insert with check (lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin());

alter table public.campaign_events enable row level security;
drop policy if exists "campaign events read" on public.campaign_events;
create policy "campaign events read" on public.campaign_events for select using (public.is_admin() or exists (select 1 from public.promotions p where p.id = campaign_events.promotion_id and lower(p.seller_email) = lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists "campaign events insert" on public.campaign_events;
create policy "campaign events insert" on public.campaign_events for insert with check (true);

notify pgrst, 'reload schema';
