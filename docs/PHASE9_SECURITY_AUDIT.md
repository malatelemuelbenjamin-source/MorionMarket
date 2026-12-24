# Phase 9 — Security Audit

## Phase 9.1 audit scope
Static audit of `supabase/migrations/20261228_phase9_security.sql`, `security.js`, `admin.js`, and frontend integration. No live database tests (migration unapplied).

## Controls added
- Server-side authorization via `is_admin()` (email-list based, unchanged).
- All Phase 9 mutations go through SECURITY DEFINER RPCs with fixed `search_path = public`.
- RLS enabled on all 7 new tables; users limited to own rows where applicable.
- Admin-only tables: `risk_events`, `security_audit_log`, `security_settings`.
- Account restriction requires admin; logged in `security_events` and `security_audit_log`.
- Seller trust updates require admin; logged in audit log.
- Report filing requires signed-in user; reporter identity from JWT, not client input.
- No service-role credentials exposed to frontend.

## Defect found and fixed
- `account_security` had RLS insert/update policies allowing a regular user to write their own row, including the `restricted` flag. This allowed a user to clear their own restriction (privilege escalation). Fixed: insert and update policies are now admin-only; all writes go through `comm_rpc_set_account_restriction` (SECURITY DEFINER).
- `comm_rpc_record_security_event` allowed non-admins to set high/critical risk levels and arbitrary scores on their own events. Fixed: non-admin risk_score capped at 30 and risk_level capped at medium.
- Frontend `security.js` `adminSection()` did not guard admin access before queuing data load. Fixed: returns an "Access denied" panel for non-admins and guards `loadAll()`.

## Unchanged / preserved
- Existing RLS policies and functions from Phase 1-8 untouched.
- `is_admin()` definition unchanged.
- Phase 9 migration does not inline admin email literals (relies on `is_admin()`).

## Known limitations
- Rate limiting is in-memory (per Vercel instance) for AI; Phase 9 security RPCs rely on Postgres-level constraints.
- Migration not applied; live RLS unverified.
- No automated tests yet for Phase 9 RPC logic against a live database (static migration-safety tests only).
- `seller_trust.notes` is publicly readable via row-level RLS; admin notes must not contain PII or secrets.
- No browser verification performed this session.
