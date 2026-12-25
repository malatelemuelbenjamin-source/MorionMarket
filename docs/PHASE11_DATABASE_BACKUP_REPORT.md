# PHASE 11 — DATABASE BACKUP REPORT

Date: 2026-12-24
Project: MoryonMarket
Production project ref: `ofetqprrcpomjnrhdfga`
Isolated test project ref: `frogjclbysokffmlulur`

## 1. Overall status

**NOT EXECUTED.**

The backup procedure is prepared and documented. No production backup, restore test or database change has been performed.

## 2. Backup scope

- Database schema.
- Database data.
- Migration history.
- Storage inventory for `chat-attachments` (and any other buckets).
- Environment configuration inventory without secret values.
- Row counts for main business tables.
- Delivery status and order status counts before Phase 7 changes.
- Policy, grant, function, trigger and RLS inventory.

## 3. Required backup steps (not yet run)

1. Confirm the dashboard URL and SQL editor show project ref `ofetqprrcpomjnrhdfga`.
2. Export migration history from `supabase_migrations.schema_migrations`.
3. Record row counts for `stores`, `products`, `deliveries`, `profiles`, `reviews`, `storefront_qr_scans`, plus any existing Phase 3-9 tables.
4. Record `select status, count(*) from public.deliveries group by 1` and `select order_status, count(*) from public.deliveries group by 1`.
5. Export the policy list from `pg_policies`.
6. Record grants, functions, triggers and RLS flags.
7. Create a Supabase dashboard backup or `pg_dump` backup.
8. List all storage objects and record bucket settings.
9. Save environment variable names and shapes without values.
10. Verify the backup can be restored to an isolated project.
11. Record backup ID, timestamp, checksum, operator and restore result.

## 4. Restore test requirement

A backup is not considered valid until it has been restored and checked. The restore test must verify:

- Schema matches the expected tables and policies.
- Row counts match the pre-backup counts.
- Sample reads from stores, products, deliveries, profiles, reviews and messages succeed.
- Functions and triggers exist.
- Storage object count and metadata match.
- Application health check returns `ok: true` against the restored project.

## 5. Rollback procedure

- Stop writes and record the failing check.
- Restore the verified database backup.
- Restore storage copies.
- Verify row counts and sample reads.
- Only with owner approval, drop additive tables in reverse dependency order.
- Only with owner approval, roll back Phase 7 delivery columns using documented statements.
- Do not re-apply old permissive Phase 3-7 policies on production.
- Record rollback decision, time, operator and post-rollback verification.

## 5a. Preparation completed on 2026-12-24

- Isolated test project migration history was exported: 22 tracked migrations, including all `phase9z_*` hardening steps.
- Row-count baseline on the isolated test project: stores 2, products 2, deliveries 0, profiles 2, reviews 0, storefront_qr_scans 0, product_reviews 0, seller_reviews 0, conversations 1, messages 38, support_tickets 9.
- Permissive insert policy check on the isolated test project confirmed exactly six: `deliveries insert`, `reviews insert`, `rides insert`, `questions insert`, `requests insert`, `qr scans insert`.
- `admin_users` count on the isolated test project: 2.
- Corrected Phase 9z review guard was re-applied and verified live on the isolated test project.
- `scripts/verify-phase8-9-live.js` passed 86/86 after the guard update.

Production backup status remains NOT EXECUTED. Production migration history, row counts, storage inventory and restore test are still required.

## 6. Stop conditions

Stop the migration immediately if any of these occur:

- Backup command succeeds but restore test fails.
- Row count mismatch.
- Missing migration history.
- Failed policy, grant, function or trigger check.
- Failed application health check.
- Broken buyer, seller or admin sign-in.

## 7. Classification

| Item | Classification |
|---|---|
| Backup procedure documentation | PASS |
| Production backup created | NOT EXECUTED |
| Restore test | NOT EXECUTED |
| Rollback procedure documentation | PASS |
| Backup readiness for migration | BLOCKED |
