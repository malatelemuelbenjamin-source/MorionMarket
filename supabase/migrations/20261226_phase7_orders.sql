-- Phase 7: Smart Order Management, Real-Time Order Tracking & Fulfillment System.
-- Additive only. Extends the existing public.deliveries order table.

-- 1) Extend the existing order (deliveries) table with fulfillment fields.
alter table public.deliveries
  add column if not exists order_status text not null default 'placed',
  add column if not exists fulfillment_method text not null default 'delivery',
  add column if not exists payment_status text not null default 'unpaid',
  add column if not exists instructions text not null default '',
  add column if not exists pickup_code text,
  add column if not exists delivery_code text,
  add column if not exists cancel_reason text,
  add column if not exists refund_status text not null default 'none',
  add column if not exists completed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- Backfill order_status from the existing rider delivery status (non-destructive).
update public.deliveries set order_status = 'placed' where order_status is null or order_status = '';
update public.deliveries set order_status = 'confirmed' where order_status = 'placed' and status = 'accepted';
update public.deliveries set order_status = 'out_for_delivery' where order_status in ('placed', 'confirmed') and status = 'picked';
update public.deliveries set order_status = 'completed' where order_status in ('placed', 'confirmed', 'out_for_delivery') and status = 'delivered';

-- 1b) Allow the buyer and the store owner to read/update their own order row
-- (existing admin/rider policies stay in place; multiple policies are OR-ed).
drop policy if exists "deliveries seller read" on public.deliveries;
create policy "deliveries seller read" on public.deliveries for select using (
  exists (select 1 from public.stores s where s.id = deliveries.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))
);
drop policy if exists "deliveries party update" on public.deliveries;
create policy "deliveries party update" on public.deliveries for update using (
  public.is_admin()
  or lower(coalesce(buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
  or exists (select 1 from public.stores s where s.id = deliveries.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))
) with check (
  public.is_admin()
  or lower(coalesce(buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
  or exists (select 1 from public.stores s where s.id = deliveries.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))
);

-- 2) Order status history / activity log.
create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.deliveries(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_email text not null default '',
  actor_role text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists order_status_history_order_idx on public.order_status_history(order_id);
create index if not exists order_status_history_created_idx on public.order_status_history(created_at);

-- 3) Seller internal notes.
create table if not exists public.order_notes (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.deliveries(id) on delete cascade,
  author_email text not null default '',
  note text not null,
  created_at timestamptz not null default now()
);
create index if not exists order_notes_order_idx on public.order_notes(order_id);

-- 4) Order issue reports.
create table if not exists public.order_issues (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.deliveries(id) on delete cascade,
  reporter_email text not null default '',
  reporter_role text not null default 'customer',
  reason text not null,
  details text not null default '',
  status text not null default 'open',
  resolution text not null default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists order_issues_order_idx on public.order_issues(order_id);
create index if not exists order_issues_status_idx on public.order_issues(status);

-- 5) Order-related messages.
create table if not exists public.order_messages (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.deliveries(id) on delete cascade,
  sender_email text not null default '',
  sender_role text not null default '',
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists order_messages_order_idx on public.order_messages(order_id);

-- 6) Handover / pickup verification records.
create table if not exists public.order_verifications (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.deliveries(id) on delete cascade,
  kind text not null default 'pickup',
  code text not null default '',
  verified_by text not null default '',
  verified_at timestamptz not null default now()
);
create index if not exists order_verifications_order_idx on public.order_verifications(order_id);

-- 7) Order notifications (deduped).
create table if not exists public.order_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.deliveries(id) on delete cascade,
  recipient_email text not null default '',
  event_type text not null,
  title text not null,
  body text not null default '',
  dedupe_key text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists order_notifications_recipient_idx on public.order_notifications(recipient_email, read);
create index if not exists order_notifications_order_idx on public.order_notifications(order_id);

-- 8) Row level security.
alter table public.order_status_history enable row level security;
alter table public.order_notes enable row level security;
alter table public.order_issues enable row level security;
alter table public.order_messages enable row level security;
alter table public.order_verifications enable row level security;
alter table public.order_notifications enable row level security;

-- A customer can read rows for their own orders; a seller for their own store; admin sees all.
drop policy if exists "order status history read" on public.order_status_history;
create policy "order status history read" on public.order_status_history for select using (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_status_history.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);
drop policy if exists "order status history insert" on public.order_status_history;
create policy "order status history insert" on public.order_status_history for insert with check (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_status_history.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);

drop policy if exists "order notes read" on public.order_notes;
create policy "order notes read" on public.order_notes for select using (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_notes.order_id
    and exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))))
);
drop policy if exists "order notes insert" on public.order_notes;
create policy "order notes insert" on public.order_notes for insert with check (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_notes.order_id
    and exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))))
);

drop policy if exists "order issues read" on public.order_issues;
create policy "order issues read" on public.order_issues for select using (
  public.is_admin()
  or lower(order_issues.reporter_email) = lower(coalesce(auth.jwt()->>'email',''))
  or exists (select 1 from public.deliveries d where d.id = order_issues.order_id
    and exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))))
);
drop policy if exists "order issues insert" on public.order_issues;
create policy "order issues insert" on public.order_issues for insert with check (
  lower(order_issues.reporter_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_issues.order_id
    and exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))))
);
drop policy if exists "order issues update" on public.order_issues;
create policy "order issues update" on public.order_issues for update using (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_issues.order_id
    and exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email',''))))
);

drop policy if exists "order messages read" on public.order_messages;
create policy "order messages read" on public.order_messages for select using (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_messages.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);
drop policy if exists "order messages insert" on public.order_messages;
create policy "order messages insert" on public.order_messages for insert with check (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_messages.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);

drop policy if exists "order verifications read" on public.order_verifications;
create policy "order verifications read" on public.order_verifications for select using (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_verifications.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or lower(coalesce(d.rider_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);
drop policy if exists "order verifications insert" on public.order_verifications;
create policy "order verifications insert" on public.order_verifications for insert with check (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_verifications.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or lower(coalesce(d.rider_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);

drop policy if exists "order notifications read" on public.order_notifications;
create policy "order notifications read" on public.order_notifications for select using (
  public.is_admin() or lower(order_notifications.recipient_email) = lower(coalesce(auth.jwt()->>'email',''))
);
drop policy if exists "order notifications insert" on public.order_notifications;
create policy "order notifications insert" on public.order_notifications for insert with check (
  public.is_admin()
  or exists (select 1 from public.deliveries d where d.id = order_notifications.order_id
    and (lower(coalesce(d.buyer_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
      or exists (select 1 from public.stores s where s.id = d.store_id and lower(s.owner_email) = lower(coalesce(auth.jwt()->>'email','')))))
);
drop policy if exists "order notifications update" on public.order_notifications;
create policy "order notifications update" on public.order_notifications for update using (
  public.is_admin() or lower(order_notifications.recipient_email) = lower(coalesce(auth.jwt()->>'email',''))
);

notify pgrst, 'reload schema';
