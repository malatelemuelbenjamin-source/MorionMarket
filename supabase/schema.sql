-- MorionMarket — Supabase schema
-- Paste this whole file in Supabase → SQL Editor → Run.
-- It is safe to run again: every policy is dropped first.

create extension if not exists pgcrypto;

-- The one owner email. Admin rights come from the signed-in email, not from a stored role.
/* ---------- administrators (single source of truth) ---------- */
create table if not exists public.admin_users (
  email text primary key
);
insert into public.admin_users (email)
values ('lemuelbenjamin.malate@gmail.com'), ('lemuebenjamin.malate@gmail.com')
on conflict (email) do nothing;
revoke all on public.admin_users from public;
revoke all on public.admin_users from anon;
revoke all on public.admin_users from authenticated;

-- Admin status reads public.admin_users only. The table is not readable by
-- clients; callers only get a boolean from is_admin() / is_admin_email().
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

/* ---------- settings ---------- */
create table if not exists public.site_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

/* ---------- people ---------- */
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text unique not null,
  name text not null default '',
  role text not null default 'buyer',
  created_at timestamptz not null default now()
);

/* ---------- stores ---------- */
create table if not exists public.stores (
  id text primary key,
  name text not null,
  cat text not null,
  town text not null,
  barangay text not null default '',
  tagline text not null default '',
  phone text not null default '',
  photo text not null default '',
  featured boolean not null default false,
  hidden boolean not null default false,
  paused boolean not null default false,
  rating numeric(2,1) not null default 4.5,
  owner_email text,
  created_at timestamptz not null default now()
);

alter table public.stores add column if not exists phone text not null default '';
-- Trust: the admin checks the documents and gives the badge.
alter table public.stores add column if not exists verified boolean not null default false;
alter table public.stores add column if not exists verify jsonb not null default '{}'::jsonb;
alter table public.stores add column if not exists photos jsonb not null default '[]'::jsonb;
alter table public.stores add column if not exists open_time text not null default '07:00';
alter table public.stores add column if not exists close_time text not null default '19:00';

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id) on delete cascade,
  name text not null,
  price int not null default 0,
  position int not null default 0
);

-- Each product can show the seller's own photo.
alter table public.products add column if not exists photo text not null default '';

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id) on delete cascade,
  by_name text not null,
  stars int not null check (stars between 1 and 5),
  text text not null default '',
  created_at date not null default current_date
);

create table if not exists public.store_questions (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  asked_by text not null,
  asker_email text not null default '',
  question text not null,
  reply text not null default '',
  replied_by text not null default '',
  replied_at text not null default '',
  created_at text not null default to_char(current_date, 'YYYY-MM-DD')
);

/* ---------- store requests ---------- */
create table if not exists public.store_requests (
  id text primary key,
  store text not null,
  owner text not null,
  email text not null,
  phone text not null default '',
  cat text not null,
  town text not null,
  barangay text not null default '',
  tagline text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  reason text not null default '',
  created_at date not null default current_date
);

/* ---------- riders and drivers ---------- */
create table if not exists public.riders (
  email text primary key,
  name text not null,
  phone text not null default '',
  town text not null,
  vehicle text not null default 'Motorcycle',
  plate text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  reason text not null default '',
  rating numeric(2,1) not null default 0,
  joined date not null default current_date
);

create table if not exists public.drivers (
  email text primary key,
  name text not null,
  phone text not null default '',
  town text not null,
  vehicle text not null default 'tricycle',
  plate text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  reason text not null default '',
  rating numeric(2,1) not null default 0,
  joined date not null default current_date
);

alter table public.riders add column if not exists verified boolean not null default false;
alter table public.riders add column if not exists verify jsonb not null default '{}'::jsonb;
alter table public.drivers add column if not exists verified boolean not null default false;
alter table public.drivers add column if not exists verify jsonb not null default '{}'::jsonb;

/* ---------- private documents ----------
   The ID pictures, permits and selfies live in their own table.
   A seller, rider or driver can read only their own rows. The admin reads all.
   Nobody else can read a row, so no ID photo is public anymore.
   The status and the badge stay in the stores, riders and drivers rows. */
create table if not exists public.verification_docs (
  owner_kind text not null check (owner_kind in ('store', 'rider', 'driver')),
  owner_key text not null,
  owner_email text not null default '',
  doc_key text not null,
  file_name text not null default '',
  data text not null,
  uploaded_at date not null default current_date,
  primary key (owner_kind, owner_key, doc_key)
);

create index if not exists verification_docs_owner_idx
  on public.verification_docs (owner_kind, owner_key);

/* Older rows kept the pictures inside the public verify column. Remove them. */
update public.stores set verify = verify - 'docs' where verify ? 'docs';
update public.riders set verify = verify - 'docs' where verify ? 'docs';
update public.drivers set verify = verify - 'docs' where verify ? 'docs';

/* Only the owner account can give the verified badge. */
create or replace function public.guard_verified()
returns trigger
language plpgsql
as $$
begin
  if not public.is_admin() then
    if tg_op = 'UPDATE' then
      new.verified := old.verified;
    else
      new.verified := false;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists stores_guard_verified on public.stores;
create trigger stores_guard_verified before insert or update on public.stores
  for each row execute function public.guard_verified();

drop trigger if exists riders_guard_verified on public.riders;
create trigger riders_guard_verified before insert or update on public.riders
  for each row execute function public.guard_verified();

drop trigger if exists drivers_guard_verified on public.drivers;
create trigger drivers_guard_verified before insert or update on public.drivers
  for each row execute function public.guard_verified();

/* ---------- COM Rider deliveries ---------- */
create table if not exists public.deliveries (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  store_name text not null,
  buyer_email text not null default '',
  buyer_name text not null,
  phone text not null default '',
  town text not null,
  address text not null,
  note text not null default '',
  fee int not null default 25,
  total int not null default 0,
  status text not null default 'requested' check (status in ('requested', 'accepted', 'picked', 'delivered')),
  rider_email text not null default '',
  created_at date not null default current_date
);

/* ---------- COM Sakay rides ---------- */
create table if not exists public.rides (
  id text primary key,
  buyer_email text not null default '',
  buyer_name text not null,
  phone text not null default '',
  from_town text not null,
  to_town text not null,
  vehicle text not null default 'tricycle',
  fare int not null default 0,
  status text not null default 'requested' check (status in ('requested', 'accepted', 'ongoing', 'done')),
  driver_email text not null default '',
  created_at date not null default current_date
);

/* ---------- favorites ---------- */
create table if not exists public.favorites (
  user_email text not null,
  store_id text not null references public.stores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_email, store_id)
);

/* ---------- indexes ---------- */
create index if not exists stores_town_idx on public.stores (town);
create index if not exists stores_cat_idx on public.stores (cat);
create index if not exists products_store_idx on public.products (store_id);
create index if not exists reviews_store_idx on public.reviews (store_id);
create index if not exists store_questions_store_idx on public.store_questions (store_id);
create index if not exists deliveries_status_idx on public.deliveries (status);
create index if not exists rides_status_idx on public.rides (status);

/* ---------- row level security ---------- */
alter table public.site_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.reviews enable row level security;
alter table public.store_questions enable row level security;
alter table public.store_requests enable row level security;
alter table public.riders enable row level security;
alter table public.drivers enable row level security;
alter table public.deliveries enable row level security;
alter table public.rides enable row level security;
alter table public.favorites enable row level security;

-- settings
drop policy if exists "settings read" on public.site_settings;
drop policy if exists "settings admin write" on public.site_settings;
create policy "settings read" on public.site_settings for select using (true);
create policy "settings admin write" on public.site_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- profiles
drop policy if exists "profiles own read" on public.profiles;
drop policy if exists "profiles own insert" on public.profiles;
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own read" on public.profiles
  for select using (id = auth.uid() or public.is_admin() or email = auth.jwt() ->> 'email');
create policy "profiles own insert" on public.profiles
  for insert with check (id = auth.uid());
create policy "profiles own update" on public.profiles
  for update using (id = auth.uid() or public.is_admin());

-- stores
drop policy if exists "stores read" on public.stores;
drop policy if exists "stores owner write" on public.stores;
drop policy if exists "stores admin delete" on public.stores;
create policy "stores read" on public.stores for select using (true);
create policy "stores owner write" on public.stores
  for insert with check (public.is_admin() or owner_email = auth.jwt() ->> 'email');
create policy "stores admin delete" on public.stores
  for delete using (public.is_admin());
drop policy if exists "stores update" on public.stores;
create policy "stores update" on public.stores
  for update using (public.is_admin() or owner_email = auth.jwt() ->> 'email');

-- products
drop policy if exists "products read" on public.products;
drop policy if exists "products owner write" on public.products;
create policy "products read" on public.products for select using (true);
create policy "products owner write" on public.products
  for all using (
    public.is_admin()
    or exists (select 1 from public.stores s where s.id = products.store_id and s.owner_email = auth.jwt() ->> 'email')
  )
  with check (
    public.is_admin()
    or exists (select 1 from public.stores s where s.id = products.store_id and s.owner_email = auth.jwt() ->> 'email')
  );

-- reviews
drop policy if exists "reviews read" on public.reviews;
drop policy if exists "reviews insert" on public.reviews;
drop policy if exists "reviews admin delete" on public.reviews;
create policy "reviews read" on public.reviews for select using (true);
create policy "reviews insert" on public.reviews for insert with check (true);
create policy "reviews admin delete" on public.reviews for delete using (public.is_admin());

-- store questions & public replies
drop policy if exists "questions read" on public.store_questions;
drop policy if exists "questions insert" on public.store_questions;
drop policy if exists "questions owner update" on public.store_questions;
drop policy if exists "questions owner delete" on public.store_questions;
create policy "questions read" on public.store_questions for select using (true);
create policy "questions insert" on public.store_questions for insert with check (true);
create policy "questions owner update" on public.store_questions
  for update using (
    public.is_admin()
    or exists (select 1 from public.stores s where s.id = store_questions.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  )
  with check (
    public.is_admin()
    or exists (select 1 from public.stores s where s.id = store_questions.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  );
create policy "questions owner delete" on public.store_questions
  for delete using (
    public.is_admin()
    or exists (select 1 from public.stores s where s.id = store_questions.store_id and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', '')))
  );

-- store requests
drop policy if exists "requests insert" on public.store_requests;
drop policy if exists "requests owner read" on public.store_requests;
drop policy if exists "requests admin update" on public.store_requests;
drop policy if exists "requests admin delete" on public.store_requests;
create policy "requests insert" on public.store_requests for insert to anon, authenticated with check (true);
create policy "requests owner read" on public.store_requests
  for select using (public.is_admin() or email = auth.jwt() ->> 'email');
create policy "requests admin update" on public.store_requests
  for update using (public.is_admin()) with check (public.is_admin());
create policy "requests admin delete" on public.store_requests for delete using (public.is_admin());

-- riders
drop policy if exists "riders read" on public.riders;
drop policy if exists "riders self write" on public.riders;
create policy "riders read" on public.riders
  for select using (public.is_admin() or email = auth.jwt() ->> 'email');
create policy "riders self write" on public.riders
  for insert with check (email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "riders update" on public.riders;
create policy "riders update" on public.riders
  for update using (public.is_admin() or email = auth.jwt() ->> 'email')
  with check (public.is_admin() or email = auth.jwt() ->> 'email');

-- drivers
drop policy if exists "drivers read" on public.drivers;
drop policy if exists "drivers self write" on public.drivers;
drop policy if exists "drivers update" on public.drivers;
create policy "drivers read" on public.drivers
  for select using (public.is_admin() or email = auth.jwt() ->> 'email');
create policy "drivers self write" on public.drivers
  for insert with check (email = auth.jwt() ->> 'email' or public.is_admin());
create policy "drivers update" on public.drivers
  for update using (public.is_admin() or email = auth.jwt() ->> 'email')
  with check (public.is_admin() or email = auth.jwt() ->> 'email');

-- verification documents: the admin and the owner of the file only
alter table public.verification_docs enable row level security;

drop policy if exists "verification docs read" on public.verification_docs;
drop policy if exists "verification docs insert" on public.verification_docs;
drop policy if exists "verification docs update" on public.verification_docs;
drop policy if exists "verification docs delete" on public.verification_docs;
create policy "verification docs read" on public.verification_docs
  for select using (public.is_admin() or owner_email = auth.jwt() ->> 'email');
create policy "verification docs insert" on public.verification_docs
  for insert with check (public.is_admin() or owner_email = auth.jwt() ->> 'email');
create policy "verification docs update" on public.verification_docs
  for update using (public.is_admin() or owner_email = auth.jwt() ->> 'email')
  with check (public.is_admin() or owner_email = auth.jwt() ->> 'email');
create policy "verification docs delete" on public.verification_docs
  for delete using (public.is_admin() or owner_email = auth.jwt() ->> 'email');

-- deliveries
drop policy if exists "deliveries read" on public.deliveries;
drop policy if exists "deliveries insert" on public.deliveries;
drop policy if exists "deliveries update" on public.deliveries;
create policy "deliveries read" on public.deliveries
  for select using (
    public.is_admin()
    or status = 'requested'
    or buyer_email = auth.jwt() ->> 'email'
    or rider_email = auth.jwt() ->> 'email'
  );
create policy "deliveries insert" on public.deliveries for insert with check (true);
create policy "deliveries update" on public.deliveries
  for update using (
    public.is_admin()
    or status = 'requested'
    or rider_email = auth.jwt() ->> 'email'
  )
  with check (
    public.is_admin()
    or rider_email = auth.jwt() ->> 'email'
    or status = 'requested'
  );

-- rides
drop policy if exists "rides read" on public.rides;
drop policy if exists "rides insert" on public.rides;
drop policy if exists "rides update" on public.rides;
create policy "rides read" on public.rides
  for select using (
    public.is_admin()
    or status = 'requested'
    or buyer_email = auth.jwt() ->> 'email'
    or driver_email = auth.jwt() ->> 'email'
  );
create policy "rides insert" on public.rides for insert with check (true);
create policy "rides update" on public.rides
  for update using (
    public.is_admin()
    or status = 'requested'
    or driver_email = auth.jwt() ->> 'email'
  )
  with check (
    public.is_admin()
    or driver_email = auth.jwt() ->> 'email'
    or status = 'requested'
  );

-- favorites
drop policy if exists "favorites owner" on public.favorites;
create policy "favorites owner" on public.favorites
  for all using (public.is_admin() or user_email = auth.jwt() ->> 'email')
  with check (public.is_admin() or user_email = auth.jwt() ->> 'email');

/* ---------- photo storage ---------- */
insert into storage.buckets (id, name, public)
values ('store-photos', 'store-photos', true)
on conflict (id) do nothing;

drop policy if exists "store photos read" on storage.objects;
drop policy if exists "store photos admin write" on storage.objects;
drop policy if exists "store photos owner insert" on storage.objects;
drop policy if exists "store photos owner update" on storage.objects;
drop policy if exists "store photos owner delete" on storage.objects;

-- Every shop photo is public to read, so the store page can show it.
create policy "store photos read" on storage.objects
  for select using (bucket_id = 'store-photos');

-- The admin can write any file in the bucket.
create policy "store photos admin write" on storage.objects
  for all using (bucket_id = 'store-photos' and public.is_admin())
  with check (bucket_id = 'store-photos' and public.is_admin());

-- A signed-in seller writes only inside a folder named after their user id.
-- db.js uploads to '<user id>/<folder>/<file>.jpg'.
create policy "store photos owner insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'store-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "store photos owner update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'store-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'store-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "store photos owner delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'store-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

/* ==========================================================================
   DIGITAL PRODUCTS PORTAL — BACKWARD-COMPATIBLE ADDITIONS
   ========================================================================== */

create table if not exists public.digital_categories (
  id text primary key,
  slug text unique not null,
  name text not null,
  ico text not null default '📦',
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.digital_sellers (
  id text primary key,
  email text unique not null,
  full_name text not null,
  contact_number text not null default '',
  display_name text not null,
  store_name text not null,
  profile_image text not null default '',
  store_description text not null default '',
  verification_info text not null default '',
  verification_doc_url text not null default '',
  status text not null default 'pending' check (status in ('not_applied', 'pending', 'under_review', 'approved', 'rejected', 'suspended')),
  featured boolean not null default false,
  admin_note text not null default '',
  rejection_reason text not null default '',
  history jsonb not null default '[]'::jsonb,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.digital_credit_accounts (
  seller_id text primary key references public.digital_sellers (id) on delete cascade,
  email text not null,
  available int not null default 0 check (available >= 0),
  reserved int not null default 0 check (reserved >= 0),
  used int not null default 0 check (used >= 0),
  total_granted int not null default 0 check (total_granted >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.digital_credit_transactions (
  id text primary key,
  seller_id text not null references public.digital_sellers (id) on delete cascade,
  seller_email text not null,
  tx_type text not null check (tx_type in ('grant', 'adjust', 'reserve', 'consume', 'release')),
  delta_available int not null default 0,
  delta_reserved int not null default 0,
  delta_used int not null default 0,
  balance_after jsonb not null default '{}'::jsonb,
  actor_email text not null,
  reason text not null default '',
  product_id text not null default '',
  ref_code text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.digital_products (
  id text primary key,
  seller_id text not null references public.digital_sellers (id) on delete cascade,
  seller_email text not null,
  name text not null,
  description text not null,
  category_id text not null references public.digital_categories (id),
  thumbnail text not null default '',
  preview_images jsonb not null default '[]'::jsonb,
  price int not null default 0 check (price >= 0),
  storage_key text not null default '',
  file_name text not null default '',
  file_format text not null default '',
  file_size_bytes bigint not null default 0,
  file_sha256 text not null default '',
  instructions text not null default '',
  license text not null default 'Personal Use',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'pending_review', 'revision_required', 'approved', 'published', 'rejected', 'suspended', 'archived')),
  credit_state text not null default 'none' check (credit_state in ('none', 'reserved', 'consumed', 'released')),
  credit_tx_id text not null default '',
  featured boolean not null default false,
  downloads int not null default 0,
  sales_count int not null default 0,
  views int not null default 0,
  review_checklist jsonb not null default '{}'::jsonb,
  review_note text not null default '',
  history jsonb not null default '[]'::jsonb,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.digital_product_reviews (
  id text primary key,
  product_id text not null references public.digital_products (id) on delete cascade,
  seller_id text not null references public.digital_sellers (id) on delete cascade,
  buyer_email text not null,
  buyer_name text not null,
  stars int not null check (stars between 1 and 5),
  text text not null default '',
  created_at date not null default current_date
);

create table if not exists public.digital_orders (
  id text primary key,
  product_id text not null references public.digital_products (id) on delete cascade,
  product_name text not null,
  seller_id text not null references public.digital_sellers (id) on delete cascade,
  seller_email text not null,
  buyer_email text not null,
  buyer_name text not null,
  note text not null default '',
  amount int not null default 0 check (amount >= 0),
  status text not null default 'pending_confirmation' check (status in ('pending_confirmation', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.digital_download_access (
  id text primary key,
  order_id text not null references public.digital_orders (id) on delete cascade,
  product_id text not null references public.digital_products (id) on delete cascade,
  buyer_email text not null,
  download_count int not null default 0,
  revoked boolean not null default false,
  granted_at timestamptz not null default now(),
  last_downloaded_at timestamptz
);

create table if not exists public.digital_download_logs (
  id text primary key,
  product_id text not null references public.digital_products (id) on delete cascade,
  buyer_email text not null,
  access_id text not null default '',
  role text not null default 'buyer',
  ip text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.digital_reports (
  id text primary key,
  product_id text not null default '',
  product_name text not null default '',
  seller_id text not null default '',
  reporter_email text not null,
  reporter_name text not null default '',
  kind text not null default 'report' check (kind in ('report', 'copyright', 'dispute')),
  reason text not null,
  details text not null,
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.digital_notifications (
  id text primary key,
  recipient_email text not null,
  audience text not null default 'user' check (audience in ('user', 'seller', 'admin')),
  type text not null,
  title text not null,
  message text not null,
  ref_type text not null default '',
  ref_id text not null default '',
  dedupe_key text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.digital_audit_logs (
  id text primary key,
  actor_email text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  reason text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists digital_sellers_status_idx on public.digital_sellers (status);
create index if not exists digital_products_status_idx on public.digital_products (status);
create index if not exists digital_products_cat_idx on public.digital_products (category_id);
create index if not exists digital_products_seller_idx on public.digital_products (seller_id);
create index if not exists digital_credit_tx_seller_idx on public.digital_credit_transactions (seller_id);
create index if not exists digital_orders_buyer_idx on public.digital_orders (buyer_email);
create index if not exists digital_access_buyer_idx on public.digital_download_access (buyer_email, product_id);
create index if not exists digital_notifications_recip_idx on public.digital_notifications (recipient_email, read);
create index if not exists digital_audit_created_idx on public.digital_audit_logs (created_at desc);

alter table public.digital_categories enable row level security;
alter table public.digital_sellers enable row level security;
alter table public.digital_credit_accounts enable row level security;
alter table public.digital_credit_transactions enable row level security;
alter table public.digital_products enable row level security;
alter table public.digital_product_reviews enable row level security;
alter table public.digital_orders enable row level security;
alter table public.digital_download_access enable row level security;
alter table public.digital_download_logs enable row level security;
alter table public.digital_reports enable row level security;
alter table public.digital_notifications enable row level security;
alter table public.digital_audit_logs enable row level security;

drop policy if exists "digital categories read" on public.digital_categories;
drop policy if exists "digital categories admin" on public.digital_categories;
create policy "digital categories read" on public.digital_categories for select using (true);
create policy "digital categories admin" on public.digital_categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "digital sellers read" on public.digital_sellers;
drop policy if exists "digital sellers self insert" on public.digital_sellers;
drop policy if exists "digital sellers admin" on public.digital_sellers;
create policy "digital sellers read" on public.digital_sellers for select using (status = 'approved' or email = auth.jwt() ->> 'email' or public.is_admin());
create policy "digital sellers self insert" on public.digital_sellers for insert with check (email = auth.jwt() ->> 'email' or public.is_admin());
create policy "digital sellers admin" on public.digital_sellers for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "digital credits owner read" on public.digital_credit_accounts;
drop policy if exists "digital credits admin write" on public.digital_credit_accounts;
create policy "digital credits owner read" on public.digital_credit_accounts for select using (email = auth.jwt() ->> 'email' or public.is_admin());
create policy "digital credits admin write" on public.digital_credit_accounts for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "digital credit tx read" on public.digital_credit_transactions;
drop policy if exists "digital credit tx admin" on public.digital_credit_transactions;
create policy "digital credit tx read" on public.digital_credit_transactions for select using (seller_email = auth.jwt() ->> 'email' or public.is_admin());
create policy "digital credit tx admin" on public.digital_credit_transactions for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "digital products read" on public.digital_products;
drop policy if exists "digital products write" on public.digital_products;
create policy "digital products read" on public.digital_products for select using (status = 'published' or seller_email = auth.jwt() ->> 'email' or public.is_admin());
create policy "digital products write" on public.digital_products for all using (seller_email = auth.jwt() ->> 'email' or public.is_admin()) with check (seller_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "digital reviews read" on public.digital_product_reviews;
drop policy if exists "digital reviews insert" on public.digital_product_reviews;
create policy "digital reviews read" on public.digital_product_reviews for select using (true);
create policy "digital reviews insert" on public.digital_product_reviews for insert with check (buyer_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "digital orders access" on public.digital_orders;
create policy "digital orders access" on public.digital_orders for all using (buyer_email = auth.jwt() ->> 'email' or seller_email = auth.jwt() ->> 'email' or public.is_admin()) with check (buyer_email = auth.jwt() ->> 'email' or seller_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "digital download access read" on public.digital_download_access;
create policy "digital download access read" on public.digital_download_access for select using (buyer_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "digital download logs admin" on public.digital_download_logs;
create policy "digital download logs admin" on public.digital_download_logs for select using (public.is_admin() or buyer_email = auth.jwt() ->> 'email');

drop policy if exists "digital reports access" on public.digital_reports;
create policy "digital reports access" on public.digital_reports for all using (reporter_email = auth.jwt() ->> 'email' or public.is_admin()) with check (reporter_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "digital notifications access" on public.digital_notifications;
create policy "digital notifications access" on public.digital_notifications for all using (recipient_email = auth.jwt() ->> 'email' or public.is_admin()) with check (recipient_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "digital audit logs admin" on public.digital_audit_logs;
create policy "digital audit logs admin" on public.digital_audit_logs for select using (public.is_admin());

-- ============================================================
-- VERIFIED SERVICES PORTAL (Additive, backward-compatible)
-- ============================================================

create table if not exists public.service_categories (
  id text primary key,
  slug text unique not null,
  name text not null,
  ico text default '🔧',
  description text default '',
  active boolean not null default true,
  sort_order integer not null default 99,
  created_at timestamptz not null default now()
);

create table if not exists public.service_providers (
  id text primary key,
  email text unique not null,
  full_name text not null,
  business_name text default '',
  account_type text not null default 'individual',
  contact_number text not null,
  show_email boolean not null default false,
  description text not null,
  province text not null default 'Marinduque',
  municipality text not null,
  barangay text default '',
  address_detail text default '',
  coverage_areas jsonb not null default '[]'::jsonb,
  mobile_service boolean not null default false,
  credentials jsonb not null default '[]'::jsonb,
  years_experience integer not null default 0,
  logo_url text default '',
  banner_url text default '',
  status text not null default 'pending'
    check (status in ('pending','under_review','approved','rejected','additional_info_required','suspended')),
  review_reason text default '',
  featured boolean not null default false,
  verified_at timestamptz,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.service_private_docs (
  id text primary key,
  provider_id text references public.service_providers(id) on delete cascade,
  owner_email text not null,
  label text not null default 'Supporting Document',
  file_name text not null,
  content_type text not null,
  size_bytes integer not null,
  sha256 text not null,
  storage_key text not null,
  uploaded_at timestamptz not null default now()
);

create table if not exists public.service_credit_accounts (
  id text primary key,
  provider_id text unique not null references public.service_providers(id) on delete cascade,
  email text not null,
  available integer not null default 0 check (available >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  used integer not null default 0 check (used >= 0),
  total_granted integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.service_credit_requests (
  id text primary key,
  provider_id text not null references public.service_providers(id) on delete cascade,
  email text not null,
  credits integer not null check (credits > 0),
  amount_php integer not null check (amount_php > 0),
  reference_no text default '',
  note text default '',
  status text not null default 'pending' check (status in ('pending','fulfilled','declined')),
  admin_note text default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.service_listings (
  id text primary key,
  provider_id text not null references public.service_providers(id) on delete cascade,
  category_id text not null references public.service_categories(id),
  title text not null,
  description text not null,
  price_type text not null default 'fixed' check (price_type in ('fixed','starting','range','negotiable')),
  price_min numeric(12,2) not null default 0,
  price_max numeric(12,2) not null default 0,
  images jsonb not null default '[]'::jsonb,
  portfolio jsonb not null default '[]'::jsonb,
  province text not null default 'Marinduque',
  municipality text not null default '',
  coverage_areas jsonb not null default '[]'::jsonb,
  mobile_service boolean not null default false,
  schedule text default '',
  contact_info text default '',
  requirements text default '',
  warranty text default '',
  credentials jsonb not null default '[]'::jsonb,
  status text not null default 'draft'
    check (status in ('draft','submitted','pending_review','revision_required','approved','published','rejected','suspended','archived')),
  credit_state text not null default 'none' check (credit_state in ('none','reserved','consumed','released')),
  featured boolean not null default false,
  views integer not null default 0,
  review_reason text default '',
  review_checklist jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.service_credit_transactions (
  id text primary key,
  provider_id text not null references public.service_providers(id) on delete cascade,
  email text not null,
  type text not null check (type in ('grant','adjustment','reserve','consume','release')),
  credits integer not null,
  php_value integer not null default 0,
  balance_available integer not null default 0,
  balance_reserved integer not null default 0,
  balance_used integer not null default 0,
  service_id text references public.service_listings(id) on delete set null,
  request_id text references public.service_credit_requests(id) on delete set null,
  reference_no text default '',
  reason text default '',
  actor_email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.service_portfolios (
  id text primary key,
  provider_id text not null references public.service_providers(id) on delete cascade,
  title text not null,
  description text default '',
  location text default '',
  completed_date text default '',
  image_url text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.service_inquiries (
  id text primary key,
  provider_id text not null references public.service_providers(id) on delete cascade,
  service_id text references public.service_listings(id) on delete set null,
  service_title text default '',
  customer_email text not null,
  customer_name text not null,
  contact_number text default '',
  location text default '',
  preferred_date text default '',
  message text not null,
  status text not null default 'new' check (status in ('new','replied','closed')),
  provider_reply text default '',
  replied_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.service_quotes (
  id text primary key,
  provider_id text not null references public.service_providers(id) on delete cascade,
  service_id text references public.service_listings(id) on delete set null,
  service_title text default '',
  customer_email text not null,
  customer_name text not null,
  contact_number text default '',
  municipality text not null,
  barangay text default '',
  preferred_schedule text default '',
  budget_note text default '',
  project_details text not null,
  status text not null default 'pending' check (status in ('pending','quoted','accepted','declined','completed')),
  quoted_amount numeric(12,2),
  provider_note text default '',
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.service_reviews (
  id text primary key,
  service_id text not null references public.service_listings(id) on delete cascade,
  provider_id text not null references public.service_providers(id) on delete cascade,
  reviewer_email text not null,
  reviewer_name text not null,
  rating integer not null check (rating between 1 and 5),
  comment text not null,
  verified_client boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (service_id, reviewer_email)
);

create table if not exists public.service_reports (
  id text primary key,
  reporter_email text not null,
  reporter_name text default '',
  target_type text not null,
  target_id text default '',
  target_title text default '',
  reason text not null,
  details text not null,
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  admin_note text default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.service_audit_logs (
  id text primary key,
  actor_email text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  reason text default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_service_providers_status on public.service_providers(status);
create index if not exists idx_service_providers_municipality on public.service_providers(municipality);
create index if not exists idx_service_listings_status_cat on public.service_listings(status, category_id);
create index if not exists idx_service_listings_provider on public.service_listings(provider_id);
create index if not exists idx_service_credit_tx_provider on public.service_credit_transactions(provider_id, created_at desc);
create index if not exists idx_service_inquiries_provider on public.service_inquiries(provider_id, created_at desc);
create index if not exists idx_service_quotes_provider on public.service_quotes(provider_id, created_at desc);
create index if not exists idx_service_reviews_service on public.service_reviews(service_id);

alter table public.service_categories enable row level security;
alter table public.service_providers enable row level security;
alter table public.service_private_docs enable row level security;
alter table public.service_credit_accounts enable row level security;
alter table public.service_credit_requests enable row level security;
alter table public.service_listings enable row level security;
alter table public.service_credit_transactions enable row level security;
alter table public.service_portfolios enable row level security;
alter table public.service_inquiries enable row level security;
alter table public.service_quotes enable row level security;
alter table public.service_reviews enable row level security;
alter table public.service_reports enable row level security;
alter table public.service_audit_logs enable row level security;

drop policy if exists "service categories read" on public.service_categories;
create policy "service categories read" on public.service_categories for select using (active = true or public.is_admin());
drop policy if exists "service categories admin" on public.service_categories;
create policy "service categories admin" on public.service_categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "service providers read" on public.service_providers;
create policy "service providers read" on public.service_providers for select using (status = 'approved' or email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "service providers write" on public.service_providers;
create policy "service providers write" on public.service_providers for all using (email = auth.jwt() ->> 'email' or public.is_admin()) with check (email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "service private docs restricted" on public.service_private_docs;
create policy "service private docs restricted" on public.service_private_docs for all using (owner_email = auth.jwt() ->> 'email' or public.is_admin()) with check (owner_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "service credits owner or admin" on public.service_credit_accounts;
create policy "service credits owner or admin" on public.service_credit_accounts for select using (email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "service credit tx owner or admin" on public.service_credit_transactions;
create policy "service credit tx owner or admin" on public.service_credit_transactions for select using (email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "service credit req owner or admin" on public.service_credit_requests;
create policy "service credit req owner or admin" on public.service_credit_requests for all using (email = auth.jwt() ->> 'email' or public.is_admin()) with check (email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "service listings read" on public.service_listings;
create policy "service listings read" on public.service_listings for select using (
  (status = 'published' and exists (select 1 from public.service_providers p where p.id = provider_id and p.status = 'approved'))
  or exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
);
drop policy if exists "service listings write" on public.service_listings;
create policy "service listings write" on public.service_listings for all using (
  exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
) with check (
  exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
);

drop policy if exists "service portfolios read" on public.service_portfolios;
create policy "service portfolios read" on public.service_portfolios for select using (
  exists (select 1 from public.service_providers p where p.id = provider_id and (p.status = 'approved' or p.email = auth.jwt() ->> 'email'))
  or public.is_admin()
);

drop policy if exists "service inquiries access" on public.service_inquiries;
create policy "service inquiries access" on public.service_inquiries for all using (
  customer_email = auth.jwt() ->> 'email'
  or exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
) with check (
  customer_email = auth.jwt() ->> 'email'
  or exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
);

drop policy if exists "service quotes access" on public.service_quotes;
create policy "service quotes access" on public.service_quotes for all using (
  customer_email = auth.jwt() ->> 'email'
  or exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
) with check (
  customer_email = auth.jwt() ->> 'email'
  or exists (select 1 from public.service_providers p where p.id = provider_id and p.email = auth.jwt() ->> 'email')
  or public.is_admin()
);

drop policy if exists "service reviews read" on public.service_reviews;
create policy "service reviews read" on public.service_reviews for select using (hidden = false or public.is_admin());
drop policy if exists "service reviews insert" on public.service_reviews;
create policy "service reviews insert" on public.service_reviews for insert with check (reviewer_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "service reports access" on public.service_reports;
create policy "service reports access" on public.service_reports for all using (reporter_email = auth.jwt() ->> 'email' or public.is_admin()) with check (reporter_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "service audit logs admin" on public.service_audit_logs;
create policy "service audit logs admin" on public.service_audit_logs for select using (public.is_admin());

-- ============================================================
-- SERVER-SIDE PORTAL SNAPSHOT STORE (Permanent Vercel Storage)
-- Locked down with RLS and zero public policies; accessed only
-- by the server API using SUPABASE_SERVICE_ROLE_KEY.
-- ============================================================
create table if not exists public.portal_kv_store (
  store_key text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.portal_kv_store enable row level security;

-- ============================================================
-- POST & JOBS PORTAL (Additive, backward-compatible)
-- Default listing policy: ₱10 per new job or advertisement post.
-- Preserves all existing stores, digital, and verified services tables.
-- ============================================================
create table if not exists public.job_settings (
  id int primary key default 1 check (id = 1),
  listing_fee_php numeric(10,2) not null default 10.00,
  default_ad_days integer not null default 30,
  updated_by text default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.job_categories (
  id text primary key,
  group_type text not null check (group_type in ('job', 'ad')),
  slug text not null,
  name text not null,
  ico text default '💼',
  description text default '',
  active boolean not null default true,
  sort_order integer not null default 99,
  created_at timestamptz not null default now(),
  unique (group_type, slug)
);

create table if not exists public.job_employers (
  id text primary key,
  email text unique not null,
  company_name text not null,
  account_type text not null default 'business',
  industry text default '',
  logo_url text default '',
  description text default '',
  address text default '',
  province text not null default 'Marinduque',
  municipality text not null default '',
  barangay text default '',
  contact_number text default '',
  contact_email text default '',
  website_url text default '',
  verified_badge boolean not null default false,
  suspended boolean not null default false,
  suspend_reason text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_seekers (
  id text primary key,
  email text unique not null,
  full_name text not null,
  photo_url text default '',
  contact_number text default '',
  address text default '',
  province text not null default 'Marinduque',
  municipality text default '',
  barangay text default '',
  summary text default '',
  education text default '',
  experience text default '',
  skills text[] not null default '{}',
  certifications text[] not null default '{}',
  cv_doc_id text default '',
  cv_file_name text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_listings (
  id text primary key,
  employer_id text not null references public.job_employers(id),
  owner_email text not null,
  submission_key text default '',
  title text not null,
  company_name text not null,
  category_id text not null references public.job_categories(id),
  description text not null,
  responsibilities text not null,
  qualifications text not null,
  skills text[] not null default '{}',
  education text not null,
  experience text not null,
  employment_type text not null default 'full-time',
  work_setup text not null default 'onsite',
  salary_min numeric(12,2),
  salary_max numeric(12,2),
  salary_note text default '',
  vacancies integer not null default 1,
  work_location text not null,
  province text not null default 'Marinduque',
  municipality text not null,
  barangay text default '',
  deadline date not null,
  contact_info text not null,
  instructions text not null,
  image_url text default '',
  urgent boolean not null default false,
  featured boolean not null default false,
  status text not null default 'draft',
  review_reason text default '',
  fee_record_id text default '',
  fee_status text not null default 'unbilled',
  views integer not null default 0,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_saved (
  user_email text not null,
  job_id text not null references public.job_listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_email, job_id)
);

create table if not exists public.job_applications (
  id text primary key,
  job_id text not null references public.job_listings(id) on delete cascade,
  employer_id text not null references public.job_employers(id),
  seeker_email text not null,
  seeker_name text not null,
  contact_number text default '',
  municipality text default '',
  cover_message text default '',
  cv_doc_id text default '',
  cv_file_name text default '',
  status text not null default 'submitted',
  employer_response text default '',
  private_notes text default '',
  interview_at timestamptz,
  interview_location text default '',
  interview_notes text default '',
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_application_history (
  id text primary key,
  application_id text not null references public.job_applications(id) on delete cascade,
  from_status text default '',
  to_status text not null,
  actor_email text not null,
  note text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.job_advertisements (
  id text primary key,
  owner_email text not null,
  employer_id text default '',
  submission_key text default '',
  title text not null,
  category_id text not null references public.job_categories(id),
  description text not null,
  images text[] not null default '{}',
  business_name text not null,
  contact_info text not null,
  location text not null,
  province text not null default 'Marinduque',
  municipality text not null,
  barangay text default '',
  duration_days integer not null default 30,
  external_url text default '',
  featured boolean not null default false,
  status text not null default 'draft',
  review_reason text default '',
  fee_record_id text default '',
  fee_status text not null default 'unbilled',
  views integer not null default 0,
  published_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_listing_fees (
  id text primary key,
  reference_id text unique not null,
  owner_email text not null,
  target_type text not null check (target_type in ('job', 'ad')),
  target_id text not null,
  target_title text default '',
  amount_php numeric(10,2) not null default 10.00,
  status text not null default 'pending_verification',
  method_note text default '',
  recorded_by text default '',
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_credit_accounts (
  email text primary key,
  available integer not null default 0,
  reserved integer not null default 0,
  used integer not null default 0,
  total_granted integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.job_credit_transactions (
  id text primary key,
  email text not null,
  tx_type text not null,
  credits integer not null,
  amount_php numeric(10,2) not null default 0,
  ref_id text default '',
  reason text default '',
  actor_email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.job_reports (
  id text primary key,
  target_type text not null check (target_type in ('job', 'ad', 'employer')),
  target_id text not null,
  target_title text default '',
  reporter_email text not null,
  reason text not null,
  details text not null,
  status text not null default 'open',
  admin_note text default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.job_audit_logs (
  id text primary key,
  actor_email text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  reason text default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_job_listings_status_muni on public.job_listings (status, municipality);
create index if not exists idx_job_listings_cat on public.job_listings (category_id);
create index if not exists idx_job_listings_owner on public.job_listings (owner_email);
create index if not exists idx_job_ads_status_muni on public.job_advertisements (status, municipality);
create index if not exists idx_job_apps_job on public.job_applications (job_id);
create index if not exists idx_job_apps_seeker on public.job_applications (seeker_email);
create index if not exists idx_job_fees_owner_target on public.job_listing_fees (owner_email, target_type, target_id);

alter table public.job_settings enable row level security;
alter table public.job_categories enable row level security;
alter table public.job_employers enable row level security;
alter table public.job_seekers enable row level security;
alter table public.job_listings enable row level security;
alter table public.job_saved enable row level security;
alter table public.job_applications enable row level security;
alter table public.job_application_history enable row level security;
alter table public.job_advertisements enable row level security;
alter table public.job_listing_fees enable row level security;
alter table public.job_credit_accounts enable row level security;
alter table public.job_credit_transactions enable row level security;
alter table public.job_reports enable row level security;
alter table public.job_audit_logs enable row level security;

drop policy if exists "job settings read" on public.job_settings;
create policy "job settings read" on public.job_settings for select using (true);
drop policy if exists "job settings admin" on public.job_settings;
create policy "job settings admin" on public.job_settings for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "job categories read" on public.job_categories;
create policy "job categories read" on public.job_categories for select using (active = true or public.is_admin());
drop policy if exists "job categories admin" on public.job_categories;
create policy "job categories admin" on public.job_categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "job employers public read" on public.job_employers;
create policy "job employers public read" on public.job_employers for select using (suspended = false or email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job employers own write" on public.job_employers;
create policy "job employers own write" on public.job_employers for all using (email = auth.jwt() ->> 'email' or public.is_admin()) with check (email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "job seekers private" on public.job_seekers;
create policy "job seekers private" on public.job_seekers for all using (email = auth.jwt() ->> 'email' or public.is_admin()) with check (email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "job listings read" on public.job_listings;
create policy "job listings read" on public.job_listings for select using (status = 'published' or owner_email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job listings write" on public.job_listings;
create policy "job listings write" on public.job_listings for all using (owner_email = auth.jwt() ->> 'email' or public.is_admin()) with check (owner_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "job saved own" on public.job_saved;
create policy "job saved own" on public.job_saved for all using (user_email = auth.jwt() ->> 'email') with check (user_email = auth.jwt() ->> 'email');

drop policy if exists "job apps access" on public.job_applications;
create policy "job apps access" on public.job_applications for all using (
  seeker_email = auth.jwt() ->> 'email'
  or exists (select 1 from public.job_employers e where e.id = employer_id and e.email = auth.jwt() ->> 'email')
  or public.is_admin()
) with check (
  seeker_email = auth.jwt() ->> 'email'
  or exists (select 1 from public.job_employers e where e.id = employer_id and e.email = auth.jwt() ->> 'email')
  or public.is_admin()
);

drop policy if exists "job ads read" on public.job_advertisements;
create policy "job ads read" on public.job_advertisements for select using (status = 'published' or owner_email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job ads write" on public.job_advertisements;
create policy "job ads write" on public.job_advertisements for all using (owner_email = auth.jwt() ->> 'email' or public.is_admin()) with check (owner_email = auth.jwt() ->> 'email' or public.is_admin());

drop policy if exists "job fees access" on public.job_listing_fees;
create policy "job fees access" on public.job_listing_fees for select using (owner_email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job fees admin" on public.job_listing_fees;
create policy "job fees admin" on public.job_listing_fees for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "job credits read" on public.job_credit_accounts;
create policy "job credits read" on public.job_credit_accounts for select using (email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job credits tx read" on public.job_credit_transactions;
create policy "job credits tx read" on public.job_credit_transactions for select using (email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job reports access" on public.job_reports;
create policy "job reports access" on public.job_reports for all using (reporter_email = auth.jwt() ->> 'email' or public.is_admin()) with check (reporter_email = auth.jwt() ->> 'email' or public.is_admin());
drop policy if exists "job audit admin" on public.job_audit_logs;
create policy "job audit admin" on public.job_audit_logs for select using (public.is_admin());

-- ============================================================
-- SCHEMA DRIFT CHECK HELPER
-- Used only by scripts/check-supabase-schema.js via the service role.
-- Returns the live public table names, RLS flags and policy names.
-- ============================================================
create or replace function public.schema_inventory()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select jsonb_build_object(
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object('name', tablename, 'rls', rowsecurity) order by tablename)
      from pg_tables
      where schemaname = 'public'
    ), '[]'::jsonb),
    'policies', coalesce((
      select jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname) order by tablename, policyname)
      from pg_policies
      where schemaname = 'public'
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.schema_inventory() from public;
revoke all on function public.schema_inventory() from anon, authenticated;
grant execute on function public.schema_inventory() to service_role;




