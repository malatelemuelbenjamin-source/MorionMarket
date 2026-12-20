-- MorionMarket — Phase 2 Smart QR Code & NFC migration.
-- Additive, backward compatible, safe to run more than once.
-- Stores QR metadata inside the existing stores.storefront jsonb (no new
-- store/seller/product columns). Adds a scans table for QR analytics.

create table if not exists public.storefront_qr_scans (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  slug text not null default '',
  scanned_at timestamptz not null default now(),
  visitor_hash text not null default '',
  device text not null default '',
  source text not null default 'qr'
);

create index if not exists storefront_qr_scans_store_idx
  on public.storefront_qr_scans (store_id);
create index if not exists storefront_qr_scans_scanned_idx
  on public.storefront_qr_scans (scanned_at);

alter table public.storefront_qr_scans enable row level security;

drop policy if exists "qr scans insert" on public.storefront_qr_scans;
drop policy if exists "qr scans read" on public.storefront_qr_scans;
drop policy if exists "qr scans admin delete" on public.storefront_qr_scans;

-- Anyone (guest, buyer, seller) may record a scan. No personal data is stored.
create policy "qr scans insert" on public.storefront_qr_scans
  for insert with check (true);

-- Only the owning seller and the admin can read scan analytics.
create policy "qr scans read" on public.storefront_qr_scans
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.stores s
      where s.id = store_id
        and lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

create policy "qr scans admin delete" on public.storefront_qr_scans
  for delete using (public.is_admin());

notify pgrst, 'reload schema';
