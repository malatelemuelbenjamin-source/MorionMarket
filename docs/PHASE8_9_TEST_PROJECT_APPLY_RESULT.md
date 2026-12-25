# Phase 9z RLS Hardening — Test Project Apply Result

Project: `frogjclbysokffmlulur` (isolated test project, account `supabase_metope-immask`). Production `ofetqprrcpomjnrhdfga` was not touched.
Date: 2026-12-24. Migration file: `supabase/migrations/20261228_phase9z_rls_hardening.sql`.

## How it was applied

The Supabase migration tool accepts one SQL batch per tracked version, so the file was applied in 8 idempotent steps (all with the exact policy, function, trigger and grant statements from the file):

1. `phase9z_1_admin_and_revokes`
2. `phase9z_2a_suki_accounts_points`
3. `phase9z_2b_stamp_cards_tx`
4. `phase9z_2c_claims_redemptions_audit`
5. `phase9z_3a_review_policies_product_guard`
6. `phase9z_3b_seller_guard_triggers`
7. `phase9z_4_campaign_analytics`
8. `phase9z_5_login_failure_rpc`

One parallel attempt for part 2 failed before running because the tool gave two migrations the same version timestamp. It was rolled back by the tool and re-applied alone as `phase9z_2a`.

## Schema checks (read-only SQL after apply)

| Check | Before | After |
|---|---|---|
| Write policies with literal `true` on Phase 3-7 review/loyalty/promo/analytics tables | 17 | 0 |
| Literal `true` write policies on public tables | - | 6 (base tables only: deliveries, reviews, rides, store_questions, store_requests, storefront_qr_scans; unchanged, out of scope) |
| Anon write grants on Phase 3-9 tables | 0 | 0 |
| `is_admin()` security definer | false | true |
| `is_admin()` reads `admin_users` | false | true |
| `admin_users` rows | 2 | 2 |
| `admin_users` RLS | false (table had no RLS, grants revoked) | no client grants: anon/auth/service all false |
| Guard triggers (`product_reviews_guard_trg`, `seller_reviews_guard_trg`, `analytics_events_guard_trg`) | 0 | 3 |
| `comm_rpc_record_login_failure` exists | false | true |
| Execute grant: anon / authenticated / service_role | - | true / true / true |
| Write policies on the 12 hardened Phase 3-7 tables | 17 permissive | 22 ownership-checked, 0 permissive |

Migration history now shows the 8 `phase9z_*` entries.

## Live behaviour checks (test project only, test rows removed afterwards)

- `scripts/verify-phase8-9-live.js` with the local server: 86/86 PASS.
- Hardening checks: 25/25 PASS:
  - anon cannot read `admin_users`; `is_admin()` false for anon and buyer, true for admin.
  - anon can record a login failure; 6 failures create one `suspicious_login` and one `risk_events` row; invalid email rejected.
  - anon analytics and points inserts denied.
  - signed-in analytics insert allowed; invalid event type and oversize metadata rejected by trigger.
  - buyer points insert denied.
  - review guard: forged `verified_purchase` recomputed false and `order_id` cleared on insert; customer can edit stars and text; attempts to change status, `verified_purchase` or `order_id` are frozen on update; anon insert denied; admin can hide a review.
  - buyer cannot read another email's `security_events`.

## Existing automated tests (after apply)

- `npm run lint`: PASS.
- `npm run test:rules`: 124/124 PASS (123 before the added review-guard status test).
- `npm run test:remediation`: 52/52 PASS.
- `npm run test:attachment-auth`: 69/69 PASS.
- Closeout rerun: live suite 86/86 PASS; the same automated suites PASS. See `PHASE8_9_FINAL_CLOSEOUT_REPORT.md`.

## Notes and limits

- Base-table permissive insert policies (Phase 1/2: deliveries, reviews, rides, store_questions, store_requests, storefront_qr_scans) were not changed; they are outside the Phase 3-9 hardening scope and need a separate review.
- Review status guard mismatch (resolved in the migration file on 2026-12-24): the first revision set an unknown status to `pending`, but the Phase 4 CHECK allows only `published`, `hidden`, `removed`. The file now forces a non-admin insert status to `published` and keeps status frozen on update. The test project still runs the first revision of the guard function because no new SQL was authorized after the apply. The corrected file must be re-applied to the test project (owner authorization required) and re-checked before a production apply.
- Production was not touched and remains NOT VERIFIED until backup, approval and apply.
