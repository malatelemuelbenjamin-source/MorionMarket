-- MorionMarket — Phase 1 Smart Digital Storefront migration.
-- Additive, backward compatible, safe to run more than once.
-- Run in the Supabase SQL Editor before relying on live storefront sync.
-- Does not delete or overwrite any existing store, product, customer or order data.
--
-- Rollback (optional, only if you want to remove the new fields):
--   drop table if exists public.storefront_reports;
--   drop index if exists public.stores_slug_unique;
--   alter table public.stores drop column if exists slug;
--   alter table public.stores drop column if exists storefront;
--   alter table public.products drop column if exists description;
--   alter table public.products drop column if exists available;
--   alter table public.products drop column if exists section;

/* ---------- columns on existing tables ---------- */
alter table public.stores add column if not exists slug text;
alter table public.stores add column if not exists storefront jsonb not null default '{}'::jsonb;

-- Stable public storefront URLs: one slug per store, case-insensitive.
create unique index if not exists stores_slug_unique
  on public.stores (lower(slug)) where slug is not null and slug <> '';

alter table public.products add column if not exists description text not null default '';
alter table public.products add column if not exists available boolean not null default true;
alter table public.products add column if not exists section text not null default '';

/* ---------- storefront reports (moderation) ---------- */
create table if not exists public.storefront_reports (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  reporter_email text not null default '',
  reason text not null default '',
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at text not null default '',
  resolved_by text not null default '',
  resolved_at text not null default ''
);

create index if not exists storefront_reports_store_idx on public.storefront_reports (store_id);
create index if not exists storefront_reports_status_idx on public.storefront_reports (status);

alter table public.storefront_reports enable row level security;

/* ---------- policies ---------- */
-- Existing stores/products policies already allow the owner (stores.owner_email =
-- auth email) and the admin to read/write. The new columns live on those rows,
-- so ownership is enforced on the server side by the existing RLS policies.
drop policy if exists "storefront reports insert" on public.storefront_reports;
drop policy if exists "storefront reports read" on public.storefront_reports;
drop policy if exists "storefront reports admin update" on public.storefront_reports;
drop policy if exists "storefront reports admin delete" on public.storefront_reports;

create policy "storefront reports insert" on public.storefront_reports
  for insert with check (
    public.is_admin()
    or lower(coalesce(reporter_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
create policy "storefront reports read" on public.storefront_reports
  for select using (
    public.is_admin()
    or lower(coalesce(reporter_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
create policy "storefront reports admin update" on public.storefront_reports
  for update using (public.is_admin()) with check (public.is_admin());
create policy "storefront reports admin delete" on public.storefront_reports
  for delete using (public.is_admin());
