# Phase 8.2.6 — SQL Hardening Audit and Test Results

Status: **audit and static test report. Migration NOT applied. No live database was changed, no production SQL was run, and nothing was committed or pushed.**
Scope: `supabase/migrations/20261227_phase8_messaging.sql` and the new static test file
`tests/rules/supabase-phase8-2-6-hardening.test.js`.

> Phase 8.2.6 work is complete in the working tree only. The 8.2.5 report
> (`docs/PHASE8_PREAPPLY_VERIFICATION.md`) and the 8.2.4 runbook
> (`docs/PHASE8_MIGRATION_SAFETY_AUDIT.md`) are preserved; this file adds what 8.2.6
> changed and its evidence. The decision remains **NO-GO for production apply** until
> the live checks in section 9 are run by the owner.

## 1. What 8.2.6 changed in the migration

No new admin account and no change to `public.is_admin()` or to any Phase 1–7 table.
The migration stays additive and stays last in filename order (`20261227_phase8_messaging.sql`).

1. **One admin source (`public.admin_users`).**
   - New table `public.admin_users (email text primary key)`.
   - `insert into public.admin_users (email) values ('lemuelbenjamin.malate@gmail.com'), ('lemuebenjamin.malate@gmail.com') on conflict (email) do nothing;` — exactly the two existing accounts, no new ones.
   - New scalar helper `public.is_admin_email(p_email text)` — `language sql`, `stable`, `security definer`, `set search_path = public`, single `select exists (...)` lookup, no table grants.
2. **Support notification loop** now iterates `for v_admin_email in select email from public.admin_users loop` instead of an inline `array[...]`.
3. **Assignment guard moved to the top of `support_tickets_before_update`**, before any immutable-field reset. It normalizes `assigned_to` (trim + lowercase) and raises `Support tickets can only be assigned to an admin account.` when the value is not a row in `admin_users`.
4. **Service-role support inserts disabled.** `support_messages_before_insert` raises
   `Service-role support message inserts are disabled.` before any sender assignment or write. The app has no service-role support write, so the normal user flow is unchanged.
5. **Two independent internal-note gates** inside `if coalesce(new.is_internal, false) then`:
   - `if not public.is_admin() then raise ... 'Only admins can add internal notes.'`
   - `if not public.is_admin_email(new.sender_email) then raise ... 'Only admins can add internal notes.'`
6. **Immutable message fields via a new trigger.** `support_messages_before_update()` freezes `is_internal`, `sender_email`, `ticket_id`, `client_id` and `created_at`; trigger `support_messages_before_update_trg` is created and its EXECUTE is revoked from `public, anon, authenticated`.
7. **Privileges.** `is_admin_email` and all functions are revoked from `public`/`anon` and granted to `authenticated, service_role`; `admin_users` has no table grants to anyone (revoked from `public, anon, authenticated, service_role`); trigger functions are not executable by clients.
8. **`message_reports` retention (unchanged policy, documented).** No delete policy, no delete RPC, no `delete from`. Comment records archive-first, service-role-only purge after an owner-approved window.

Exact files touched: `supabase/migrations/20261227_phase8_messaging.sql` (uncommitted),
`tests/rules/supabase-phase8-2-6-hardening.test.js` (new, 21 tests),
`tests/rules/supabase-migration-safety.test.js`,
`tests/rules/supabase-messaging-rls.test.js`,
`tests/supabase-security.test.js`,
`docs/PHASE8_PREAPPLY_VERIFICATION.md`,
`docs/PHASE8_MIGRATION_SAFETY_AUDIT.md`,
`docs/PHASE8_SUPABASE_MIGRATION.md`,
this file.

## 2. Exact SQL issues found and fixes applied

| # | Issue (evidence) | Severity | Fix in 8.2.6 | Test |
| --- | --- | --- | --- | --- |
| 1 | Admin list duplicated: `support_messages_after_insert` loop over `array[...]`, `support_tickets_before_update` `not in (...)`, plus `public.is_admin()` and two app copies | High (drift risk) | `admin_users` + `is_admin_email`; loop and guard read the table | `uses admin_users in the notification loop and the assignment guard, not inline arrays` |
| 2 | Service-role support write could spoof `sender_email` (including an admin) and could never be `sender_role = 'admin'`; internal notes rejected | High (latent, no app route) | Service-role insert raises before sender assignment | `rejects service_role support inserts before any sender handling` |
| 3 | Internal-note check used only `is_admin()`, one gate | Medium | Second gate on `is_admin_email(sender_email)` | `blocks internal notes with two independent gates` |
| 4 | Message sender/link/internal flag mutable by update (admin-only update policy existed, but no freeze) | Medium | `support_messages_before_update` + trigger | `has a before-update trigger that freezes ...` |
| 5 | Assignment guard was after immutable resets, so a rejected assignment could still depend on later ordering; no trim/lowercase | Medium | Guard moved first, normalizes `assigned_to` | `checks the assignee ... before any field reset`, `still blocks assignment ...` |
| 6 | `message_reports` had no retention policy text; nothing prevented a future delete path | Low (no defect) | Comment documents no client delete, archive-first, service-role-only purge | `has no client delete policy ...`, `documents that retention purge ...` |
| 7 | Trigger functions were executable by `authenticated` after creation | Medium | `revoke all` on all trigger functions; no grants | `never grants execute on trigger functions ...` |
| 8 | `admin_users` would be readable by default via table grants if created by `create table` without revokes | Medium | `revoke all ... from public/anon/authenticated/service_role`, no table grants | `revokes and grants the new helper privileges ...`, `grants no table privileges ...` |
| 9 | Test helper `functionBody` could not match (regex built with doubled backslashes / stray `$` group end) | Test defect | Rewritten to locate the definition and slice to the closing `$$;` (charCode(36)); `functionBlocks()` rewritten with an indexOf loop and a computed prefix length | All 21 pass |

No SQL syntax, table, column or ordering change was made for compatibility: the migration
still only alters its own new tables, drops only its own named policies, and does not
recreate, rename, truncate or delete any table, function or data.

## 3. Test results (actual, 2026-12-23)

| Command | Type | Result |
| --- | --- | --- |
| `node --test tests/rules/supabase-phase8-2-6-hardening.test.js` | Local static | **21 tests, 21 pass, 0 fail** |
| `npm run test:rules` | Local static (all rule files) | **89 tests, 89 pass, 0 fail** |
| `npm run test:attachment-auth` | Local, stubbed Supabase fetch | **69 tests, 69 pass, 0 fail** |
| `npm run test:chat` | Local combined (`test:attachment-auth` + `test:rules`) | exit 0 |
| `npm run lint` | Local syntax (`node --check` on every JS file) | exit 0, no output |
| `node --check` on the 8.2.6 test file | Local syntax | pass |
| `npm run check:schema` | Live Supabase read-only | `Schema check passed: 83 tables, 172 policies` |
| `npm run audit:config` | Local env audit | `Result: READY`, exit 0 |
| `npm run audit:attachments` | Local orphan Storage scan | not run in 8.2.6 |
| Live apply / live RLS / live Realtime / live Storage | **Not run** | blocked: no apply, no credentials |

The 21 tests cover: one `admin_users` table with exactly the two accounts; one `is_admin_email`
helper (scalar, `security definer`, `stable`, `search_path = public`, `select exists`, `lower(email) = lower(coalesce(p_email,''))`);
`admin_users` used in the notification loop and assignment guard, no `unnest(array[...])`;
no second admin source (no `create or replace function public.is_admin`, no email literals outside the two insert rows);
helper privileges revoked from `public`/`anon` and granted only to `authenticated, service_role`;
`admin_users` revoked from all four roles;
service-role rejection before sender assignment and before any insert;
non-admin `is_internal` forced off and `sender_role` derived from identity;
two independent internal-note gates and no combined single-line form;
4 MB/type rules and no attachments on internal notes;
`support_messages_before_update` freezing five immutable fields and its trigger;
no EXECUTE grants on any trigger function;
assignment guard before field resets and blocking non-admin assignees;
immutable ticket fields and `closed_at` behavior;
no delete policy/delete RPC/`delete from` on reports, and the resolve RPC writes audit rows with `resolved_by = case`;
retention comment mentions no client delete, service role and archive;
no table-level `GRANT ALL` to `public`, `authenticated` or `service_role`;
no table-level grants at all in the migration;
every `SECURITY DEFINER` definition in the expected set (21) with locked `search_path`;
exactly one `admin_users` table, one `is_admin_email` definition and one insert.

Earlier full runs from 8.2.5 are superseded for `test:rules`: it was 68/68 before 8.2.6 and is
89/89 after adding the 21-test file.

## 4. What the tests do not prove

Static tests read the SQL file. They do not execute it and do not prove:

- that the migration applies cleanly on a Supabase project (no `psql`, no `DATABASE_URL`, no live credentials in this environment);
- live RLS behavior for the new policies, including the `support_messages read` non-internal filter and the report/notification policies;
- live Realtime publication membership and private-channel policy behavior;
- live Storage bucket settings and the `chat attachments read` policy under real sessions;
- that `public.is_admin()` on the live instance matches `supabase/schema.sql` (the live definition was not read here);
- that `admin_users` inserts are idempotent in practice on a project where the emails already exist (the `on conflict do nothing` is static).

`npm run check:schema` is the only live call in this phase. It is read-only and reports
83 tables / 172 policies with all RLS enabled, matching `supabase/schema.sql`.

## 5. Remaining live verification (owner, before apply)

1. Take and verify a backup; record dump hash, archive check, baseline counts (83 tables / 172 policies), Storage inventory and a Git/Vercel checkpoint outside Git.
2. Read-only SQL checks: `public.is_admin()` definition and its two emails; no `CREATE` on `public` for `anon`/`authenticated`; `realtime.messages` exists; publication and policy state; no naming conflicts.
3. Confirm assumptions: store `owner_email` values, JWT `email` claims, no old Firebase chat data.
4. Apply the migration only in a non-production/test project first (or after the owner's approval), then run the post-migration verification queries in `docs/PHASE8_MIGRATION_SAFETY_AUDIT.md` section 4.
5. Live RLS tests with two signed-in test accounts: customer reply, admin reply, admin internal note, non-admin internal note attempt (must be rejected), non-admin assignment attempt (must be rejected), immutable-field edit attempts (must be rejected), report create/resolve, notification read/update/delete.
6. Live Realtime: two-browser message delivery and privacy, typing/presence on `conv:`/`support:` channels.
7. Live Storage: 4 MB rejection, MIME rejection, uploader-only delete, signed URL expiry, orphan scan (`npm run audit:attachments`).
8. Deploy and check `GET /api/chat/health` → `ok: true`, `messagingTablesReady: true`, `storageBucketReady: true`.
9. Rollback path rehearsed: the rollback list in `docs/PHASE8_SUPABASE_MIGRATION.md` section 7 now includes the new items
   `drop trigger if exists support_messages_before_update_trg on public.support_messages;`,
   `drop function if exists public.support_messages_before_update() cascade;`,
   `drop function if exists public.is_admin_email(text);`, and
   `drop table if exists public.admin_users;`.
   The same additions are recorded in `docs/PHASE8_MIGRATION_SAFETY_AUDIT.md` section 5.
   The order matters: the trigger must be dropped before its function.
10. Do not start Phase 9; do not add service-role support writes after apply without a separate owner-approved identity fix and a test-project test.

## 6. Backup status

No backup was created, verified or restored in 8.2.6. No production SQL was executed. The migration
remains unapplied, so no rollback is needed yet. The 8.2.5 report already states that a backup is a
prerequisite; this audit does not mark it done.

## 7. GO / NO-GO decision

**NO-GO for production apply.**

Reasons:
- The migration is not applied and no live verification was possible; static evidence cannot replace it.
- Backup not created or verified.
- Live `is_admin()`, `public` CREATE privileges, Realtime/Storage state and naming conflicts not checked.
- No live RLS/Realtime/Storage evidence for the new policies or the new triggers.

**Conditional GO** only after the owner: creates and verifies a backup and records the baseline; runs
the read-only checks in section 5.1–5.3 without unexpected results; applies in a test project and passes
section 5.4–5.8; and confirms the app has no service-role support write and that the new rollback items
are available. Then a separate go decision for production can be made. No apply, commit or push was done.