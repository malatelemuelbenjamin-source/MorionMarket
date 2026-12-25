# PHASE 11 — SECURITY CLEARANCE REPORT

Date: 2026-12-24
Project: MoryonMarket
Production project ref: `ofetqprrcpomjnrhdfga`
Isolated test project ref: `frogjclbysokffmlulur`

## 1. Overall status

**SECURITY CLEARANCE: CONDITIONALLY BLOCKED.**

Phase 8 and Phase 9 security controls pass on the isolated test project and have been applied to production. The corrected review guard is verified on the test project and its function definition is present in production. The six Phase 1-2 base-table permissive insert policies are now fixed in the reviewed migration `supabase/migrations/20261229_phase10_base_insert_hardening.sql` (prioritizing `deliveries` and `rides`, including their read and update exposure); the migration is prepared but not yet applied to any database.

## 2. Verified security controls

| Control | Classification | Evidence |
|---|---|---|
| Single admin source (`public.admin_users`) | PASS | `is_admin()` is security definer, reads `admin_users`, no email literal. |
| Admin UI gating | PASS | Admin tabs and actions require `isAdmin()`; database enforces `is_admin()`. |
| RLS on migrated tables | PASS | Test project schema check: all RLS enabled. |
| Messaging membership | PASS | Live suite 86/86. |
| Sender spoofing neutralized | PASS | Live suite. |
| Support tickets and internal notes | PASS | Live suite. |
| Attachments: path validation, magic bytes, signed URLs, uploader-only delete | PASS | Live suite and attachment-auth tests. |
| Security events risk capping | PASS | Live suite. |
| Account restriction self-clear denied | PASS | Live suite. |
| Seller trust, risk events, security reports, settings, audit log | PASS | Admin-only writes; hidden from users. |
| Login failure recorder | PASS | Live suite. |
| Environment config audit | PASS | `audit:config` READY. |

## 3. Six Phase 1-2 permissive insert policies

These policies are fixed in the reviewed migration `supabase/migrations/20261229_phase10_base_insert_hardening.sql`. The migration drops the six permissive INSERT policies, replaces them with authenticated and bound versions, adds guard triggers that force initial states (`requested`, empty rider/driver email, `pending`, empty reply fields, server-side scan time) and field validation, tightens deliveries/rides read and update exposure, and revokes anonymous writes where no anonymous workflow exists. The migration is prepared but not yet applied to the test or production project.

| Table / policy | Severity | Main risk | Status |
|---|---|---|---|
| `deliveries / deliveries insert` | High | Fixed in `20261229_phase10_base_insert_hardening.sql`: authenticated buyer bound to JWT, status forced to `requested`, rider_email forced empty, read/update tightened. | FIXED IN MIGRATION (not applied) |
| `rides / rides insert` | High | Fixed in `20261229_phase10_base_insert_hardening.sql`: authenticated buyer bound to JWT, status forced to `requested`, driver_email forced empty, read/update tightened. | FIXED IN MIGRATION (not applied) |
| `store_questions / questions insert` | Medium-High | Fixed in `20261229_phase10_base_insert_hardening.sql`: auth required, asker_email bound to JWT, reply fields forced empty. | FIXED IN MIGRATION (not applied) |
| `reviews / reviews insert` | Medium | Fixed in `20261229_phase10_base_insert_hardening.sql`: auth required, author_email traced to JWT. | FIXED IN MIGRATION (not applied) |
| `store_requests / requests insert` | Medium | Fixed in `20261229_phase10_base_insert_hardening.sql`: status forced to `pending`, field validation. | FIXED IN MIGRATION (not applied) |
| `storefront_qr_scans / qr scans insert` | Low-Medium | Fixed in `20261229_phase10_base_insert_hardening.sql`: anonymous kept, lengths validated, scanned_at forced server-side. | FIXED IN MIGRATION (not applied) |

Recommendation: fix these in a separate, reviewed migration. Prioritize `deliveries` and `rides`, including their read and update policies.

## 4. Corrected Phase 9z review guard

- Migration source file: `supabase/migrations/20261228_phase9z_rls_hardening.sql`.
- Corrected behavior: a non-admin insert with null or invalid status is forced to `published`, matching the Phase 4 CHECK constraint (`published`, `hidden`, `removed`).
- Status, verified purchase, order ID, identity fields and dates remain frozen for non-admin updates.
- Static test: `tests/rules/supabase-rls-hardening.test.js` passes.
- Live verification: PASS. The corrected guard was re-applied directly to the isolated test project on 2026-12-24. A controlled insert with status `hidden`, `verified_purchase = true` and a fake `order_id` returned status `published`, `verified_purchase = false` and `order_id = null`. The test row was removed. `scripts/verify-phase8-9-live.js` then passed 86/86.

## 5. Secrets and configuration

- `config.js` contains only the production Supabase URL and anon key. It is unchanged.
- `.env.test` is gitignored and is not tracked.
- `.env.example` is the only tracked environment template.
- `audit:config`: READY.
- Optional variables are missing but non-blocking: `GEMINI_API_KEY`, `SESSION_SECRET`, `DOWNLOAD_SECRET`, `ADMIN_PASSCODE`.

## 6. Classifications

| Area | Classification |
|---|---|
| Phase 8/9 security on isolated test project | PASS |
| Phase 9z corrected guard in migration source | PASS (static) |
| Phase 9z corrected guard live on test project | PASS |
| Six base-table permissive insert policies | FIXED IN MIGRATION (not applied) |
| Production security policies | APPLIED (Phase 8/9/9z) |
| Secrets handling | PASS |

## 7. Production migration status

Phase 8, Phase 9 and corrected Phase 9z were applied to production on 2026-12-24. Production schema, policy and trigger checks passed. The six Phase 1-2 permissive insert policies are fixed in the reviewed migration `supabase/migrations/20261229_phase10_base_insert_hardening.sql` and remain to be applied to the test and production projects.
