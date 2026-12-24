# Phase 8 + 9 — Isolated Integration Report

Date: 2026-12-24
Status: TESTED ON AUTHORIZED ISOLATED TEST PROJECT (production not touched)

## Test project
- Ref: `frogjclbysokffmlulur` (authorized by the owner: "Use frogjclbysokffmlulur as the test project.")
- URL: `https://frogjclbysokffmlulur.supabase.co`
- Organization: `ocgrdvdrwhcomtirwdqc` (account `supabase_metope-immask`)
- Start state (verified before any change): 0 public tables, 0 policies, 0 functions, 0 auth users, 0 buckets, no migration history.

## Migrations applied to the test project (via Supabase MCP, test project only)
1. Base schema `supabase/schema.sql` (53 tables).
2. Seed + earlier phase migrations (Phases 3–7, 30 tables).
3. Phase 8: `20261227_phase8_messaging.sql` (8 new tables, including `admin_users`).
4. Phase 9: `20261228_phase9_security.sql` (7 new tables) — includes the added function-permission hardening block "3b) FUNCTION PERMISSIONS" (revoke from public/anon, grant to authenticated/service_role for all `comm_rpc_*` functions).
5. Test-only grants alignment (12 small steps, `mm_test_01` … `mm_test_13_grants_alignment`): the new test project granted only `Dxtm` by default to anon/authenticated/service_role, unlike production (`arwdDxtm`). The alignment migration set the same default privileges and table grants, then re-applied the restrictions (`admin_users` revoked from clients, `stores` column-level select, `storefront_docs` view, `schema_inventory`, `is_admin`/`guard_verified`, Phase 9 RPC grants). This alignment is specific to the test project; production already has the production ACL model and was not changed.

## Verified database state on the test project
- 98 public tables, 206 policies, 32 functions.
- Storage buckets: `store-photos`, `chat-attachments`.
- Realtime publication tables: conversations, messages, support_tickets, support_messages, message_reports, communication_notifications, security_events, risk_events, security_reports; 2 `realtime.messages` policies; 10 triggers.
- `admin_users` = 2 rows, `security_settings` = 1 row.
- Only `admin_users` has RLS disabled (intended; all client grants revoked).
- Anon REST checks match the production model: `site_settings` 200, public store columns 200, `stores` select(storefront) 401, `admin_users` 401.

## Test accounts and seed data (test project only)
- Admin: `lemuelbenjamin.malate@gmail.com` (uuid `37a788cf-8829-4eec-82b9-37e4e641d3a4`).
- Regular buyer: `morionmarket.test.buyer@gmail.com` (uuid `d33e74b9-3f82-430c-ac86-37a92b619927`).
- Both accounts sign in (HTTP 200). Passwords are stored only in the gitignored `morionmarket/.env.test` and were not written to docs.
- Seed rows: profiles for both accounts, stores `test-store-admin` (owner admin) and `test-store-buyer` (owner buyer), products `11111111-1111-4111-8111-111111111111` and `22222222-2222-4222-8222-222222222222`, categories `test-digi-cat`, `test-svc-cat`, `test-job-cat`, `test-ad-cat`, `job_settings` id=1.

## Safety
- Production `ofetqprrcpomjnrhdfga` was not modified: no migration applied, no data changed, no deploy.
- All migration/DDL work ran on `frogjclbysokffmlulur` only; the live test script and helper scripts refuse to run against any other project ref.
- No secret values were written to docs or committed files.

## Result
All Phase 8 and Phase 9 database, RPC, RLS and storage checks pass on the isolated test project. See `PHASE8_9_END_TO_END_TEST_RESULTS.md` for the exact test results and defects fixed.
