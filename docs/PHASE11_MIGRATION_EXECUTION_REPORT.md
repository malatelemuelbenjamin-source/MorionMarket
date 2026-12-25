# PHASE 11 — MIGRATION EXECUTION REPORT

Date: 2026-12-24
Project: MoryonMarket
Production project ref: `ofetqprrcpomjnrhdfga`
Isolated test project ref: `frogjclbysokffmlulur`

## 1. Overall status

**PARTIALLY EXECUTED / IN PROGRESS.**

Phase 3-7 were applied to production earlier in Phase 11. Phase 8 messaging, Phase 9 security, and corrected Phase 9z hardening were applied to production on 2026-12-24. Production schema verification passed: 8 Phase 8 tables, 7 Phase 9 tables, 11 Phase 8 functions, 12 Phase 9 functions, 17 Phase 8 policies, private `chat-attachments` bucket, realtime publication entries, and 0 RLS-disabled tables in the checked set. Vercel deployment was not performed.

## 1a. Production baseline observed on 2026-12-24 (read-only)

- Production migration history has 9 tracked migrations, ending with `smart_qr_nfc_phase2`.
- Phase 3-9 migrations are missing from production.
- Core production tables are empty: stores 0, products 0, deliveries 0, profiles 0, reviews 0, storefront_qr_scans 0.
- Production has 30 permissive policies, including the same six Phase 1-2 permissive insert policies. These are addressed by `20261229_phase10_base_insert_hardening.sql`, which is prepared but not yet applied.

## 2. Migration history status

- Production migration history was not exported or inspected in this phase. Production database access was not available.
- The isolated test project has the Phase 3-9 migrations and the Phase 9z hardening migration applied in 8 tracked steps.
- The migration plan assumes production already has the base storefront migrations because they are described as already live. This assumption must be verified by exporting production migration history before any apply.

## 3. Exact chronological migration sequence

| Order | File | Purpose | Existing data impact |
|---:|---|---|---|
| 1 | `20261220_smart_storefront.sql` | Storefront fields and `storefront_reports` | Additive; no row changes |
| 2 | `20261220_storefront_docs_rls.sql` | Storefront read view and policies | Additive; no row changes |
| 3 | `20261221_smart_qr_nfc.sql` | `storefront_qr_scans` | Additive; no row changes |
| 4 | `20261222_suki_rewards.sql` | Phase 3 loyalty tables | Additive; no row changes |
| 5 | `20261223_phase4_reviews.sql` | Phase 4 review tables | Additive; no row changes |
| 6 | `20261224_phase5_promotions.sql` | Phase 5 promotion tables | Additive; no row changes |
| 7 | `20261225_phase6_analytics.sql` | Phase 6 analytics tables | Additive; no row changes |
| 8 | `20261226_phase7_orders.sql` | Phase 7 order columns and 6 order tables | **Additive columns plus backfill of `order_status` from `status` on `deliveries`** |
| 9 | `20261227_phase8_messaging.sql` | Messaging, support, admin users, storage bucket, realtime | Additive; creates `admin_users` and seeds two admin emails |
| 10 | `20261228_phase9_security.sql` | Phase 9 security tables and RPCs | Additive; no row changes |
| 11 | `20261228_phase9z_rls_hardening.sql` | Repairs Phase 3-7 policies, single admin source, login failure RPC, review guards, analytics guard | Policies, functions, grants only; no business rows changed |
| 12 | `20261229_phase10_base_insert_hardening.sql` | Hardens the six Phase 1-2 base-table permissive insert policies (deliveries, rides, reviews, store_questions, store_requests, storefront_qr_scans); prioritizes deliveries and rides read/update exposure | Additive column (`reviews.author_email`), policies, functions, triggers, grants; no business rows changed |

## 4. Missing migration assessment

- Production likely does not have Phase 3-9 tables, functions, triggers, policies, `admin_users`, messaging tables, security tables, order tables or the storage bucket.
- Production may already have storefront migrations 1-3. This must be verified before apply.
- The corrected Phase 9z file must be used for production. The test project must be re-applied and re-verified with the corrected file first.

## 5. Duplicate migration risks

- Do not blindly rerun any migration.
- Each file must be checked against production migration history and current schema before apply.
- `drop policy if exists` and `create or replace` statements make parts of the migration idempotent, but table creation and data seeding still require history checks.
- Phase 7 backfill must run only once. Re-running it may overwrite intended status mappings.
- Phase 9z was applied to the test project in 8 idempotent steps. Production must use the same file, not a partial or manually edited copy.

## 6. Dependencies

- Migration 8 depends on `deliveries` and `stores`.
- Migration 9 depends on base tables such as `stores`.
- Migration 11 depends on migrations 4-10, especially `admin_users`, delivery tables, review tables, promotion tables, order tables, security tables and messaging tables.
- The application depends on `admin_users` being seeded with the two authorized admin emails before Phase 8/9 RPCs work.

## 7. Phase 7 backfill requirements

- Take a verified backup first.
- Record status counts before and after.
- Apply the additive `deliveries` columns.
- Run the four status-to-order-status update statements.
- Verify row count and mapping.
- Do not guess rollback mappings; restore from backup if needed.

## 8. Phase 8 messaging dependencies

- `admin_users` must exist and contain the two admin emails.
- Storage bucket `chat-attachments` must be private with a 4 MB file size limit.
- Realtime tables must have RLS and membership checks.
- Attachment API requires `SUPABASE_SERVICE_ROLE_KEY`.

## 9. Phase 9 security dependencies

- `is_admin()` must be security definer and read `admin_users`.
- Security tables, RPCs, triggers and guards must be applied before hardening.
- Anonymous write grants on Phase 3-9 tables must be revoked.

## 10. Phase 9z hardening requirements

- Use the corrected migration file with review guard status forced to `published`.
- The corrected guard was re-applied and verified live on the isolated test project on 2026-12-24.
- Verify guard triggers and function definitions.
- Verify no literal `true` write policies remain on hardened Phase 3-7 tables.

## 11. Rollback

- Primary rollback: restore the verified database backup and storage copies.
- Additive table rollback: drop new tables in reverse dependency order, only with owner approval.
- Phase 7 column rollback: drop added `deliveries` columns, only with owner approval.
- Function and policy rollback: restore from backup. Do not restore old permissive Phase 3-7 policies.
- Record rollback decision, time, operator and verification.

## 12. Approval gates

1. Export and compare production migration history.
2. Owner approval for backup and migration window.
3. Verified backup and restore test.
4. Re-apply and verify corrected Phase 9z on the isolated test project.
5. Owner approval to apply migrations.
6. Apply migrations one at a time in the documented order.
7. Run post-apply verification.

## 13. Classification

| Item | Classification |
|---|---|
| Migration sequence documentation | PASS |
| Production migration history verified | NOT VERIFIED |
| Production migration applied | PARTIAL: Phase 3-9 applied; Vercel deployment not performed |
| Phase 7 backfill executed | APPLIED (earlier in Phase 11) |
| Rollback plan | PASS |
