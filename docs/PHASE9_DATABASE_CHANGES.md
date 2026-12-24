# Phase 9 — Database Changes

## New migration
- `supabase/migrations/20261228_phase9_security.sql` (additive, safe to re-run)

## New tables
- `account_security` — per-account security posture (failed logins, last login, sessions, MFA, restriction).
- `security_events` — login/session/suspicious activity log.
- `risk_events` — fraud detection events with risk score/level/reason/review status.
- `security_reports` — customer/seller protection reports.
- `security_audit_log` — admin action audit trail.
- `seller_trust` — seller verification status, trust score, risk level, history.
- `security_settings` — configurable thresholds/rate limits (seeded row id=1).

## New functions (SECURITY DEFINER, fixed search_path)
- `comm_rpc_record_security_event`
- `comm_rpc_create_risk_event`
- `comm_rpc_file_security_report`
- `comm_rpc_resolve_security_report`
- `comm_rpc_review_risk_event`
- `comm_rpc_set_account_restriction`
- `comm_rpc_set_seller_trust`
- `comm_rpc_set_security_settings`

## RLS
- Enabled on all 7 new tables. Users see own rows where appropriate; admins see all; `seller_trust` publicly readable for trust score/status; audit log and risk events admin-only.

## Realtime
- `security_events`, `risk_events`, `security_reports` added to `supabase_realtime` publication (idempotent guard).

## Rollback
- Drop the 7 new tables and 8 new functions (see migration file section 5). Additive only; no Phase 1-8 data touched. `is_admin()` not redefined.

## Not applied yet
- Migration not applied to any Supabase project. Production apply requires owner authorization + verified backup + isolated test project.
