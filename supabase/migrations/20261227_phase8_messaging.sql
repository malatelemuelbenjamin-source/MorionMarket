-- ACTIVE (Phase 8.2.3): Supabase-only Phase 8 messaging, support, attachments and Realtime.
-- Replaces the Firebase Realtime Database + Storage design. Vercel + Supabase only.
-- Additive only. Does not touch or recreate Phase 1-7 tables or data.
-- Apply this whole file in Supabase -> SQL Editor -> Run (or supabase db push).
-- It is safe to run again: tables use if not exists and policies are dropped first.
-- Review docs/PHASE8_SUPABASE_MIGRATION.md before applying. Do not apply without owner approval.

/* ============================================================
   1) TABLES
   ============================================================ */

-- Customer <-> seller conversations. One row per store/customer/context (dedupe_key stops duplicates).
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id) on delete cascade,
  customer_email text not null,
  customer_name text not null default '',
  context_type text not null default 'store' check (context_type in ('store', 'product', 'order', 'storefront', 'other')),
  context_ref text not null default '',
  subject text not null default '',
  dedupe_key text not null default 'store',
  last_message_at timestamptz not null default now(),
  last_message_preview text not null default '',
  last_sender_email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, customer_email, dedupe_key)
);
create index if not exists conversations_customer_idx on public.conversations (customer_email, last_message_at desc);
create index if not exists conversations_store_idx on public.conversations (store_id, last_message_at desc);
create index if not exists conversations_last_idx on public.conversations (last_message_at desc);

-- Chat messages (1:1 conversation). delivered_at / read_at belong to the recipient of that row.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_email text not null,
  sender_role text not null default 'customer' check (sender_role in ('customer', 'seller', 'admin')),
  body text not null default '',
  message_type text not null default 'text' check (message_type in ('text', 'image', 'file', 'system')),
  client_id text not null default '',
  attachment_path text not null default '',
  attachment_name text not null default '',
  attachment_type text not null default '',
  attachment_size integer not null default 0,
  delivered_at timestamptz,
  read_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint messages_body_len check (char_length(body) <= 4000)
);
create unique index if not exists messages_client_dedupe on public.messages (conversation_id, sender_email, client_id) where client_id <> '';
create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index if not exists messages_sender_idx on public.messages (sender_email, created_at desc);
create index if not exists messages_unread_idx on public.messages (conversation_id) where read_at is null;

-- Customer support tickets.
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('SUP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  customer_email text not null,
  customer_name text not null default '',
  category text not null default 'other' check (category in ('order', 'payment', 'account', 'seller', 'technical', 'safety', 'other')),
  subject text not null,
  description text not null default '',
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_to text not null default '',
  related_order_id text,
  related_store_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint support_subject_len check (char_length(subject) between 3 and 160),
  constraint support_description_len check (char_length(description) between 1 and 4000)
);
create index if not exists support_tickets_customer_idx on public.support_tickets (customer_email, updated_at desc);
create index if not exists support_tickets_status_idx on public.support_tickets (status, updated_at desc);

-- Support ticket conversation (customer <-> admin). Admins can add internal notes (hidden from the customer).
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  sender_email text not null,
  sender_role text not null default 'customer' check (sender_role in ('customer', 'admin')),
  body text not null default '',
  is_internal boolean not null default false,
  client_id text not null default '',
  attachment_path text not null default '',
  attachment_name text not null default '',
  attachment_type text not null default '',
  attachment_size integer not null default 0,
  read_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint support_messages_body_len check (char_length(body) <= 4000)
);
create unique index if not exists support_messages_client_dedupe on public.support_messages (ticket_id, sender_email, client_id) where client_id <> '';
create index if not exists support_messages_ticket_idx on public.support_messages (ticket_id, created_at);

-- Reported conversations / messages (reviewed by the admin).
create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_email text not null,
  conversation_id uuid references public.conversations (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  admin_note text not null default '',
  resolved_by text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists message_reports_status_idx on public.message_reports (status, created_at desc);

-- In-app communication notifications (messages, support replies, ticket status). Bell + browser notifications read this.
create table if not exists public.communication_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_email text not null,
  kind text not null default 'message' check (kind in ('message', 'support_ticket', 'support_reply', 'ticket_status')),
  title text not null,
  body text not null default '',
  ref_type text not null default '',
  ref_id text not null default '',
  dedupe_key text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists comm_notifications_dedupe on public.communication_notifications (recipient_email, dedupe_key) where dedupe_key <> '';
create index if not exists comm_notifications_recipient_idx on public.communication_notifications (recipient_email, read, created_at desc);

-- Audit log for administrative communication actions.
create table if not exists public.comm_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_email text not null default '',
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists comm_audit_created_idx on public.comm_audit_logs (created_at desc);

/* ============================================================
   2) HELPER FUNCTIONS (server-side access checks, never trust the client)
   ============================================================ */

create or replace function public.conv_is_member(p_conv uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversations c
    left join public.stores s on s.id = c.store_id
    where c.id = p_conv
      and (
        lower(c.customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        or lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
        or public.is_admin()
      )
  );
$$;

create or replace function public.ticket_access(p_ticket uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.support_tickets t
    where t.id = p_ticket
      and (
        lower(t.customer_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        or public.is_admin()
      )
  );
$$;

-- Attachment path check: conv/<conversation uuid>/<file> or support/<ticket uuid>/<file>.
create or replace function public.chat_attachment_allowed(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  parts text[];
begin
  -- storage.foldername returns the folder segments only (the file name is not included).
  parts := storage.foldername(coalesce(p_name, ''));
  if array_length(parts, 1) is null or array_length(parts, 1) < 2 then
    return false;
  end if;
  if parts[1] = 'conv' then
    begin
      return public.conv_is_member(parts[2]::uuid);
    exception when others then
      return false;
    end;
  elsif parts[1] = 'support' then
    begin
      return public.ticket_access(parts[2]::uuid);
    end;
  end if;
  return false;
end;
$$;

/* ============================================================
   3) CONVERSATION RPC (dedupe-safe start)
   ============================================================ */

create or replace function public.comm_start_conversation(
  p_store text,
  p_context_type text default 'store',
  p_context_ref text default '',
  p_subject text default '',
  p_customer_name text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_owner text;
  v_ctx text := coalesce(nullif(btrim(p_context_type), ''), 'store');
  v_ref text := left(btrim(coalesce(p_context_ref, '')), 160);
  v_key text;
  v_conv public.conversations;
begin
  if v_email = '' then
    raise exception 'Sign in to start a conversation.';
  end if;
  if v_ctx not in ('store', 'product', 'order', 'storefront', 'other') then
    v_ctx := 'other';
  end if;
  select lower(coalesce(owner_email, '')) into v_owner from public.stores where id = p_store;
  if v_owner is null or v_owner = '' then
    raise exception 'Store not found.';
  end if;
  if v_owner = v_email then
    raise exception 'You cannot start a conversation with your own store.';
  end if;
  v_key := case when v_ctx in ('store', 'storefront') then 'store' else v_ctx || ':' || v_ref end;

  insert into public.conversations (store_id, customer_email, customer_name, context_type, context_ref, subject, dedupe_key)
  values (p_store, v_email, left(btrim(coalesce(p_customer_name, '')), 120), v_ctx, v_ref, left(btrim(coalesce(p_subject, '')), 160), v_key)
  on conflict (store_id, customer_email, dedupe_key) do update
    set customer_name = case when excluded.customer_name <> '' then excluded.customer_name else conversations.customer_name end,
        subject = case when conversations.subject = '' and excluded.subject <> '' then excluded.subject else conversations.subject end
  returning * into v_conv;

  return to_jsonb(v_conv);
end;
$$;

/* ============================================================
   4) MESSAGE VALIDATION + NOTIFICATIONS (triggers run server-side)
   ============================================================ */

create or replace function public.messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_c public.conversations;
  v_owner text;
  v_recent_min int;
  v_recent_10s int;
begin
  select * into v_c from public.conversations where id = new.conversation_id;
  if not found then
    raise exception 'Conversation not found.';
  end if;
  select lower(coalesce(owner_email, '')) into v_owner from public.stores where id = v_c.store_id;

  new.body := btrim(coalesce(new.body, ''));
  if char_length(new.body) > 4000 then
    raise exception 'Message is too long (max 4000 characters).';
  end if;

  if coalesce(new.attachment_path, '') <> '' then
    if new.attachment_path not like 'conv/' || v_c.id::text || '/%' then
      raise exception 'Invalid attachment path.';
    end if;
    if new.attachment_size < 0 or new.attachment_size > 4194304 then
      raise exception 'Attachment is too large (max 4 MB).';
    end if;
    if new.attachment_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain') then
      raise exception 'Attachment type not allowed.';
    end if;
    new.attachment_name := left(regexp_replace(coalesce(nullif(new.attachment_name, ''), 'file'), '[\\/:*?"<>|]', '_', 'g'), 160);
  else
    new.attachment_name := '';
    new.attachment_type := '';
    new.attachment_size := 0;
  end if;

  if new.body = '' and coalesce(new.attachment_path, '') = '' then
    raise exception 'Message cannot be empty.';
  end if;

  if coalesce(auth.role(), '') = 'service_role' then
    new.sender_email := lower(coalesce(nullif(new.sender_email, ''), v_owner, v_c.customer_email));
  else
    if v_me = '' then
      raise exception 'Sign in to send messages.';
    end if;
    if v_me <> lower(v_c.customer_email) and v_me <> v_owner and not public.is_admin() then
      raise exception 'You are not a member of this conversation.';
    end if;
    new.sender_email := v_me;
  end if;

  new.sender_role := case
    when new.sender_email = v_owner then 'seller'
    when new.sender_email = lower(v_c.customer_email) then 'customer'
    else 'admin'
  end;

  new.message_type := case
    when coalesce(new.attachment_path, '') = '' then 'text'
    when new.attachment_type like 'image/%' then 'image'
    else 'file'
  end;

  new.delivered_at := null;
  new.read_at := null;
  new.deleted_at := null;
  new.created_at := now();
  new.client_id := left(coalesce(new.client_id, ''), 80);

  if coalesce(auth.role(), '') <> 'service_role' then
    select count(*) into v_recent_min from public.messages
      where sender_email = new.sender_email and created_at > now() - interval '60 seconds';
    if v_recent_min >= 30 then
      raise exception 'You are sending messages too fast. Please wait a minute.';
    end if;
    select count(*) into v_recent_10s from public.messages
      where sender_email = new.sender_email and created_at > now() - interval '10 seconds';
    if v_recent_10s >= 8 then
      raise exception 'Slow down a little and try again in a few seconds.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c public.conversations;
  v_owner text;
  v_store_name text;
  v_recipient text;
  v_title text;
  v_preview text;
begin
  select * into v_c from public.conversations where id = new.conversation_id;
  if not found then return new; end if;
  select lower(coalesce(owner_email, '')), coalesce(name, 'Store') into v_owner, v_store_name
    from public.stores where id = v_c.store_id;

  v_preview := left(case when new.body <> '' then new.body else '[Attachment] ' || new.attachment_name end, 160);

  update public.conversations
    set last_message_at = new.created_at,
        last_message_preview = v_preview,
        last_sender_email = new.sender_email,
        updated_at = now()
    where id = v_c.id;

  if new.sender_role = 'customer' then
    v_recipient := v_owner;
    v_title := 'New message from ' || coalesce(nullif(v_c.customer_name, ''), v_c.customer_email);
  elsif new.sender_role = 'seller' then
    v_recipient := lower(v_c.customer_email);
    v_title := 'New message from ' || v_store_name;
  else
    v_recipient := lower(v_c.customer_email);
    v_title := 'New message from MorionMarket admin';
  end if;

  if v_recipient is not null and v_recipient <> '' and v_recipient <> new.sender_email then
    insert into public.communication_notifications (recipient_email, kind, title, body, ref_type, ref_id, dedupe_key)
    values (v_recipient, 'message', v_title, v_preview, 'conversation', v_c.id::text, 'msg:' || new.id::text)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

/* ============================================================
   5) SUPPORT TICKET RPC + TRIGGERS
   ============================================================ */

create or replace function public.support_create_ticket(
  p_category text,
  p_subject text,
  p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_name text := '';
  v_cat text := coalesce(nullif(btrim(p_category), ''), 'other');
  v_subject text := btrim(coalesce(p_subject, ''));
  v_desc text := btrim(coalesce(p_description, ''));
  v_ticket public.support_tickets;
  v_recent int;
begin
  if v_email = '' then
    raise exception 'Sign in to create a support request.';
  end if;
  if v_cat not in ('order', 'payment', 'account', 'seller', 'technical', 'safety', 'other') then
    v_cat := 'other';
  end if;
  if char_length(v_subject) < 3 or char_length(v_subject) > 160 then
    raise exception 'Subject must be 3 to 160 characters.';
  end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 4000 then
    raise exception 'Description must be 1 to 4000 characters.';
  end if;
  select left(coalesce(nullif(btrim(name), ''), ''), 120) into v_name from public.profiles where lower(email) = v_email limit 1;
  if v_name is null then v_name := ''; end if;

  select count(*) into v_recent from public.support_tickets
    where customer_email = v_email and created_at > now() - interval '24 hours';
  if v_recent >= 20 then
    raise exception 'You reached the daily limit for new support tickets. Please add to an existing ticket.';
  end if;

  insert into public.support_tickets (customer_email, customer_name, category, subject, description)
  values (v_email, v_name, v_cat, v_subject, v_desc)
  returning * into v_ticket;

  insert into public.support_messages (ticket_id, sender_email, body, client_id)
  values (v_ticket.id, v_email, v_desc, 'first_' || v_ticket.id::text);

  insert into public.comm_audit_logs (actor_email, action, target_type, target_id, details)
  values (v_email, 'ticket_created', 'support_ticket', v_ticket.id::text, jsonb_build_object('ref', v_ticket.ref, 'category', v_cat));

  return to_jsonb(v_ticket);
end;
$$;

-- ADMIN SOURCE (single source for every admin check in this migration)
-- ============================================================
--   2b) ADMIN TABLE (single source for the two authorized accounts)
-- ============================================================
-- Only the two authorized accounts are present. Adding or removing an admin
-- is a separate owner-approved change.
create table if not exists public.admin_users (
  email text primary key
);

-- Read-only boolean: callers never get row access to the list itself.
create or replace function public.is_admin_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where lower(email) = lower(coalesce(p_email, ''))
  );
$$;

-- Keep the two accounts in sync with the rest of the platform.
-- Both emails already exist on the live instance; do not add new accounts here.
insert into public.admin_users (email)
values ('lemuelbenjamin.malate@gmail.com'), ('lemuebenjamin.malate@gmail.com')
on conflict (email) do nothing;

/* ============================================================
   2c) SUPPORT MESSAGE TRIGGER
   ============================================================ */

create or replace function public.support_messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_admin boolean := public.is_admin();
  v_t public.support_tickets;
  v_recent_min int;
  v_recent_10s int;
begin
  select * into v_t from public.support_tickets where id = new.ticket_id;
  if not found then
    raise exception 'Support ticket not found.';
  end if;

  -- An internal note or an admin sender must not pass through a trusted role
  -- check here. Service-role inserts stay off until the identity path is fixed
  -- and tested in a separate test project.
  if coalesce(auth.role(), '') = 'service_role' then
    -- Service-role support inserts are disabled. An internal note or an admin
    -- sender must not pass through a trusted role check here.
    -- Add a service-role path only after public.is_admin_email(email) exists and
    -- the owner approves it in a test project.
    raise exception 'Service-role support message inserts are disabled.';
  else
    if v_me = '' then
      raise exception 'Sign in to reply.';
    end if;
    if not v_admin and v_me <> lower(v_t.customer_email) then
      raise exception 'You cannot access this support ticket.';
    end if;
    new.sender_email := v_me;
    if not v_admin then
      new.is_internal := false;
    end if;
    if v_t.status = 'closed' and not v_admin then
      raise exception 'This ticket is closed. Please create a new support request.';
    end if;
  end if;
  -- The role is recomputed from the authenticated identity, never trusted from
  -- the request body. A service_role insert cannot reach this line.
  new.sender_role := case when public.is_admin() then 'admin' else 'customer' end;

  if coalesce(new.is_internal, false) then
    -- First gate: the caller must be an admin by the live is_admin() predicate.
    if not public.is_admin() then
      raise exception 'Only admins can add internal notes.';
    end if;
    -- Second gate: the sender must be a row in admin_users. This is what stops
    -- a stale is_admin() cache, a token with an admin claim, or a role change
    -- from letting a non-member write an internal note.
    if not public.is_admin_email(new.sender_email) then
      raise exception 'Only admins can add internal notes.';
    end if;
  end if;
  if coalesce(new.is_internal, false) and (coalesce(new.attachment_path, '') <> '' or coalesce(new.attachment_name, '') <> '') then
    raise exception 'Internal notes cannot include attachments.';
  end if;

  new.body := btrim(coalesce(new.body, ''));
  if char_length(new.body) > 4000 then
    raise exception 'Message is too long (max 4000 characters).';
  end if;

  if coalesce(new.attachment_path, '') <> '' then
    if new.attachment_path not like 'support/' || v_t.id::text || '/%' then
      raise exception 'Invalid attachment path.';
    end if;
    if new.attachment_size < 0 or new.attachment_size > 4194304 then
      raise exception 'Attachment is too large (max 4 MB).';
    end if;
    if new.attachment_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain') then
      raise exception 'Attachment type not allowed.';
    end if;
    new.attachment_name := left(regexp_replace(coalesce(nullif(new.attachment_name, ''), 'file'), '[\\/:*?"<>|]', '_', 'g'), 160);
  else
    new.attachment_name := '';
    new.attachment_type := '';
    new.attachment_size := 0;
  end if;

  if new.body = '' and coalesce(new.attachment_path, '') = '' then
    raise exception 'Message cannot be empty.';
  end if;

  new.read_at := null;
  new.deleted_at := null;
  new.created_at := now();
  new.client_id := left(coalesce(new.client_id, ''), 80);

  if coalesce(auth.role(), '') <> 'service_role' then
    select count(*) into v_recent_min from public.support_messages
      where sender_email = new.sender_email and created_at > now() - interval '60 seconds';
    if v_recent_min >= 30 then
      raise exception 'You are sending messages too fast. Please wait a minute.';
    end if;
    select count(*) into v_recent_10s from public.support_messages
      where sender_email = new.sender_email and created_at > now() - interval '10 seconds';
    if v_recent_10s >= 8 then
      raise exception 'Slow down a little and try again in a few seconds.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.support_messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t public.support_tickets;
  v_preview text;
  v_admin_email text;
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_reopen boolean := false;
begin
  select * into v_t from public.support_tickets where id = new.ticket_id;
  if not found then return new; end if;

  v_preview := left(case when new.is_internal then 'Internal note added' when new.body <> '' then new.body else '[Attachment] ' || new.attachment_name end, 160);

  -- Mark the other side's messages as read when someone replies.
  if new.sender_role = 'admin' and not new.is_internal then
    update public.support_messages set read_at = now()
      where ticket_id = v_t.id and sender_role = 'customer' and read_at is null;
  elsif new.sender_role = 'customer' then
    update public.support_messages set read_at = now()
      where ticket_id = v_t.id and sender_role = 'admin' and read_at is null;
  end if;

  update public.support_tickets set updated_at = now() where id = v_t.id;

  if new.sender_role = 'customer' then
    for v_admin_email in select email from public.admin_users loop
      insert into public.communication_notifications (recipient_email, kind, title, body, ref_type, ref_id, dedupe_key)
      values (v_admin_email, 'support_reply', 'Support ' || v_t.ref || ': ' || v_t.subject,
              coalesce(nullif(v_t.customer_name, ''), lower(v_t.customer_email)) || ': ' || v_preview,
              'support_ticket', v_t.id::text, 'smsg:' || new.id::text || ':' || v_admin_email)
      on conflict do nothing;
    end loop;
    if v_t.status in ('waiting_customer', 'resolved') then
      v_reopen := true;
      perform set_config('mm.suppress_ticket_notify', '1', true);
      update public.support_tickets set status = 'in_progress' where id = v_t.id;
      perform set_config('mm.suppress_ticket_notify', '', true);
    end if;
  elsif new.sender_role = 'admin' and not new.is_internal then
    if lower(v_t.customer_email) <> new.sender_email then
      insert into public.communication_notifications (recipient_email, kind, title, body, ref_type, ref_id, dedupe_key)
      values (lower(v_t.customer_email), 'support_reply', 'Support update on ' || v_t.ref,
              v_preview, 'support_ticket', v_t.id::text, 'smsg:' || new.id::text)
      on conflict do nothing;
    end if;
    if v_t.status in ('open', 'resolved', 'closed') then
      perform set_config('mm.suppress_ticket_notify', '1', true);
      update public.support_tickets set status = 'in_progress' where id = v_t.id;
      perform set_config('mm.suppress_ticket_notify', '', true);
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.support_messages_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Only body/read_at/deleted_at/attachment fields can change. The internal
  -- flag, sender, created_at, ticket link and client id are immutable.
  if new.is_internal is distinct from old.is_internal then
    raise exception 'The internal flag cannot be changed by an update.';
  end if;
  if lower(new.sender_email) is distinct from lower(old.sender_email) then
    raise exception 'The sender cannot be changed by an update.';
  end if;
  if new.ticket_id <> old.ticket_id or new.client_id <> old.client_id then
    raise exception 'The ticket or client id cannot be changed by an update.';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'The created_at cannot be changed by an update.';
  end if;
  return new;
end;
$$;

create or replace function public.support_tickets_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Guard first: assignment must point at an account that is in admin_users.
  -- This also stops a non-admin from assigning a ticket to an admin by editing
  -- the row directly (the update policy is admin-only anyway).
  if new.assigned_to is distinct from old.assigned_to then
    new.assigned_to := lower(btrim(coalesce(new.assigned_to, '')));
    if new.assigned_to <> '' and not exists (
      select 1 from public.admin_users where lower(email) = lower(new.assigned_to)
    ) then
      raise exception 'Support tickets can only be assigned to an admin account.';
    end if;
  end if;

  -- Immutable fields (only status, priority, assigned_to and updated_at can change).
  new.customer_email := old.customer_email;
  new.customer_name := old.customer_name;
  new.ref := old.ref;
  new.category := old.category;
  new.subject := old.subject;
  new.description := old.description;
  new.created_at := old.created_at;
  new.updated_at := now();

  if new.status is distinct from old.status then
    new.closed_at := case when new.status in ('resolved', 'closed') then now() else null end;
  else
    new.closed_at := old.closed_at;
  end if;
  return new;
end;
$$;

create or replace function public.support_tickets_after_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_silent boolean := coalesce(current_setting('mm.suppress_ticket_notify', true), '') = '1';
begin
  if new.status is distinct from old.status then
    insert into public.comm_audit_logs (actor_email, action, target_type, target_id, details)
    values (v_actor, 'ticket_status', 'support_ticket', new.id::text,
            jsonb_build_object('ref', new.ref, 'from', old.status, 'to', new.status));
    if not v_silent and v_actor <> '' and lower(new.customer_email) <> v_actor then
      insert into public.communication_notifications (recipient_email, kind, title, body, ref_type, ref_id, dedupe_key)
      values (lower(new.customer_email), 'ticket_status', 'Support ticket ' || new.ref || ' updated',
              'Status: ' || replace(new.status, '_', ' '), 'support_ticket', new.id::text, '')
      on conflict do nothing;
    end if;
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.comm_audit_logs (actor_email, action, target_type, target_id, details)
    values (v_actor, 'ticket_assign', 'support_ticket', new.id::text,
            jsonb_build_object('ref', new.ref, 'from', old.assigned_to, 'to', new.assigned_to));
  end if;
  if new.priority is distinct from old.priority then
    insert into public.comm_audit_logs (actor_email, action, target_type, target_id, details)
    values (v_actor, 'ticket_priority', 'support_ticket', new.id::text,
            jsonb_build_object('ref', new.ref, 'from', old.priority, 'to', new.priority));
  end if;
  return new;
end;
$$;

/* ============================================================
   6) MEMBER RPCs (mark delivered / read, delete own message, report, admin actions)
   ============================================================ */

create or replace function public.comm_rpc_mark_delivered(p_conversation uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_count int;
begin
  if v_me = '' or not public.conv_is_member(p_conversation) then
    raise exception 'Not allowed.';
  end if;
  update public.messages
    set delivered_at = now()
    where conversation_id = p_conversation and delivered_at is null and lower(sender_email) <> v_me;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.comm_rpc_mark_read(p_conversation uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_count int;
begin
  if v_me = '' or not public.conv_is_member(p_conversation) then
    raise exception 'Not allowed.';
  end if;
  update public.messages
    set read_at = now(), delivered_at = coalesce(delivered_at, now())
    where conversation_id = p_conversation and read_at is null and lower(sender_email) <> v_me;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    update public.communication_notifications
      set read = true
      where lower(recipient_email) = v_me and ref_type = 'conversation' and ref_id = p_conversation::text and read = false;
  end if;
  return v_count;
end;
$$;

create or replace function public.comm_rpc_delete_message(p_message uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_m public.messages;
begin
  select * into v_m from public.messages where id = p_message;
  if not found then return false; end if;
  if v_me = '' then raise exception 'Sign in first.'; end if;
  if v_me <> lower(v_m.sender_email) and not public.is_admin() then
    raise exception 'You can only delete your own messages.';
  end if;
  update public.messages
    set body = '', attachment_path = '', attachment_name = '', attachment_type = '', attachment_size = 0,
        message_type = 'text', deleted_at = now()
    where id = p_message;
  if public.is_admin() and v_me <> lower(v_m.sender_email) then
    insert into public.comm_audit_logs (actor_email, action, target_type, target_id, details)
    values (v_me, 'delete_message', 'message', v_m.id::text, jsonb_build_object('conversation_id', v_m.conversation_id::text));
  end if;
  return true;
end;
$$;

create or replace function public.comm_rpc_report_conversation(
  p_conversation uuid,
  p_message uuid default null,
  p_reason text default 'other',
  p_details text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_reason text := left(btrim(coalesce(p_reason, 'other')), 80);
  v_details text := left(btrim(coalesce(p_details, '')), 1000);
  v_recent int;
  v_row public.message_reports;
begin
  if v_me = '' then raise exception 'Sign in to report a conversation.'; end if;
  if not public.conv_is_member(p_conversation) then raise exception 'Not allowed.'; end if;
  if p_message is not null and not exists (select 1 from public.messages m where m.id = p_message and m.conversation_id = p_conversation) then
    raise exception 'Message not found in this conversation.';
  end if;
  if v_reason = '' then v_reason := 'other'; end if;
  select count(*) into v_recent from public.message_reports
    where reporter_email = v_me and created_at > now() - interval '24 hours';
  if v_recent >= 10 then raise exception 'You reached the daily report limit.'; end if;
  insert into public.message_reports (reporter_email, conversation_id, message_id, reason, details)
  values (v_me, p_conversation, p_message, v_reason, v_details)
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.comm_admin_resolve_report(
  p_report uuid,
  p_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_status text := coalesce(nullif(btrim(p_status), ''), 'resolved');
  v_row public.message_reports;
begin
  if not public.is_admin() then raise exception 'Owner access only.'; end if;
  if v_status not in ('open', 'reviewing', 'resolved', 'dismissed') then raise exception 'Invalid report status.'; end if;
  update public.message_reports
    set status = v_status,
        admin_note = left(btrim(coalesce(p_note, '')), 1000),
        resolved_by = case when v_status in ('resolved', 'dismissed') then v_me else '' end,
        resolved_at = case when v_status in ('resolved', 'dismissed') then now() else null end
    where id = p_report
    returning * into v_row;
  if not found then raise exception 'Report not found.'; end if;
  insert into public.comm_audit_logs (actor_email, action, target_type, target_id, details)
  values (v_me, 'report_' || v_status, 'message_report', v_row.id::text,
          jsonb_build_object('conversation_id', coalesce(v_row.conversation_id::text, ''), 'note', v_row.admin_note));
  return to_jsonb(v_row);
end;
$$;

create or replace function public.support_rpc_update_ticket(
  p_ticket uuid,
  p_status text default null,
  p_priority text default null,
  p_assigned_to text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.support_tickets;
begin
  if not public.is_admin() then raise exception 'Owner access only.'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed') then
    raise exception 'Invalid ticket status.';
  end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Invalid priority.';
  end if;
  update public.support_tickets
    set status = coalesce(p_status, status),
        priority = coalesce(p_priority, priority),
        assigned_to = coalesce(p_assigned_to, assigned_to)
    where id = p_ticket
    returning * into v_row;
  if not found then raise exception 'Ticket not found.'; end if;
  return to_jsonb(v_row);
end;
$$;

-- Attach one uploaded file to the first message of the caller's own support ticket.
-- The upload goes through /api/chat/attachment-upload after the ticket row exists.
create or replace function public.support_rpc_attach_first_message(
  p_ticket uuid,
  p_path text,
  p_name text default '',
  p_type text default '',
  p_size integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_t public.support_tickets;
  v_msg public.support_messages;
begin
  if v_me = '' then raise exception 'Sign in first.'; end if;
  select * into v_t from public.support_tickets where id = p_ticket;
  if not found then raise exception 'Support ticket not found.'; end if;
  if v_me <> lower(v_t.customer_email) then raise exception 'You can only attach to your own support request.'; end if;
  select * into v_msg from public.support_messages
    where ticket_id = p_ticket and lower(sender_email) = v_me and client_id = 'first_' || p_ticket::text
    order by created_at limit 1;
  if not found then raise exception 'First support message not found.'; end if;
  if coalesce(v_msg.attachment_path, '') <> '' then raise exception 'This message already has an attachment.'; end if;
  if coalesce(p_path, '') = '' or p_path not like 'support/' || p_ticket::text || '/' || v_me || '/%' then
    raise exception 'Invalid attachment path.';
  end if;
  if p_size < 0 or p_size > 4194304 then raise exception 'Attachment is too large (max 4 MB).'; end if;
  if coalesce(p_type, '') not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain') then
    raise exception 'Attachment type not allowed.';
  end if;
  update public.support_messages
    set attachment_path = p_path,
        attachment_name = left(regexp_replace(coalesce(nullif(p_name, ''), 'file'), '[\\/:*?"<>|]', '_', 'g'), 160),
        attachment_type = p_type,
        attachment_size = p_size
    where id = v_msg.id
    returning * into v_msg;
  return to_jsonb(v_msg);
end;
$$;

/* ============================================================
   7) TRIGGERS
   ============================================================ */

drop trigger if exists messages_before_insert_trg on public.messages;
create trigger messages_before_insert_trg before insert on public.messages
  for each row execute function public.messages_before_insert();
drop trigger if exists messages_after_insert_trg on public.messages;
create trigger messages_after_insert_trg after insert on public.messages
  for each row execute function public.messages_after_insert();

drop trigger if exists support_messages_before_update_trg on public.support_messages;
create trigger support_messages_before_update_trg before update on public.support_messages
  for each row execute function public.support_messages_before_update();

drop trigger if exists support_messages_before_insert_trg on public.support_messages;
create trigger support_messages_before_insert_trg before insert on public.support_messages
  for each row execute function public.support_messages_before_insert();
drop trigger if exists support_messages_after_insert_trg on public.support_messages;
create trigger support_messages_after_insert_trg after insert on public.support_messages
  for each row execute function public.support_messages_after_insert();

drop trigger if exists support_tickets_before_update_trg on public.support_tickets;
create trigger support_tickets_before_update_trg before update on public.support_tickets
  for each row execute function public.support_tickets_before_update();
drop trigger if exists support_tickets_after_update_trg on public.support_tickets;
create trigger support_tickets_after_update_trg after update on public.support_tickets
  for each row execute function public.support_tickets_after_update();

-- Full row images keep Realtime UPDATE/DELETE events complete for RLS checks.
alter table public.conversations replica identity full;
alter table public.messages replica identity full;
alter table public.support_tickets replica identity full;
alter table public.support_messages replica identity full;
alter table public.message_reports replica identity full;
alter table public.communication_notifications replica identity full;
alter table public.comm_audit_logs replica identity full;

/* ============================================================
   8) ROW LEVEL SECURITY
   ============================================================ */

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
alter table public.message_reports enable row level security;
alter table public.communication_notifications enable row level security;
alter table public.comm_audit_logs enable row level security;

-- conversations: members (customer, store owner) and admin can read. Writes only through RPC / triggers.
drop policy if exists "conversations member read" on public.conversations;
create policy "conversations member read" on public.conversations for select using (public.conv_is_member(id));

-- messages: members and admin can read; sender must be the signed-in member. No client update/delete (RPC only).
drop policy if exists "messages member read" on public.messages;
create policy "messages member read" on public.messages for select using (public.conv_is_member(conversation_id));
drop policy if exists "messages member insert" on public.messages;
create policy "messages member insert" on public.messages for insert with check (
  public.conv_is_member(conversation_id)
  and lower(sender_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

-- support_tickets: customer sees own; admin sees all. Create through RPC; admin updates status/priority/assignee.
drop policy if exists "support tickets read" on public.support_tickets;
create policy "support tickets read" on public.support_tickets for select using (
  lower(customer_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);
drop policy if exists "support tickets admin update" on public.support_tickets;
create policy "support tickets admin update" on public.support_tickets for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "support tickets admin delete" on public.support_tickets;
create policy "support tickets admin delete" on public.support_tickets for delete using (public.is_admin());

-- support_messages: admin sees all; customer sees own ticket but never internal notes.
drop policy if exists "support messages read" on public.support_messages;
create policy "support messages read" on public.support_messages for select using (
  public.ticket_access(ticket_id) and (public.is_admin() or not is_internal)
);
drop policy if exists "support messages insert" on public.support_messages;
create policy "support messages insert" on public.support_messages for insert with check (
  public.ticket_access(ticket_id)
  and lower(sender_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);
drop policy if exists "support messages admin update" on public.support_messages;
create policy "support messages admin update" on public.support_messages for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "support messages admin delete" on public.support_messages;
create policy "support messages admin delete" on public.support_messages for delete using (public.is_admin());

-- support_messages: no customer update/delete policy. Rows are never edited by
-- customers; a correction must be a new message (or an admin edit).

-- message_reports: reporter sees own, admin sees all; created through RPC; admin resolves.
drop policy if exists "message reports read" on public.message_reports;
create policy "message reports read" on public.message_reports for select using (
  lower(reporter_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);
drop policy if exists "message reports admin update" on public.message_reports;
create policy "message reports admin update" on public.message_reports for update using (public.is_admin()) with check (public.is_admin());

-- communication_notifications: recipient reads/marks own; admin sees all for monitoring.
drop policy if exists "communication notifications read" on public.communication_notifications;
create policy "communication notifications read" on public.communication_notifications for select using (
  lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);
drop policy if exists "communication notifications update" on public.communication_notifications;
create policy "communication notifications update" on public.communication_notifications for update using (
  lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
) with check (
  lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);
drop policy if exists "communication notifications delete" on public.communication_notifications;
create policy "communication notifications delete" on public.communication_notifications for delete using (
  lower(recipient_email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin()
);

-- comm_audit_logs: admin only.

-- message_reports retention: there is deliberately no client delete policy and
-- no RPC that deletes a report. Moderation history is resolved (status + admin
-- note + resolved_by/resolved_at), never deleted. A purge may only run with the
-- service role, after an owner-approved retention window, and must archive
-- first. This is the safety property tested by the RLS/security contract tests.
drop policy if exists "comm audit admin read" on public.comm_audit_logs;
create policy "comm audit admin read" on public.comm_audit_logs for select using (public.is_admin());
drop policy if exists "comm audit admin insert" on public.comm_audit_logs;
create policy "comm audit admin insert" on public.comm_audit_logs for insert with check (public.is_admin());

/* ============================================================
   9) PRIVATE ATTACHMENT STORAGE (4 MB limit, safe file types, server-only writes)
   ------------------------------------------------------------
   Uploads, signed URLs and deletes go through /api/chat/attachment-* on the server.
   The server verifies the Supabase session, conversation/ticket membership and the
   real file signature before it uses the service role. No browser insert, update
   or delete policy exists for this bucket. Members can read only their own files.
   ============================================================ */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-attachments', 'chat-attachments', false, 4194304,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat attachments upload" on storage.objects;
drop policy if exists "chat attachments delete" on storage.objects;
drop policy if exists "chat attachments update" on storage.objects;
drop policy if exists "chat attachments read" on storage.objects;
create policy "chat attachments read" on storage.objects for select to authenticated using (
  bucket_id = 'chat-attachments' and public.chat_attachment_allowed(name)
);

/* ============================================================
   10) FUNCTION PERMISSIONS
   ============================================================ */

revoke all on function public.conv_is_member(uuid) from public, anon;
revoke all on function public.ticket_access(uuid) from public, anon;
revoke all on function public.is_admin_email(text) from public, anon;
revoke all on function public.chat_attachment_allowed(text) from public, anon;
revoke all on function public.comm_start_conversation(text, text, text, text, text) from public, anon;
revoke all on function public.support_create_ticket(text, text, text) from public, anon;
revoke all on function public.comm_rpc_mark_delivered(uuid) from public, anon;
revoke all on function public.comm_rpc_mark_read(uuid) from public, anon;
revoke all on function public.comm_rpc_delete_message(uuid) from public, anon;
revoke all on function public.comm_rpc_report_conversation(uuid, uuid, text, text) from public, anon;
revoke all on function public.comm_admin_resolve_report(uuid, text, text) from public, anon;
revoke all on function public.support_rpc_update_ticket(uuid, text, text, text) from public, anon;

grant execute on function public.conv_is_member(uuid) to authenticated, service_role;
grant execute on function public.ticket_access(uuid) to authenticated, service_role;
grant execute on function public.is_admin_email(text) to authenticated, service_role;
grant execute on function public.chat_attachment_allowed(text) to authenticated, service_role;
grant execute on function public.comm_start_conversation(text, text, text, text, text) to authenticated, service_role;
grant execute on function public.support_create_ticket(text, text, text) to authenticated, service_role;
grant execute on function public.comm_rpc_mark_delivered(uuid) to authenticated, service_role;
grant execute on function public.comm_rpc_mark_read(uuid) to authenticated, service_role;
grant execute on function public.comm_rpc_delete_message(uuid) to authenticated, service_role;
grant execute on function public.comm_rpc_report_conversation(uuid, uuid, text, text) to authenticated, service_role;
grant execute on function public.comm_admin_resolve_report(uuid, text, text) to authenticated, service_role;
grant execute on function public.support_rpc_update_ticket(uuid, text, text, text) to authenticated, service_role;
revoke all on function public.support_rpc_attach_first_message(uuid, text, text, text, integer) from public, anon;
grant execute on function public.support_rpc_attach_first_message(uuid, text, text, text, integer) to authenticated, service_role;

-- admin_users: table privileges. authenticated/service_role may only call the
-- SECURITY DEFINER helper is_admin_email(); direct table access is not granted.
-- The two accounts are inserted above with table-owner privileges (the running
-- role is the migration owner), not through any client grant.
revoke all on public.admin_users from public;
revoke all on public.admin_users from anon;
revoke all on public.admin_users from authenticated;
revoke all on public.admin_users from service_role;

-- Trigger functions are not callable directly by clients.
revoke all on function public.messages_before_insert() from public, anon, authenticated;
revoke all on function public.support_messages_before_update() from public, anon, authenticated;
revoke all on function public.messages_after_insert() from public, anon, authenticated;
revoke all on function public.support_messages_before_insert() from public, anon, authenticated;
revoke all on function public.support_messages_after_insert() from public, anon, authenticated;
revoke all on function public.support_tickets_before_update() from public, anon, authenticated;
revoke all on function public.support_tickets_after_update() from public, anon, authenticated;

/* ============================================================
   11) REALTIME (Postgres Changes + private Broadcast/Presence channels)
   ------------------------------------------------------------
   - Table changes use Postgres Changes and respect the table RLS policies above.
   - Typing and presence use private channels named conv:<uuid> and support:<uuid>.
   - realtime.messages policies restrict receive (select) and send (insert) to
     conversation members, ticket owners and admins (chat_channel_allowed).
   ============================================================ */

create or replace function public.chat_channel_allowed(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  parts text[];
  v_id uuid;
begin
  if p_topic is null then return false; end if;
  parts := string_to_array(p_topic, ':');
  if array_length(parts, 1) is null or array_length(parts, 1) <> 2 then return false; end if;
  begin
    v_id := parts[2]::uuid;
  exception when others then
    return false;
  end;
  if parts[1] = 'conv' then return public.conv_is_member(v_id); end if;
  if parts[1] = 'support' then return public.ticket_access(v_id); end if;
  return false;
end;
$$;

revoke all on function public.chat_channel_allowed(text) from public, anon;
grant execute on function public.chat_channel_allowed(text) to authenticated, service_role;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['messages', 'conversations', 'support_tickets', 'support_messages', 'communication_notifications', 'message_reports'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Realtime Authorization for private ephemeral channels (typing + presence).
do $$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: skipping private channel policies.';
    return;
  end if;
  execute 'drop policy if exists "chat realtime receive" on realtime.messages';
  execute $p$create policy "chat realtime receive" on realtime.messages
    for select to authenticated
    using (
      realtime.messages.extension in ('broadcast', 'presence')
      and public.chat_channel_allowed((select realtime.topic()))
    )$p$;
  execute 'drop policy if exists "chat realtime send" on realtime.messages';
  execute $p$create policy "chat realtime send" on realtime.messages
    for insert to authenticated
    with check (
      realtime.messages.extension in ('broadcast', 'presence')
      and public.chat_channel_allowed((select realtime.topic()))
    )$p$;
end $$;

notify pgrst, 'reload schema';
