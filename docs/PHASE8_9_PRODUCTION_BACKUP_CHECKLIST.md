# Phase 8 & 9 — Production Backup and Migration Checklist

Status: PREPARED ONLY. NOT EXECUTED. Nothing in this file has been run on production.
Target (only after explicit owner approval): `ofetqprrcpomjnrhdfga`.
Isolated test project used for verification: `frogjclbysokffmlulur`.
Every box below is unchecked on purpose.

Related files:
- `docs/PHASE8_9_MIGRATION_EXECUTION_PLAN.md` (migration order and rollback notes)
- `docs/PHASE8_9_FINAL_CLOSEOUT_REPORT.md` (current status and open findings)
- `supabase/migrations/` (11 migration files)

## A. Preconditions (all must be true before any production step)

- [ ] Owner wrote explicit approval for the production backup and migration window.
- [ ] Owner named the operator and the rollback decision maker.
- [ ] The corrected `20261228_phase9z_rls_hardening.sql` was re-applied on the isolated test project `frogjclbysokffmlulur` (owner authorization) and the review guard live check passed.
- [ ] Latest automated checks pass on the same commit candidate: lint, rules, remediation, attachment auth.
- [ ] Maintenance window agreed; users warned of short write freeze.
- [ ] Backup storage location and encryption/key owner agreed.
- [ ] Rollback path and stop conditions agreed (see section G).

## B. Record the current production state (read-only, before backup)

- [ ] Confirm the project ref is `ofetqprrcpomjnrhdfga` in the Supabase dashboard URL and SQL editor.
- [ ] Export migration history (`supabase_migrations.schema_migrations`) and save it as a file.
- [ ] Record row counts for the main tables: `stores`, `products`, `deliveries`, `profiles`, `reviews`, `storefront_qr_scans`, plus any Phase 3-9 table that already exists.
- [ ] Record `select status, count(*) from public.deliveries group by 1 order by 1;` and `select order_status, count(*) from public.deliveries group by 1 order by 1;` (before Phase 7 add).
- [ ] Save the policy list (`select * from pg_policies where schemaname = 'public' order by tablename, policyname;`).
- [ ] Record storage buckets and object counts for `chat-attachments` and `store-photos`.
- [ ] Record environment variable names only in the change record. Never write secret values in a document, ticket or chat.
- [ ] Record the operator name, date and UTC time of this snapshot.

## C. Full backup (do not migrate without it)

- [ ] Database backup: run a Supabase on-demand backup (Dashboard -> Database -> Backups) or a full `pg_dump` (schema + data). Include the `public` schema and, where available, `auth`, `storage` metadata and migration history. Never print the connection string or password.
- [ ] Confirm the backup finished and note the backup ID, file size, timestamp, checksum and retention date.
- [ ] Keep a second copy in a separate location, encrypted.
- [ ] Storage backup: export or copy all objects in `chat-attachments` (private, 4 MB limit) and `store-photos` (public). Record object counts before and after the copy.
- [ ] Auth backup: confirm `auth.users` is included in the database backup (or export it separately). Record the user count. Record auth settings (providers, email confirmation, JWT expiry) without secrets.
- [ ] Project config snapshot: env var names, realtime publication table list, bucket IDs/public flags/limits, function count.
- [ ] Sign-off: backup ID and timestamp recorded in the change record.

## D. Verify the backup can be restored (before touching production)

- [ ] Restore the backup into a scratch project or local PostgreSQL instance. Do not restore over production.
- [ ] Check the restored migration history matches section B.
- [ ] Check restored row counts match section B for the main tables.
- [ ] Run sample reads: one store, one product, one delivery, one review.
- [ ] Record restore result, duration and any error.
- [ ] Stop here if the restore does not work.

## E. Migration apply order (one file at a time; stop on any error)

Apply only after sections A-D are complete. Order and details are in `docs/PHASE8_9_MIGRATION_EXECUTION_PLAN.md`.

- [ ] Freeze writes or announce the maintenance window.
- [ ] 1. `20261220_smart_storefront.sql` (record: already live? verify history; skip only if the history row exists and schema matches)
- [ ] 2. `20261220_storefront_docs_rls.sql`
- [ ] 3. `20261221_smart_qr_nfc.sql`
- [ ] 4. `20261222_suki_rewards.sql`
- [ ] 5. `20261223_phase4_reviews.sql`
- [ ] 6. `20261224_phase5_promotions.sql`
- [ ] 7. `20261225_phase6_analytics.sql`
- [ ] 8. `20261226_phase7_orders.sql` — adds columns to `deliveries` and backfills `order_status`; compare the section B counts before and after. Owner approval was required for this backfill.
- [ ] 9. `20261227_phase8_messaging.sql`
- [ ] 10. `20261228_phase9_security.sql`
- [ ] 11. `20261228_phase9z_rls_hardening.sql` — use the corrected file (review guard forces `published` on non-admin insert). Apply last.
- [ ] After each file, record file name, migration version/timestamp, operator, result and duration.
- [ ] On any unexpected error: stop, do not run later files, go to section G.

## F. Post-apply verification (read-only SQL + smoke)

- [ ] Migration history lists all applied files once.
- [ ] RLS is enabled on all Phase 3-9 tables.
- [ ] No write policy with `qual = 'true'` or `with_check = 'true'` remains on Phase 3-7 tables. Confirm the known 6 base-table exceptions remain unchanged: `deliveries insert`, `reviews insert`, `rides insert`, `questions insert`, `requests insert`, `qr scans insert` (documented in the closeout report; not part of this migration).
- [ ] `anon` has no INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER grant on Phase 3-9 tables.
- [ ] `admin_users` has exactly the 2 authorized admin emails and no client grants.
- [ ] `is_admin()` is SECURITY DEFINER with `search_path = public` and reads `public.admin_users`.
- [ ] `is_admin_email`, `comm_rpc_record_login_failure`, `phase4_guard_product_review`, `phase4_guard_seller_review`, `phase6_guard_analytics_event` exist, are SECURITY DEFINER with fixed `search_path`, and their grants match the migration.
- [ ] Triggers exist: `product_reviews_guard_trg`, `seller_reviews_guard_trg`, `analytics_events_guard_trg`.
- [ ] Review guard live check (write a temporary review, then delete it as admin or use the service role): a forged `verified_purchase`/`order_id` is cleared; customer text/stars edit works; status cannot be changed by the customer; admin can hide.
- [ ] `chat-attachments` bucket is private with a 4 MB file size limit.
- [ ] Phase 7 check: `deliveries` row count matches section B; the status-to-order_status mapping matches the expected backfill; no row was deleted.
- [ ] Health check: `GET /api/chat/health` returns `ok: true` without any key values.
- [ ] Public pages load with no console errors (home, stores, storefronts, etc.).
- [ ] Buyer sign-in succeeds and shows no admin access.
- [ ] Admin sign-in succeeds, shows admin tabs, and sign-out clears the session.
- [ ] Do NOT run `scripts/verify-phase8-9-live.js` against production; it refuses any project except `frogjclbysokffmlulur`.
- [ ] Record every check result (PASS/FAIL) in the change record.

## G. Rollback plan

- [ ] Trigger conditions agreed in advance (for example: failed verification, data mismatch, broken sign-in, broken admin access).
- [ ] First action: pause writes and record the failing check.
- [ ] Primary rollback: restore the verified database backup from section C and the storage copies from section C. Confirm row counts and sample reads.
- [ ] Additive table rollback (only with owner approval): drop new tables in reverse dependency order; never drop base tables.
- [ ] Phase 7 column rollback (only with owner approval): drop the added `deliveries` columns with the documented statements in the execution plan.
- [ ] Function and policy rollback: restore from the backup. Do not re-apply the old permissive Phase 3-7 policies on production (they reopen the fixed vulnerabilities).
- [ ] Record the rollback decision, time, operator and post-rollback verification.
- [ ] Announce service status to users.

## H. Sign-off template (fill during execution, not now)

| Item | Value |
|---|---|
| Owner approval (date/time, wording) | |
| Operator / rollback decision maker | |
| Production project ref | `ofetqprrcpomjnrhdfga` |
| Maintenance window start / end (UTC) | |
| Backup ID / timestamp / checksum | |
| Restore test result | |
| Migration results (11 files) | |
| Post-apply verification result | |
| Rollback needed? | yes / no |
| Final status and notes | |

Prepared on 2026-12-24. Not executed. Production was not touched.
