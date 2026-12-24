-- ACTIVE (Phase 9): Advanced Security, Trust & Fraud Prevention ecosystem.
-- Additive only. Does not touch or recreate Phase 1-8 tables or data.
-- Apply this whole file in Supabase -> SQL Editor -> Run (or supabase db push).
-- It is safe to run again: tables use if not exists and policies are dropped first.
-- Do NOT apply to production without owner authorization and a verified backup.

/* ============================================================
   1) TABLES
   ============================================================ */

-- Per-account security posture (failed logins, last login, session count).
create table if not exists public.account_security (
  email text primary key,
  failed_login_count integer not null default 0,
  last_failed_login_at timestamptz,
  last_login_at timestamptz,
  last_login_ip text not null default '',
  last_login_user_agent text not null default '',
  session_count integer not null default 0,
  password_changed_at timestamptz,
  mfa_enabled boolean not null default false,
  restricted boolean not null default false,
  restricted_reason text not null default '',
  restricted_at timestamptz,
  restricted_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists account_security_restricted_idx on public.account_security (restricted, updated_at desc);

-- Security events: logins, session changes, suspicious activity.
create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  event_type text not null check (event_type in ('login_success','login_failure','logout','session_revoked','suspicious_login','password_change','mfa_change','account_restricted','account_unrestricted','verification_change','report_filed','risk_event')),
  risk_score integer not null default 0 check (risk_score between 0 and 100),
  risk_level text not null default 'low' check (risk_level in ('low','medium','high','critical')),
  reason text not null default '',
  ip_address text not null default '',
  user_agent text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists security_events_email_idx on public.security_events (email, created_at desc);
create index if not exists security_events_type_idx on public.security_events (event_type, created_at desc);
create index if not exists security_events_risk_idx on public.security_events (risk_level, created_at desc);

-- Risk events from the fraud detection engine.
create table if not exists public.risk_events (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('transaction','account','listing','review','message','report','seller','buyer','other')),
  risk_score integer not null default 0 check (risk_score between 0 and 100),
  risk_level text not null default 'low' check (risk_level in ('low','medium','high','critical')),
  detection_reason text not null default '',
  related_account text not null default '',
  related_ref text not null default '',
  recommended_action text not null default '',
  review_status text not null default 'pending' check (review_status in ('pending','in_review','resolved','dismissed')),
  reviewed_by text not null default '',
  reviewed_at timestamptz,
  review_notes text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists risk_events_category_idx on public.risk_events (category, created_at desc);
create index if not exists risk_events_level_idx on public.risk_events (risk_level, review_status, created_at desc);
create index if not exists risk_events_account_idx on public.risk_events (related_account, created_at desc);

-- User/seller reports (customer protection, seller protection).
create table if not exists public.security_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_email text not null,
  target_type text not null check (target_type in ('seller','product','message','conversation','review','account','other')),
  target_id text not null default '',
  target_email text not null default '',
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open','in_review','resolved','dismissed')),
  resolution text not null default '',
  resolved_by text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists security_reports_reporter_idx on public.security_reports (reporter_email, created_at desc);
create index if not exists security_reports_target_idx on public.security_reports (target_type, target_id, created_at desc);
create index if not exists security_reports_status_idx on public.security_reports (status, created_at desc);

-- Admin security audit log.
create table if not exists public.security_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null,
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  details text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists security_audit_log_admin_idx on public.security_audit_log (admin_email, created_at desc);
create index if not exists security_audit_log_action_idx on public.security_audit_log (action, created_at desc);

-- Seller trust indicators and verification history.
create table if not exists public.seller_trust (
  store_id text primary key references public.stores (id) on delete cascade,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','pending','verified','rejected','restricted')),
  trust_score integer not null default 50 check (trust_score between 0 and 100),
  risk_level text not null default 'low' check (risk_level in ('low','medium','high','critical')),
  verification_history jsonb not null default '[]'::jsonb,
  last_verified_at timestamptz,
  last_verified_by text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists seller_trust_status_idx on public.seller_trust (verification_status, trust_score);

-- Security settings (configurable thresholds, rate limits).
create table if not exists public.security_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

-- Seed default security settings row.
insert into public.security_settings (id, data) values (1, '{}'::jsonb) on conflict (id) do nothing;

/* ============================================================
   2) HELPER FUNCTIONS (SECURITY DEFINER)
   ============================================================ */

-- Returns true when the caller is one of the two admin emails.
-- Reuses the existing is_admin() definition; not redefined here.

-- Records a security event. Admins can record any; users can record their own.
create or replace function public.comm_rpc_record_security_event(
  p_email text,
  p_event_type text,
  p_risk_score integer default 0,
  p_risk_level text default 'low',
  p_reason text default '',
  p_ip_address text default '',
  p_user_agent text default '',
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_event text := coalesce(p_event_type, '');
  v_score integer := greatest(0, least(100, coalesce(p_risk_score, 0)));
  v_level text := coalesce(p_risk_level, 'low');
  v_id uuid;
begin
  if v_email = '' then raise exception 'email required'; end if;
  if v_event not in ('login_success','login_failure','logout','session_revoked','suspicious_login','password_change','mfa_change','account_restricted','account_unrestricted','verification_change','report_filed','risk_event') then
    raise exception 'invalid event type';
  end if;
  if v_level not in ('low','medium','high','critical') then v_level := 'low'; end if;
  -- Non-admins may only record events for their own email.
  if not is_admin() and v_email <> lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'forbidden';
  end if;
  -- Non-admins cannot raise their own risk level; cap to prevent alarm spam.
  if not is_admin() then
    v_score := least(v_score, 30);
    if v_level in ('high','critical') then v_level := 'medium'; end if;
  end if;
  insert into public.security_events (email, event_type, risk_score, risk_level, reason, ip_address, user_agent, metadata)
  values (v_email, v_event, v_score, v_level, coalesce(p_reason,''), coalesce(p_ip_address,''), coalesce(p_user_agent,''), coalesce(p_metadata,'{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;

-- Creates a risk event. Admins only.
create or replace function public.comm_rpc_create_risk_event(
  p_category text,
  p_risk_score integer,
  p_risk_level text,
  p_detection_reason text,
  p_related_account text default '',
  p_related_ref text default '',
  p_recommended_action text default '',
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat text := coalesce(p_category, 'other');
  v_score integer := greatest(0, least(100, coalesce(p_risk_score, 0)));
  v_level text := coalesce(p_risk_level, 'low');
  v_id uuid;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if v_cat not in ('transaction','account','listing','review','message','report','seller','buyer','other') then v_cat := 'other'; end if;
  if v_level not in ('low','medium','high','critical') then v_level := 'low'; end if;
  insert into public.risk_events (category, risk_score, risk_level, detection_reason, related_account, related_ref, recommended_action, metadata)
  values (v_cat, v_score, v_level, coalesce(p_detection_reason,''), lower(trim(coalesce(p_related_account,''))), coalesce(p_related_ref,''), coalesce(p_recommended_action,''), coalesce(p_metadata,'{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;

-- Files a security report (customer/seller protection). Any signed-in user.
create or replace function public.comm_rpc_file_security_report(
  p_target_type text,
  p_target_id text,
  p_target_email text,
  p_reason text,
  p_details text default ''
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reporter text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_type text := coalesce(p_target_type, 'other');
  v_id uuid;
begin
  if v_reporter = '' then raise exception 'not signed in'; end if;
  if p_reason is null or trim(p_reason) = '' then raise exception 'reason required'; end if;
  if v_type not in ('seller','product','message','conversation','review','account','other') then v_type := 'other'; end if;
  insert into public.security_reports (reporter_email, target_type, target_id, target_email, reason, details)
  values (v_reporter, v_type, coalesce(p_target_id,''), lower(trim(coalesce(p_target_email,''))), trim(p_reason), coalesce(p_details,''))
  returning id into v_id;
  -- also log a security event for the reporter
  insert into public.security_events (email, event_type, risk_score, risk_level, reason, metadata)
  values (v_reporter, 'report_filed', 0, 'low', trim(p_reason), jsonb_build_object('report_id', v_id, 'target_type', v_type, 'target_id', coalesce(p_target_id,'')));
  return v_id;
end;
$$;

-- Admin updates a report status/resolution.
create or replace function public.comm_rpc_resolve_security_report(
  p_report_id uuid,
  p_status text,
  p_resolution text default ''
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if p_status not in ('open','in_review','resolved','dismissed') then raise exception 'invalid status'; end if;
  update public.security_reports
     set status = p_status,
         resolution = coalesce(p_resolution,''),
         resolved_by = case when p_status in ('resolved','dismissed') then lower(coalesce(auth.jwt() ->> 'email','')) else resolved_by end,
         resolved_at = case when p_status in ('resolved','dismissed') then now() else resolved_at end,
         updated_at = now()
   where id = p_report_id;
  if not found then raise exception 'report not found'; end if;
  insert into public.security_audit_log (admin_email, action, target_type, target_id, details)
  values (lower(coalesce(auth.jwt() ->> 'email','')), 'report_' || p_status, 'security_report', p_report_id::text, coalesce(p_resolution,''));
end;
$$;

-- Admin updates a risk event review status.
create or replace function public.comm_rpc_review_risk_event(
  p_risk_event_id uuid,
  p_review_status text,
  p_notes text default ''
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if p_review_status not in ('pending','in_review','resolved','dismissed') then raise exception 'invalid status'; end if;
  update public.risk_events
     set review_status = p_review_status,
         reviewed_by = case when p_review_status in ('resolved','dismissed') then lower(coalesce(auth.jwt() ->> 'email','')) else reviewed_by end,
         reviewed_at = case when p_review_status in ('resolved','dismissed') then now() else reviewed_at end,
         review_notes = coalesce(p_notes,'')
   where id = p_risk_event_id;
  if not found then raise exception 'risk event not found'; end if;
  insert into public.security_audit_log (admin_email, action, target_type, target_id, details)
  values (lower(coalesce(auth.jwt() ->> 'email','')), 'risk_event_' || p_review_status, 'risk_event', p_risk_event_id::text, coalesce(p_notes,''));
end;
$$;

-- Admin restricts/unrestricts an account.
create or replace function public.comm_rpc_set_account_restriction(
  p_email text,
  p_restricted boolean,
  p_reason text default ''
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email,'')));
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if v_email = '' then raise exception 'email required'; end if;
  insert into public.account_security (email) values (v_email) on conflict (email) do nothing;
  update public.account_security
     set restricted = p_restricted,
         restricted_reason = case when p_restricted then coalesce(p_reason,'') else '' end,
         restricted_at = case when p_restricted then now() else null end,
         restricted_by = case when p_restricted then lower(coalesce(auth.jwt() ->> 'email','')) else '' end,
         updated_at = now()
   where email = v_email;
  insert into public.security_events (email, event_type, risk_score, risk_level, reason, metadata)
  values (v_email, case when p_restricted then 'account_restricted' else 'account_unrestricted' end,
          case when p_restricted then 80 else 0 end,
          case when p_restricted then 'high' else 'low' end,
          coalesce(p_reason,''),
          jsonb_build_object('by', lower(coalesce(auth.jwt() ->> 'email',''))));
  insert into public.security_audit_log (admin_email, action, target_type, target_id, details)
  values (lower(coalesce(auth.jwt() ->> 'email','')), case when p_restricted then 'restrict_account' else 'unrestrict_account' end, 'account', v_email, coalesce(p_reason,''));
end;
$$;

-- Admin updates seller trust/verification status.
create or replace function public.comm_rpc_set_seller_trust(
  p_store_id text,
  p_verification_status text,
  p_trust_score integer default null,
  p_risk_level text default null,
  p_notes text default ''
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := coalesce(p_verification_status, 'unverified');
  v_score integer;
  v_risk text;
begin
  if not is_admin() then raise exception 'admin only'; end if;
  if v_status not in ('unverified','pending','verified','rejected','restricted') then raise exception 'invalid status'; end if;
  v_score := greatest(0, least(100, coalesce(p_trust_score, 50)));
  v_risk := coalesce(p_risk_level, 'low');
  if v_risk not in ('low','medium','high','critical') then v_risk := 'low'; end if;
  insert into public.seller_trust (store_id) values (p_store_id) on conflict (store_id) do nothing;
  update public.seller_trust
     set verification_status = v_status,
         trust_score = v_score,
         risk_level = v_risk,
         last_verified_at = case when v_status in ('verified','rejected','restricted') then now() else last_verified_at end,
         last_verified_by = case when v_status in ('verified','rejected','restricted') then lower(coalesce(auth.jwt() ->> 'email','')) else last_verified_by end,
         notes = coalesce(p_notes,''),
         verification_history = verification_history || jsonb_build_array(jsonb_build_object('status', v_status, 'at', now(), 'by', lower(coalesce(auth.jwt() ->> 'email','')), 'notes', coalesce(p_notes,''))),
         updated_at = now()
   where store_id = p_store_id;
  if not found then raise exception 'store not found in seller_trust'; end if;
  insert into public.security_audit_log (admin_email, action, target_type, target_id, details)
  values (lower(coalesce(auth.jwt() ->> 'email','')), 'seller_trust_' || v_status, 'store', p_store_id, coalesce(p_notes,''));
end;
$$;

-- Admin updates security settings.
create or replace function public.comm_rpc_set_security_settings(
  p_data jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then raise exception 'admin only'; end if;
  insert into public.security_settings (id, data, updated_by, updated_at)
  values (1, coalesce(p_data,'{}'::jsonb), lower(coalesce(auth.jwt() ->> 'email','')), now())
  on conflict (id) do update
     set data = excluded.data,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at;
  insert into public.security_audit_log (admin_email, action, target_type, target_id, details, metadata)
  values (lower(coalesce(auth.jwt() ->> 'email','')), 'security_settings_update', 'security_settings', '1', 'updated', coalesce(p_data,'{}'::jsonb));
end;
$$;

/* ============================================================
   3) ROW LEVEL SECURITY
   ============================================================ */

alter table public.account_security enable row level security;
alter table public.security_events enable row level security;
alter table public.risk_events enable row level security;
alter table public.security_reports enable row level security;
alter table public.security_audit_log enable row level security;
alter table public.seller_trust enable row level security;
alter table public.security_settings enable row level security;

-- Drop existing policies first (idempotent).
do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname='public' and tablename in ('account_security','security_events','risk_events','security_reports','security_audit_log','seller_trust','security_settings') loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- account_security: users see their own row; admins see all.
-- Only admins may insert or update account_security rows. All writes go through
-- SECURITY DEFINER RPCs (comm_rpc_set_account_restriction) so a regular user
-- cannot clear their own restricted flag or tamper with counters.
create policy account_security_select on public.account_security for select using (
  is_admin() or lower(email) = lower(coalesce(auth.jwt() ->> 'email',''))
);
create policy account_security_insert on public.account_security for insert with check (is_admin());
create policy account_security_update on public.account_security for update using (is_admin()) with check (is_admin());

-- security_events: users see their own; admins see all. Insert via RPC only (no direct insert policy for non-admin).
create policy security_events_select on public.security_events for select using (
  is_admin() or lower(email) = lower(coalesce(auth.jwt() ->> 'email',''))
);
create policy security_events_insert_admin on public.security_events for insert with check (is_admin());

-- risk_events: admins only.
create policy risk_events_select on public.risk_events for select using (is_admin());
create policy risk_events_insert on public.risk_events for insert with check (is_admin());
create policy risk_events_update on public.risk_events for update using (is_admin()) with check (is_admin());

-- security_reports: reporter sees own; admins see all; any signed-in user can insert their own.
create policy security_reports_select on public.security_reports for select using (
  is_admin() or lower(reporter_email) = lower(coalesce(auth.jwt() ->> 'email',''))
);
create policy security_reports_insert on public.security_reports for insert with check (
  lower(reporter_email) = lower(coalesce(auth.jwt() ->> 'email',''))
);
create policy security_reports_update on public.security_reports for update using (is_admin()) with check (is_admin());

-- security_audit_log: admins only (read); insert via RPC (security definer).
create policy security_audit_log_select on public.security_audit_log for select using (is_admin());

-- seller_trust: public read of trust score/status for verified sellers; admins full access.
create policy seller_trust_select on public.seller_trust for select using (true);
create policy seller_trust_insert on public.seller_trust for insert with check (is_admin());
create policy seller_trust_update on public.seller_trust for update using (is_admin()) with check (is_admin());

-- security_settings: admins only.
create policy security_settings_select on public.security_settings for select using (is_admin());
create policy security_settings_update on public.security_settings for update using (is_admin()) with check (is_admin());

/* ============================================================
   3b) FUNCTION PERMISSIONS (same hardening pattern as Phase 8)
   ------------------------------------------------------------
   Clients can call the RPCs as a signed-in user. Anonymous callers and the
   PUBLIC pseudo-role cannot execute them directly.
   ============================================================ */
revoke all on function public.comm_rpc_record_security_event(text, text, integer, text, text, text, text, jsonb) from public, anon;
grant execute on function public.comm_rpc_record_security_event(text, text, integer, text, text, text, text, jsonb) to authenticated, service_role;
revoke all on function public.comm_rpc_create_risk_event(text, integer, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.comm_rpc_create_risk_event(text, integer, text, text, text, text, text, jsonb) to authenticated, service_role;
revoke all on function public.comm_rpc_file_security_report(text, text, text, text, text) from public, anon;
grant execute on function public.comm_rpc_file_security_report(text, text, text, text, text) to authenticated, service_role;
revoke all on function public.comm_rpc_resolve_security_report(uuid, text, text) from public, anon;
grant execute on function public.comm_rpc_resolve_security_report(uuid, text, text) to authenticated, service_role;
revoke all on function public.comm_rpc_review_risk_event(uuid, text, text) from public, anon;
grant execute on function public.comm_rpc_review_risk_event(uuid, text, text) to authenticated, service_role;
revoke all on function public.comm_rpc_set_account_restriction(text, boolean, text) from public, anon;
grant execute on function public.comm_rpc_set_account_restriction(text, boolean, text) to authenticated, service_role;
revoke all on function public.comm_rpc_set_seller_trust(text, text, integer, text, text) from public, anon;
grant execute on function public.comm_rpc_set_seller_trust(text, text, integer, text, text) to authenticated, service_role;
revoke all on function public.comm_rpc_set_security_settings(jsonb) from public, anon;
grant execute on function public.comm_rpc_set_security_settings(jsonb) to authenticated, service_role;

/* ============================================================
   4) REALTIME (optional) — publish security_events to admins only via RLS
   ============================================================ */
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
exception when others then null;
end $$;

-- Add tables to realtime publication if not already present.
do $$
begin
  begin alter publication supabase_realtime add table public.security_events; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.risk_events; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.security_reports; exception when duplicate_object then null; end;
end $$;

/* ============================================================
   5) ROLLBACK NOTES
   ============================================================ */
-- Phase 9 is additive. Rollback removes only Phase 9 objects (tables + functions).
-- See docs/PHASE9_DATABASE_CHANGES.md for the full rollback procedure.
-- No Phase 1-8 objects are touched by this migration.
