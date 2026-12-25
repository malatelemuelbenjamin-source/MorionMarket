# Phase 8 + 9 — Production Readiness

Date: 2026-12-24
Status: READY TO APPLY TO PRODUCTION — WAITING FOR OWNER BACKUP AND APPROVAL
Note (remediation): apply the corrected `20261228_phase9z_rls_hardening.sql` last. See `docs/PHASE8_9_MIGRATION_EXECUTION_PLAN.md`, `docs/PHASE8_9_PRODUCTION_BACKUP_CHECKLIST.md` and `docs/PHASE8_9_FINAL_CLOSEOUT_REPORT.md`. Production is blocked until backup, owner approval and test re-verification of the corrected review guard.

Test evidence: the full schema, both migrations (Phase 8 + Phase 9) and the ACL restrictions were applied and verified on the authorized isolated test project `frogjclbysokffmlulur`. Live suite 86/86 PASS; static suites 109/109 and 69/69 PASS; two-account browser testing PASS. See `PHASE8_9_END_TO_END_TEST_RESULTS.md` and `PHASE8_9_ISOLATED_INTEGRATION_REPORT.md`.

## Verified on the test project
- Phase 8 migration (`20261227_phase8_messaging.sql`) applies cleanly and works (8 tables, RPCs, RLS, triggers, notifications, reports, attachments).
- Phase 9 migration (`20261228_phase9_security.sql`) applies cleanly and works (7 tables, RPCs, RLS, function-permission hardening, trust center, restrictions, security reports).
- RLS and privilege model matches production (anon cannot read `admin_users`; `stores` select(storefront) denied; public columns allowed).
- Two real accounts (1 admin + 1 regular) complete the full messaging + support + attachment + realtime flow in a browser.
- Admin dashboard tabs "Phase 8 Messages & Support" and "Phase 9 Security & Trust" render and load data.
- Defects fixed during testing: attachment signed URL 404, messaging session cache after admin SPA sign-in, stray `EOF` in `suki.js`, Phase 9 function permission grants.

## Production was NOT touched
- No migration applied to `ofetqprrcpomjnrhdfga`.
- No production data changed.
- No deploy performed.

## Remaining steps before production use (owner decision)
1. Take a verified production backup (Supabase database backup or `pg_dump`).
2. Owner approval to apply the two migrations to production, in order: `supabase/migrations/20261227_phase8_messaging.sql`, then `supabase/migrations/20261228_phase9_security.sql`.
3. After applying, verify production grants/policies: `comm_rpc_*` execute granted to authenticated/service_role only; `admin_users` revoked from anon/authenticated/service_role; realtime publication tables and `realtime.messages` policies present.
4. Confirm the `admin_users` rows on production match the owner admin emails (`lemuelbenjamin.malate@gmail.com`, `lemuebenjamin.malate@gmail.com`).
5. Confirm production environment variables for the chat backend are set (Supabase URL + anon key already in `config.js`; server needs `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` or the existing server env vars expected by `server.js`/`audit:config`; `ADMIN_PASSCODE` optional).
6. Deploy the updated frontend files and the chat API routes, then run a short production smoke test: sign in, open Messaging Center, open Support Center, open admin tabs "Phase 8 Messages & Support" and "Phase 9 Security & Trust".

Note: the test-only grants-alignment migration is NOT part of the production steps. Production already matches the production ACL model (its defaults grant `arwdDxtm` to anon/authenticated/service_role, and only `stores` has restricted select).
