# Phase 3-9 Migration Execution Plan (isolated test project first)

Status: PLAN ONLY. Nothing in this document has been run on production. Production is untouched.
Owner approval and a verified backup are required before any production step.

## 1. Migration order (chronological, safe to re-run)

| # | File | What it does | Touches existing rows? |
|---|------|--------------|------------------------|
| 1 | `20261220_smart_storefront.sql` | Storefront fields, `storefront_reports` | No (already live) |
| 2 | `20261220_storefront_docs_rls.sql` | Storefront read view/policies | No (already live) |
| 3 | `20261221_smart_qr_nfc.sql` | `storefront_qr_scans` | No (already live) |
| 4 | `20261222_suki_rewards.sql` | Phase 3 loyalty tables | No |
| 5 | `20261223_phase4_reviews.sql` | Phase 4 review tables | No |
| 6 | `20261224_phase5_promotions.sql` | Phase 5 promotion tables | No |
| 7 | `20261225_phase6_analytics.sql` | Phase 6 analytics tables | No |
| 8 | `20261226_phase7_orders.sql` | Phase 7 order columns + 6 order tables | **Yes: adds columns to `deliveries` and backfills `order_status`** |
| 9 | `20261227_phase8_messaging.sql` | Phase 8 messaging, support, admin_users, storage bucket, realtime | No (own tables only) |
| 10 | `20261228_phase9_security.sql` | Phase 9 security tables and RPCs | No (own tables only) |
| 11 | `20261228_phase9z_rls_hardening.sql` | **Repairs Phase 3-7 policies, makes `admin_users` the single admin source, adds login-failure RPC, forces non-admin review insert status to `published` to match the Phase 4 CHECK** | No (policies, functions, grants only) |

Dependencies: 11 depends on 4-10 (tables and `admin_users`); 9 depends on base tables (`stores`); 8 depends on `deliveries`, `stores`.

Phase 8-9 coverage check (2026-12-24): row 9 = Phase 8 messaging, row 10 = Phase 9 security, row 11 = Phase 9z RLS hardening. Every file in `supabase/migrations/` is listed above. No Phase 8-9 migration is missing.

## 2. Phase 7 backfill warning

`20261226_phase7_orders.sql` runs:

- `alter table public.deliveries add column if not exists ...` (10 columns, additive with defaults)
- 4 `update public.deliveries set order_status = ...` statements based on the existing `status` value.

Rules for running it:
- Take a verified backup first (see section 4).
- Run it first on the isolated test project and compare `select order_status, count(*) from public.deliveries group by 1` before and after.
- Never run this file on production without explicit owner approval.
- Rollback for data: restore the `status` mapping with `update public.deliveries set order_status = 'placed' where ...` only from the backup; do not guess.

## 3. Grants and policies to verify after applying

Run each check in the SQL editor of the target project (read-only):

```sql
-- All Phase 3-9 tables have RLS enabled
select tablename from pg_tables where schemaname = 'public' and rowsecurity = false;
-- No permissive write policy remains on Phase 3-7 tables
select tablename, policyname, cmd from pg_policies
 where schemaname = 'public'
   and (qual = 'true' or with_check = 'true')
 order by 1, 2;
-- anon holds no write grants on Phase 3-9 tables
select table_name, privilege_type from information_schema.role_table_grants
 where grantee = 'anon' and table_schema = 'public'
   and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')
 order by 1;
-- Single admin source
select email from public.admin_users order by email;
select pg_get_functiondef('public.is_admin()'::regprocedure);
-- Hardening functions
select proname, secdef, proconfig from pg_proc
 where proname in ('is_admin','is_admin_email','comm_rpc_record_login_failure',
                   'phase4_guard_product_review','phase4_guard_seller_review','phase6_guard_analytics_event');
-- Triggers
select tgname, tgrelid::regclass from pg_trigger
 where tgname in ('product_reviews_guard_trg','seller_reviews_guard_trg','analytics_events_guard_trg');
-- Storage bucket is private
select id, public, file_size_limit from storage.buckets where id = 'chat-attachments';
```

Expected: the first query returns only tables that intentionally have no RLS; the second returns no row for Phase 3-7 write policies; the third returns no rows; `admin_users` returns the two existing admin accounts only.

## 4. Backup and recovery

Complete step-by-step checklist (prepared, NOT executed): `docs/PHASE8_9_PRODUCTION_BACKUP_CHECKLIST.md`.

Before any production apply, re-apply the corrected hardening file to the isolated test project (owner authorization required) and verify the review guard sets a non-admin insert status to `published`. No new SQL is applied without that approval.

1. Owner takes a Supabase backup (Dashboard -> Database -> Backups) or `pg_dump` and confirms it can be restored.
2. Record the backup timestamp and the restore procedure in the change record.
3. Apply the migrations in the order above, one at a time, on the **isolated test project** first.
4. Run `node scripts/verify-phase8-9-live.js` with the test env file (refuses any project except `frogjclbysokffmlulur`), then the browser smoke.
5. Only after the test run passes and the owner approves: repeat steps 3-4 on production in a maintenance window.

Rollback:
- Phase 3-7 and 9 tables are additive. Removing them needs `drop table` per table, in reverse order, only with owner approval.
- Phase 8 rollback notes are in `docs/PHASE8_SUPABASE_MIGRATION.md`.
- Phase 9 rollback is in `docs/PHASE9_DATABASE_CHANGES.md`.
- Phase 9 hardening rollback: re-apply the original policy statements from the Phase 3-7 files (this re-opens the old permissive policies), drop the two review guards, the analytics guard and `comm_rpc_record_login_failure`. Only do this on a test project.
- Phase 7 column rollback: `alter table public.deliveries drop column ...` (owner approval only).

## 5. Post-apply verification (test project)

- `npm run lint`
- `npm run test:all` (static and mocked; no network)
- `node scripts/verify-phase8-9-live.js` with the test env file and a local server
- Browser smoke on the preview with the test project config

Production is only declared ready when all of the above pass on the test project and the owner approves.
