# Phase 8 & 9 Remediation Report (pre-push audit fixes)

Status: fixes applied and verified with automated tests and an isolated browser smoke.
Not pushed, not deployed, no production migration applied. Waiting for owner approval.

## 1. Files changed

Added:
- `supabase/migrations/20261228_phase9z_rls_hardening.sql` (new forward migration)
- `docs/PHASE8_9_MIGRATION_EXECUTION_PLAN.md`
- `docs/PHASE8_9_REMEDIATION_REPORT.md` (this file)
- `tests/admin-authorization.test.js`
- `tests/security-events.test.js`
- `tests/chat-routing.test.js`
- `tests/gemini.test.js`
- `tests/protected-paths.test.js`
- `tests/data-migration.test.js`
- `tests/frontend-contracts.test.js`
- `tests/rules/supabase-rls-hardening.test.js`
- `tests/rules/sw-assets.test.js`

Modified:
- `supabase/schema.sql` — `admin_users` table and `is_admin()` now read `public.admin_users` (security definer, search_path fixed).
- `data.js` — admin check follows the database session role online; demo list only offline (`DEMO_ADMIN_EMAILS`).
- `db.js` — asks `is_admin` RPC; records login/logout via `comm_rpc_record_security_event`; failed sign-in via `comm_rpc_record_login_failure`; Phase 3-7 tables load in parallel.
- `messages.js` — removed unused hardcoded admin list.
- `chat-backend.js` — admin check via `is_admin_email` RPC (cached, fail closed); health check uses env-first config; Gemini timeout 2 x 10 s + 300 ms (20.3 s under the 30 s Vercel limit); exports test hooks.
- `security.js` — complete admin UI: Account Monitoring actions, Seller Trust form, Risk Events form/actions, Security Reports form/actions, Security Activity (events + audit + manual event), Security Settings editor; all with confirmation and RPC-only writes.
- `api/chat/[...path].js` — delegates to the shared `api/index.js` resolver with prefix `chat`.
- `server.js` — blocks `/tests` and `/docs` static paths.
- `vercel.json` — blocks `/tests` and `/docs` (redirect and rewrite), adds `/scripts` rewrite, bundles `config.js` with the functions.
- `sw.js` — cache `mm-shell-v19`; shell list matches every version in `index.html`; adds `promotions.js`, `analytics.js`, `orders.js`, `messages.js`, `security.js`.
- `package.json` — `test:remediation` and `test:all` scripts.
- `tests/attachment-routes.test.js` — stubs `is_admin_email` RPC for the admin attachment cases.
- `tests/rules/supabase-migration-safety.test.js` — updated for the single admin source and the hardening migration ordering.
- `docs/PHASE8_9_PRODUCTION_READINESS.md`, `docs/PHASE9_PRODUCTION_READINESS.md` — point to the execution plan.

## 2. Security vulnerabilities fixed

- Phase 3 loyalty writes accepted any client (`with check (true)` / `using (true)`): points, stamp cards, stamp transactions, voucher claims, redemptions, audit and account updates now require the store owner, the record owner or an admin.
- Phase 4 review updates used `with check (true)`: owners can edit text but cannot change status, `verified_purchase`, `order_id` or identity fields; a BEFORE trigger recomputes `verified_purchase` from delivered orders. Review report insert requires the reporter email to match the JWT.
- Phase 5 `campaign_events` insert allowed any client: now admin, promotion owner or the event's customer.
- Phase 6 `analytics_events` insert allowed any client: now signed-in users only, existing store, validated event type and metadata size.
- Anonymous write grants revoked on all Phase 3-9 tables.
- Admin list removed from `chat-backend.js` and `messages.js`; admin checks use the database.

## 3. Database policies corrected

All in `supabase/migrations/20261228_phase9z_rls_hardening.sql` (safe to re-run, no data changes):
- Phase 3: `suki accounts insert/update`, `suki points tx insert`, `suki stamp cards insert/update/delete`, `suki stamp tx insert/read`, `suki voucher claims insert/update/delete`, `suki redemptions insert`, `suki audit insert`.
- Phase 4: `product reviews update`, `seller reviews update`, `review reports insert`, plus `phase4_guard_product_review`, `phase4_guard_seller_review` triggers.
- Phase 5: `campaign events insert`.
- Phase 6: `analytics events insert`, plus `phase6_guard_analytics_event` trigger.
- Admin: `is_admin()` reads `public.admin_users`; grants restricted.

## 4. Admin authorization improvements

- One source: `public.admin_users` in `schema.sql` (seeded with the two existing admin accounts, no new accounts).
- RLS and Phase 8/9 RPCs use `is_admin()`, which reads `admin_users`.
- Backend uses `is_admin_email(text)` RPC with the service role; fails closed.
- Frontend asks the `is_admin` RPC for the signed-in session; a stored profile role can no longer mark a user as admin online. Offline demo keeps the old behaviour.

## 5. Phase 9 functionality completed

- Login success, logout, failed sign-in (anonymous-safe, rate limited per email), repeated-failure suspicious login and risk event creation.
- Existing RPCs for account restriction, seller trust, risk review, report resolution and settings are wired to admin buttons/forms with confirmation and audit logging.
- Admin screen tabs: Overview, Account Monitoring, Seller Trust, Fraud Monitoring, Reports & Investigations, Security Activity, Security Settings.

## 6. Vercel routing and configuration status

- `api/chat/*` uses the shared resolver (same as digital/services/jobs/app).
- `/tests`, `/docs`, `/scripts`, `/supabase`, backend scripts and dotfiles are blocked in `server.js` and `vercel.json`.
- `functions.includeFiles` includes `chat-backend.js` and `config.js`.
- Health check reads env first, then `config.js`, and never prints key values.
- Status: PASS by static and mocked tests. Real Vercel deployment NOT VERIFIED (no deploy allowed).

## 7. Supabase integration status

- Hardening migration written and statically tested (no permissive write policy left, all previously permissive Phase 3-7 policies dropped, functions locked down).
- APPLIED to the isolated test project `frogjclbysokffmlulur` only (owner authorized). It is not applied to production.
- The file was applied with the Supabase migration tool in 8 tracked steps because the tool records one version per call:
  `phase9z_1_admin_and_revokes`, `phase9z_2a_suki_accounts_points`, `phase9z_2b_stamp_cards_tx`,
  `phase9z_2c_claims_redemptions_audit`, `phase9z_3a_review_policies_product_guard`, `phase9z_3b_seller_guard_triggers`,
  `phase9z_4_campaign_analytics`, `phase9z_5_login_failure_rpc`.
- Live post-check on the test project: see `docs/PHASE8_9_TEST_PROJECT_APPLY_RESULT.md`.
- Production untouched.

## 8. Automated test results

- `npm run lint`: PASS.
- `npm run test:rules`: PASS (124/124) — includes new hardening and service worker rules, plus the review guard status check.
- `npm run test:attachment-auth`: PASS (69/69) — includes updated admin RPC stub.
- `npm run test:remediation`: PASS (52/52) — admin auth, security events, chat routing, Gemini limits/timeouts, protected paths, local data migration, frontend contracts.
- Live hardening verification on the test project: 86/86 (`scripts/verify-phase8-9-live.js` with local server) plus 25/25 hardening checks (admin source, login failure RPC, anon write denial, analytics guard, points denial, review guard).
- Tests are static or mocked; no test calls production.

## 9. Browser regression results (isolated preview, test project config)

Server: local `server.js` with the test env file and a temporary test `config.js` (restored afterwards, `git diff config.js` empty).

- `/api/chat/health`: `ok: true`, database and storage ready.
- `/tests/...` 403, `/docs/...` 403, `/index.html` 200.
- Public routes render with no console errors: home, stores, digital, services, jobs, storefronts, rewards, orders, messages, support.
- All seven modules loaded: `MMMessages`, `MMSecurity`, `MMSuki`, `MMReviews`, `MMPromotions`, `MMAnalytics`, `MMOrders`.
- Buyer sign-in: ok, role `buyer` from database, `isAdmin()` false; account, messages, support, rewards, orders, promotions, seller, seller orders, seller analytics, seller messages all render, no console errors.
- Admin sign-in: ok, role `admin` from `is_admin` RPC, `isAdmin()` true; 21 admin tabs including Phase 8 and Phase 9; Phase 9 screen shows 7 tabs; Seller Trust and Security Settings forms render; sign-out returns session to null; no console errors.
- Not browser-tested: each Phase 9 RPC submit through the UI buttons (the live suite calls the RPCs directly; UI button clicks were not pressed because they write test DB data). NOT VERIFIED.

## 10. Remaining limitations

- The new hardening migration has been executed on the isolated test project only. Production still needs backup and owner approval (see `docs/PHASE8_9_MIGRATION_EXECUTION_PLAN.md`).
- The review guard status mismatch is fixed in the migration file (non-admin insert status becomes `published`). The test project still runs the first guard revision; re-applying the corrected file on the test project needs owner authorization. See `docs/PHASE8_9_FINAL_CLOSEOUT_REPORT.md`.
- Phase 7 backfill on `deliveries` still needs backup and owner approval.
- Client-side loyalty/review writes remain direct Supabase calls constrained by RLS and triggers, not dedicated server RPCs (kept to preserve existing workflows).
- `digital-backend.js` keeps its own existing admin email constant for the digital portal (pre-existing behaviour, unchanged).
- Vercel deployment and production database state are NOT VERIFIED.
