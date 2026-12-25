# PHASE 11 — BASE INSERT MIGRATION REVIEW

## 1. Scope

Reviewed and verified `supabase/migrations/20261229_phase10_base_insert_hardening.sql` on the isolated Supabase test project only.

- Test project ref: `frogjclbysokffmlulur`
- Production project ref: `ofetqprrcpomjnrhdfga` (not touched)
- Migration reviewed: `20261229_phase10_base_insert_hardening.sql`
- Target tables: `deliveries`, `rides`, `reviews`, `store_questions`, `store_requests`, `storefront_qr_scans`

No production database, deployment, commit, or push was performed.

## 2. Environment Safety

- Active Supabase project verified as `frogjclbysokffmlulur` through the connected Supabase account `supabase_metope-immask`.
- A second project (`lkgjxrnlrkznigrsdfyu`) exists in the same account and was not used.
- Production project `ofetqprrcpomjnrhdfga` was not queried or modified.
- `config.js` was not modified.

Result: PASS

## 3. Pre-Application Review

Verified in the migration SQL:

- Every dropped policy is named and exists in the test database before apply: `deliveries insert`, `deliveries read`, `deliveries update`, `rides insert`, `rides read`, `rides update`, `reviews insert`, `questions insert`, `requests insert`, `qr scans insert`.
- New insert policies require authentication or admin for `deliveries`, `rides`, `reviews`, `store_questions`; keep guest insert for `store_requests`; keep anonymous insert for `storefront_qr_scans`.
- Buyer binding uses `lower(coalesce(buyer_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))`.
- New deliveries and rides inserts are forced to `status = 'requested'` and empty rider/driver email.
- `reviews.author_email` is added as an additive non-null column with default `''`.
- `store_questions` reply fields are forced empty on insert.
- `store_requests` is forced to `status = 'pending'`.
- `storefront_qr_scans.scanned_at` is forced to `now()`.
- Field length and amount validation is present.
- Guard functions are `SECURITY DEFINER` with `set search_path = public`.
- Guard function execution is revoked from `public`, `anon`, and `authenticated`.
- Anonymous writes are revoked on `deliveries`, `rides`, `reviews`, and `store_questions`.

Compatibility concerns found and corrected before apply:

1. Review author binding was too weak. The guard set `author_email` only when empty and the policy only required authentication. Corrected so `author_email` is forced to the JWT email for non-admin users and the policy requires the same value.
2. Buyer updates could assign rider/driver identity or change status. Corrected the delivery and ride update guards so a buyer cannot change `rider_email`/`driver_email` or `status`.
3. Anonymous JWT email is empty. Buyer, rider, store-owner, and request-owner comparisons could match empty values. Corrected the affected read/update policies so JWT email must be non-empty before those comparisons.

Result: PASS after correction

## 4. Backup and Reset Procedure

- Baseline row counts for all six tables were `0`.
- Migration history was recorded before apply.
- The migration is additive only: one additive column, policy replacement, functions, triggers, grants. No business row is updated or deleted.
- Rollback is documented in the migration header: restore original policies, drop guard triggers/functions, and drop `reviews.author_email` only if no longer needed.
- A database backup file was not created because no business rows existed in the six target tables and the migration is additive and re-runnable.

Result: PASS

## 5. Verdict

The migration is suitable for isolated application after the corrections above. Production application remains blocked pending owner approval, backup/restore verification, and production smoke tests.
