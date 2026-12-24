-- Phase 6: Smart Business Analytics, Sales Intelligence & Performance Dashboard.
-- Additive only.

-- analytics events (storefront visits, product views, clicks, etc.)
create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  event_type text not null,
  customer_email text,
  product_id text,
  source text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists analytics_events_store_idx on public.analytics_events(store_id);
create index if not exists analytics_events_type_idx on public.analytics_events(event_type);
create index if not exists analytics_events_created_idx on public.analytics_events(created_at);

-- business alert rules / history
create table if not exists public.business_alerts (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  alert_type text not null,
  severity text not null default 'info',
  message text not null,
  metadata jsonb not null default '{}'::jsonb,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists business_alerts_store_idx on public.business_alerts(store_id);
create index if not exists business_alerts_created_idx on public.business_alerts(created_at);

-- report generation records (audit)
create table if not exists public.report_records (
  id uuid primary key default gen_random_uuid(),
  store_id text,
  report_type text not null,
  requested_by text not null,
  date_from date,
  date_to date,
  created_at timestamptz not null default now()
);
create index if not exists report_records_store_idx on public.report_records(store_id);

-- RLS
alter table public.analytics_events enable row level security;
drop policy if exists "analytics events read" on public.analytics_events;
create policy "analytics events read" on public.analytics_events for select using (public.is_admin() or exists (select 1 from public.stores s where s.id = analytics_events.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists "analytics events insert" on public.analytics_events;
create policy "analytics events insert" on public.analytics_events for insert with check (true);

alter table public.business_alerts enable row level security;
drop policy if exists "business alerts read" on public.business_alerts;
create policy "business alerts read" on public.business_alerts for select using (public.is_admin() or exists (select 1 from public.stores s where s.id = business_alerts.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists "business alerts insert" on public.business_alerts;
create policy "business alerts insert" on public.business_alerts for insert with check (public.is_admin() or exists (select 1 from public.stores s where s.id = business_alerts.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))));
drop policy if exists "business alerts update" on public.business_alerts;
create policy "business alerts update" on public.business_alerts for update using (public.is_admin() or exists (select 1 from public.stores s where s.id = business_alerts.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))) with check (public.is_admin() or exists (select 1 from public.stores s where s.id = business_alerts.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))));

alter table public.report_records enable row level security;
drop policy if exists "report records read" on public.report_records;
create policy "report records read" on public.report_records for select using (public.is_admin() or lower(requested_by) = lower(coalesce(auth.jwt()->>'email','')));
drop policy if exists "report records insert" on public.report_records;
create policy "report records insert" on public.report_records for insert with check (lower(requested_by) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin());

notify pgrst, 'reload schema';
