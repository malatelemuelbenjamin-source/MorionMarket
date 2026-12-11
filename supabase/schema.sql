-- MorionMarket — Supabase schema
-- Paste this whole file in Supabase → SQL Editor → Run.
-- It is safe to run again: every policy is dropped first.

create extension if not exists pgcrypto;

-- The one owner email. Admin rights come from the signed-in email, not from a stored role.
create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'lemuelbenjamin.malate@gmail.com'
$$;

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
create index if not exists deliveries_status_idx on public.deliveries (status);
create index if not exists rides_status_idx on public.rides (status);

/* ---------- row level security ---------- */
alter table public.site_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.reviews enable row level security;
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

-- store requests
drop policy if exists "requests insert" on public.store_requests;
drop policy if exists "requests owner read" on public.store_requests;
drop policy if exists "requests admin update" on public.store_requests;
drop policy if exists "requests admin delete" on public.store_requests;
create policy "requests insert" on public.store_requests for insert with check (true);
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
