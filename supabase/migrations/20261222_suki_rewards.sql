-- MorionMarket — Phase 3 Suki Rewards & Smart Loyalty migration.
-- Additive, backward compatible, safe to run more than once.

create table if not exists public.suki_campaigns (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  name text not null,
  description text not null default '',
  type text not null default 'points' check (type in ('points','stamp','voucher')),
  status text not null default 'active' check (status in ('active','paused','ended')),
  start_date date,
  end_date date,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists suki_campaigns_store_idx on public.suki_campaigns (store_id);
create index if not exists suki_campaigns_status_idx on public.suki_campaigns (status);

create table if not exists public.suki_accounts (
  id text primary key,
  customer_email text not null,
  store_id text not null references public.stores (id) on delete cascade,
  points int not null default 0,
  pending_points int not null default 0,
  redeemed_points int not null default 0,
  updated_at timestamptz not null default now(),
  unique (customer_email, store_id)
);

create index if not exists suki_accounts_customer_idx on public.suki_accounts (customer_email);
create index if not exists suki_accounts_store_idx on public.suki_accounts (store_id);

create table if not exists public.suki_points_tx (
  id text primary key,
  account_id text not null references public.suki_accounts (id) on delete cascade,
  store_id text not null references public.stores (id) on delete cascade,
  customer_email text not null,
  amount int not null,
  type text not null,
  reference text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists suki_points_tx_account_idx on public.suki_points_tx (account_id);
create index if not exists suki_points_tx_ref_idx on public.suki_points_tx (reference);

create table if not exists public.suki_stamp_cards (
  id text primary key,
  campaign_id text not null references public.suki_campaigns (id) on delete cascade,
  customer_email text not null,
  store_id text not null references public.stores (id) on delete cascade,
  stamps int not null default 0,
  target int not null default 10,
  status text not null default 'active' check (status in ('active','completed','redeemed','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists suki_stamp_cards_customer_idx on public.suki_stamp_cards (customer_email);
create index if not exists suki_stamp_cards_campaign_idx on public.suki_stamp_cards (campaign_id);

create table if not exists public.suki_stamp_tx (
  id text primary key,
  card_id text not null references public.suki_stamp_cards (id) on delete cascade,
  amount int not null default 1,
  reference text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists suki_stamp_tx_card_idx on public.suki_stamp_tx (card_id);

create table if not exists public.suki_vouchers (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  title text not null,
  description text not null default '',
  type text not null default 'percent' check (type in ('percent','fixed','free_product','free_addon','bogo','reward')),
  value numeric not null default 0,
  min_purchase int not null default 0,
  max_discount int not null default 0,
  usage_limit int not null default 0,
  per_customer_limit int not null default 1,
  valid_from timestamptz,
  valid_to timestamptz,
  status text not null default 'active' check (status in ('active','paused','ended')),
  created_at timestamptz not null default now()
);

create index if not exists suki_vouchers_store_idx on public.suki_vouchers (store_id);

create table if not exists public.suki_voucher_claims (
  id text primary key,
  voucher_id text not null references public.suki_vouchers (id) on delete cascade,
  customer_email text not null,
  status text not null default 'claimed' check (status in ('claimed','used','expired')),
  claimed_at timestamptz not null default now(),
  used_at timestamptz
  -- Note: no unique constraint on (voucher_id, customer_email) because
  -- per_customer_limit may be greater than 1. The app enforces the limit.
);

create index if not exists suki_voucher_claims_voucher_idx on public.suki_voucher_claims (voucher_id);
create index if not exists suki_voucher_claims_customer_idx on public.suki_voucher_claims (customer_email);

create table if not exists public.suki_redemptions (
  id text primary key,
  customer_email text not null,
  store_id text not null references public.stores (id) on delete cascade,
  kind text not null,
  reference text not null default '',
  value int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.suki_audit (
  id text primary key,
  actor_email text not null default '',
  action text not null,
  target text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- RLS
alter table public.suki_campaigns enable row level security;
alter table public.suki_accounts enable row level security;
alter table public.suki_points_tx enable row level security;
alter table public.suki_stamp_cards enable row level security;
alter table public.suki_stamp_tx enable row level security;
alter table public.suki_vouchers enable row level security;
alter table public.suki_voucher_claims enable row level security;
alter table public.suki_redemptions enable row level security;
alter table public.suki_audit enable row level security;

-- campaigns: anyone can read active; seller owns store; admin all
drop policy if exists "suki campaigns read" on public.suki_campaigns;
create policy "suki campaigns read" on public.suki_campaigns for select using (true);
drop policy if exists "suki campaigns write" on public.suki_campaigns;
create policy "suki campaigns write" on public.suki_campaigns for all using (
  public.is_admin() or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
) with check (
  public.is_admin() or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
);

-- accounts: customer owns, seller of store, admin
drop policy if exists "suki accounts read" on public.suki_accounts;
create policy "suki accounts read" on public.suki_accounts for select using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
);
drop policy if exists "suki accounts write" on public.suki_accounts;
create policy "suki accounts write" on public.suki_accounts for all using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
) with check (true);

-- points tx read
drop policy if exists "suki points tx read" on public.suki_points_tx;
create policy "suki points tx read" on public.suki_points_tx for select using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
);
drop policy if exists "suki points tx insert" on public.suki_points_tx;
create policy "suki points tx insert" on public.suki_points_tx for insert with check (true);

-- stamp cards
drop policy if exists "suki stamp cards read" on public.suki_stamp_cards;
create policy "suki stamp cards read" on public.suki_stamp_cards for select using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
);
drop policy if exists "suki stamp cards write" on public.suki_stamp_cards;
create policy "suki stamp cards write" on public.suki_stamp_cards for all using (true) with check (true);

drop policy if exists "suki stamp tx insert" on public.suki_stamp_tx;
create policy "suki stamp tx insert" on public.suki_stamp_tx for insert with check (true);
drop policy if exists "suki stamp tx read" on public.suki_stamp_tx;
create policy "suki stamp tx read" on public.suki_stamp_tx for select using (true);

-- vouchers read all, write owner/admin
drop policy if exists "suki vouchers read" on public.suki_vouchers;
create policy "suki vouchers read" on public.suki_vouchers for select using (true);
drop policy if exists "suki vouchers write" on public.suki_vouchers;
create policy "suki vouchers write" on public.suki_vouchers for all using (
  public.is_admin() or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
) with check (
  public.is_admin() or exists (select 1 from public.stores s where s.id = store_id and lower(coalesce(s.owner_email,'')) = lower(coalesce(auth.jwt()->>'email','')))
);

drop policy if exists "suki voucher claims read" on public.suki_voucher_claims;
create policy "suki voucher claims read" on public.suki_voucher_claims for select using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.suki_vouchers v join public.stores s on s.id=v.store_id where v.id=voucher_id and lower(coalesce(s.owner_email,''))=lower(coalesce(auth.jwt()->>'email','')))
);
drop policy if exists "suki voucher claims write" on public.suki_voucher_claims;
create policy "suki voucher claims write" on public.suki_voucher_claims for all using (true) with check (true);

drop policy if exists "suki redemptions read" on public.suki_redemptions;
create policy "suki redemptions read" on public.suki_redemptions for select using (
  lower(customer_email)=lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.stores s where s.id=store_id and lower(coalesce(s.owner_email,''))=lower(coalesce(auth.jwt()->>'email','')))
);
drop policy if exists "suki redemptions insert" on public.suki_redemptions;
create policy "suki redemptions insert" on public.suki_redemptions for insert with check (true);

drop policy if exists "suki audit read" on public.suki_audit;
create policy "suki audit read" on public.suki_audit for select using (public.is_admin());
drop policy if exists "suki audit insert" on public.suki_audit;
create policy "suki audit insert" on public.suki_audit for insert with check (true);

notify pgrst, 'reload schema';