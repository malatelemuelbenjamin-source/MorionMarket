# Phase 8 & 9 — Final Closeout Report

Date: 2026-12-24
Repo/branch: `morionmarket/`, branch `main` (uncommitted changes)
Test project: `frogjclbysokffmlulur`
Production project: `ofetqprrcpomjnrhdfga` — NOT TOUCHED

Restrictions kept during this closeout:
- No production Supabase access or change.
- No deploy, no push, no commit, no additional migration applied.
- `config.js` not modified (`git diff config.js` is empty).
- No existing feature removed.

## 1. Closeout tasks — result

| # | Task | Result |
|---|------|--------|
| 1 | Resolve review status trigger and CHECK mismatch | DONE in the migration file + static test; test project still runs the first guard revision (re-apply not authorized) |
| 2 | Audit the 6 Phase 1-2 permissive insert policies | DONE (static audit; findings below, no change applied) |
| 3 | Confirm no regression to existing workflows | PASS by automated suites and live suite; browser smoke from the remediation run remains the last UI check; UI not clicked again in this closeout |
| 4 | Verify Phase 8-9 migrations in the execution plan | PASS (all 3 files listed in rows 9-11 of the plan) |
| 5 | Prepare production backup and migration checklist | DONE in `docs/PHASE8_9_PRODUCTION_BACKUP_CHECKLIST.md`; NOT EXECUTED |
| 6 | Final Git change summary and full diff inspection | DONE (section 7); nothing committed or staged |
| 7 | Run all safe automated tests again | PASS (section 8) |

## 2. Review status trigger and CHECK mismatch — resolved in source

Problem: the first revision of the review guards set an invalid status to `pending`, but `product_reviews` and `seller_reviews` CHECK constraints allow only `published`, `hidden`, `removed`. A non-admin insert with another status was rejected by the CHECK (fail closed), but the guard value did not match the schema.

Fix in `supabase/migrations/20261228_phase9z_rls_hardening.sql`:
- `phase4_guard_product_review()` and `phase4_guard_seller_review()` now set a non-admin INSERT status to `published` when it is null or not `published`. A client cannot self-hide, self-remove or forge another status.
- UPDATE path is unchanged: status, `verified_purchase`, `order_id`, identity fields and dates stay frozen for non-admins.
- New static test in `tests/rules/supabase-rls-hardening.test.js`: "review guard status values match the Phase 4 CHECK constraint". It reads the allowed values from the Phase 4 migration and fails if any guard sets a status outside them.

Verification:
- Local file: tested by `npm run test:rules` (124/124 PASS).
- Test project DB: still has the first guard revision from the 8-step apply (`pending`). No SQL was run on the database during this closeout because new SQL was not authorized.
- Therefore: corrected guard is NOT VERIFIED live on the test project yet. Re-applying the corrected hardening file on `frogjclbysokffmlulur` needs owner authorization. Production must use the corrected file.

## 3. Audit of the six Phase 1-2 permissive insert policies

Source: `supabase/schema.sql` (policies) and `supabase/migrations/20261221_smart_qr_nfc.sql` (`qr scans insert`). The test-project schema check after the hardening apply confirmed exactly these 6 literal `true` write policies remain. They are outside the Phase 3-9 hardening scope. No change was applied.

| Table | Policy | Current rule | Main risk | Severity | Recommended fix (separate change) |
|---|---|---|---|---|---|
| `reviews` (base store reviews) | `reviews insert` | `WITH CHECK (true)` | The table has no user email column. Anyone can post reviews with any name and any store, unlimited rows. No spoofing of a specific account is possible because there is no account field, but review spam and rating manipulation are easy. | Medium | Require a signed-in user and bind the row to the JWT email (add an email column or use an RPC); add rate limits. |
| `store_questions` | `questions insert` | `WITH CHECK (true)` | Any caller can insert any column, including `asker_email`, `reply`, `replied_by` and `replied_at`. A caller can forge a question from another email or pre-fill a fake seller reply on any store. | Medium-High | Require authentication and `lower(asker_email) = lower(jwt email)` (or force the email from the JWT); force `reply`, `replied_by`, `replied_at` empty on insert with a trigger or column grants. |
| `store_requests` | `requests insert` | `WITH CHECK (true)` | Public form is intended, but the client can set `status = 'approved'` (CHECK allows `pending`, `approved`, `declined`). Spam and forged "approved" requests are possible. Admin still has to act on the row, and update/delete are admin-only. | Medium | Add `status = 'pending'` to the policy or force it in a trigger; add input length checks and rate limiting. |
| `deliveries` | `deliveries insert` | `WITH CHECK (true)` | Anyone can insert any status (`requested` to `delivered`), any `buyer_email`, `rider_email`, `fee` and `total` for any store. No link to the signed-in buyer. Related gap on the same table: the read policy exposes all `status = 'requested'` rows (buyer name, phone, address, town) to every caller, and the update policy lets any caller update requested rows. | High | Require authenticated buyer and `lower(buyer_email) = lower(jwt email)`; force `status = 'requested'` and empty `rider_email` on insert; compute fees/server fields in an RPC. Review the read/update policies in a separate migration. |
| `rides` | `rides insert` | `WITH CHECK (true)` | Anyone can insert any status (`requested` to `done`), any `buyer_email`, `driver_email` and `fare`. Related gap: read policy exposes all `requested` rows (buyer name, phone, towns); update policy lets any caller change requested rows. | High | Same as deliveries: authenticated buyer binding, force `status = 'requested'` and empty `driver_email`; review read/update policies. |
| `storefront_qr_scans` | `qr scans insert` | `WITH CHECK (true)` | Deliberate anonymous scan recording (Phase 2 design, comment says no personal data). Any caller can set any `store_id` (must exist), `scanned_at`, `visitor_hash`, `device`, `source`, with unlimited rows. Risk is scan-count inflation and storage growth. Read is owner/admin only; delete is admin only. | Low-Medium | Keep anonymous insert if the scan flow needs it, but validate lengths, force `scanned_at` on the server, and add a rate limit or aggregate through an RPC. |

Summary of remaining findings:
- 6 permissive base-table insert policies are open (above).
- 2 of them (`deliveries`, `rides`) also have adjacent read/update policy exposure that raises the combined risk to High.
- Test project still has the first review guard revision (`pending` assignment) until the corrected file is re-applied with authorization.
- Phase 8.26 audit items and the Phase 3-7 RLS repairs remain fixed as reported earlier.

## 4. No regression to existing workflows

Evidence from this closeout:
- `npm run lint`: exit 0.
- `npm run test:rules`: 124/124 PASS (includes the new review guard status check).
- `npm run test:remediation`: 52/52 PASS (admin source, security events, chat routing, Gemini timeouts, protected paths, local data migration, frontend contracts).
- `npm run test:attachment-auth`: 69/69 PASS.
- `scripts/verify-phase8-9-live.js` against the isolated test project with local server: 86/86 PASS, exit 0. This run covered Phase 8 messaging, Phase 9 security RPCs, attachment upload/signed URL/delete, admin/user/anon access, and the review/analytics/security checks.
- The live suite added tagged test activity to the isolated test project (conversations/messages/tickets/events). It does not touch production.

Not rerun in this closeout:
- Browser smoke. No UI code changed in this closeout (only the hardening guard, one test, and docs). The earlier isolated-preview browser smoke is the last UI evidence: public routes, buyer sign-in, admin sign-in (21 admin tabs, Phase 9 screen 7 tabs), sign-out, no console errors. Each Phase 9 admin button submit against live data is still NOT VERIFIED in the browser; the RPCs were verified directly by the live suite.

## 5. Phase 8-9 migration documentation check

`docs/PHASE8_9_MIGRATION_EXECUTION_PLAN.md` lists all 11 migration files in order. Phase 8-9 files are present:
- Phase 8: `20261227_phase8_messaging.sql` — row 9.
- Phase 9: `20261228_phase9_security.sql` — row 10.
- Phase 9z hardening: `20261228_phase9z_rls_hardening.sql` — row 11 (last, corrected review guard noted).
- Dependency notes, Phase 7 `deliveries` backfill warning, verification SQL (one invalid snippet fixed to `pg_get_functiondef('public.is_admin()'::regprocedure)`), rollback notes and the backup checklist link are in the plan.

Result: PASS.

## 6. Production backup and migration checklist

File: `docs/PHASE8_9_PRODUCTION_BACKUP_CHECKLIST.md`.
Status: PREPARED, NOT EXECUTED. All boxes are empty.
It covers: preconditions and approvals, read-only state snapshot, full database/auth/storage backup with checksum, restore test on a scratch instance, 11-file apply order with Phase 7 backfill check, post-apply verification SQL and smoke, rollback plan, and a sign-off table.

Production was not contacted or changed in this closeout.

## 7. Final Git change summary (uncommitted, inspected)

Branch `main`, base commit `21b20a0` (`feat(phase8-9): add chat API routes, UI wiring, migrations and tests`). No staging, commit or push was done.

Tracked modifications (15 files, +472 / -127 lines in tracked files):
- `api/chat/[...path].js` — delegates to the shared API resolver with prefix `chat`.
- `chat-backend.js` — DB admin check via `is_admin_email` RPC (cached, fail closed), env-first health check, Gemini timeout 10 s x 2 + 300 ms, test exports.
- `data.js` — online admin role from DB session; demo admin list offline only.
- `db.js` — `is_admin` RPC, security event RPCs, anonymous-safe login failure RPC, parallel Phase 3-7 loading.
- `messages.js` — removed hardcoded admin list.
- `security.js` — complete Phase 9 admin UI (7 tabs, RPC forms, confirm, toasts).
- `server.js` — blocks `/tests` and `/docs`.
- `vercel.json` — blocks `/tests`, `/docs`; `/scripts` rewrite; includes `config.js` in functions.
- `sw.js` — cache `mm-shell-v19` and synced shell assets.
- `package.json` — `test:remediation` and `test:all` scripts.
- `supabase/schema.sql` — `admin_users` single source, `is_admin()` security definer reading it, grants locked down.
- `docs/PHASE8_9_PRODUCTION_READINESS.md`, `docs/PHASE9_PRODUCTION_READINESS.md` — remediation notes and corrected-guard warning.
- `tests/attachment-routes.test.js` — `is_admin_email` RPC stub.
- `tests/rules/supabase-migration-safety.test.js` — single admin source and hardening ordering checks.

New untracked files:
- `supabase/migrations/20261228_phase9z_rls_hardening.sql` (review guard corrected in this closeout).
- Docs: `PHASE8_9_MIGRATION_EXECUTION_PLAN.md`, `PHASE8_9_REMEDIATION_REPORT.md`, `PHASE8_9_TEST_PROJECT_APPLY_RESULT.md`, `PHASE8_9_PRODUCTION_BACKUP_CHECKLIST.md`, `PHASE8_9_FINAL_CLOSEOUT_REPORT.md`.
- Tests: `tests/admin-authorization.test.js`, `chat-routing.test.js`, `data-migration.test.js`, `frontend-contracts.test.js`, `gemini.test.js`, `protected-paths.test.js`, `security-events.test.js`, `tests/rules/supabase-rls-hardening.test.js`, `tests/rules/sw-assets.test.js`.

Inspected: every modified tracked file and every new file. `config.js` is clean.

## 8. Automated test run (2026-12-24, final)

| Check | Result | Exit code |
|---|---|---|
| `npm run lint` | PASS | 0 |
| `npm run test:rules` | 124/124 PASS | 0 |
| `npm run test:remediation` | 52/52 PASS | 0 |
| `npm run test:attachment-auth` | 69/69 PASS | 0 |
| `scripts/verify-phase8-9-live.js` (isolated test project) | 86/86 PASS | 0 |

All suites except the live suite are static or mocked and use no network. The live suite ran only against `frogjclbysokffmlulur`.

## 9. Final classifications

| Area | Classification | Reason |
|---|---|---|
| Test-project verification | PASS for the applied revision; 1 open item | Live 86/86, schema checks from the apply, and all automated suites pass. The corrected review guard is fixed in source and covered by a static test, but it is NOT VERIFIED live on the test project until the corrected file is re-applied with authorization. |
| Remaining security findings | OPEN | 6 Phase 1-2 permissive insert policies remain (2 rated High because of related read/update exposure on `deliveries`/`rides`). Review guard applied-state mismatch remains until the authorized test re-apply. |
| Production migration readiness | BLOCKED / NOT READY TO APPLY | Needs: verified backup + restore test, explicit owner approval, corrected hardening file applied and re-verified on the test project, then apply in order. Nothing executed on production. |
| Vercel deployment readiness | NOT VERIFIED | No deploy was allowed or attempted. Routing, function config, health check, path blocking and Gemini timeout budget pass static and mocked tests only. |
| Git readiness | UNCOMMITTED — ready for owner review | All changes inspected; `config.js` clean; no commit, push or deploy. Owner decision needed on commit grouping and message. |

Stop point: Phase 10 is not started. Waiting for owner approval on: (a) re-applying the corrected hardening file to the test project and re-verifying the review guard, (b) fixing the 6 base-table policies in a separate change, (c) committing the changes, (d) production backup and migration, (e) Vercel deploy, (f) Phase 10.
