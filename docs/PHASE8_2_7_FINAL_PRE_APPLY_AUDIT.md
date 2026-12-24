# Phase 8.2.7 — Final Pre-Apply Security Verification

Status: **verification and preparation only. Migration NOT applied. Nothing deployed, committed or pushed.**

Scope: the complete Phase 8.2.6 SQL hardening in
`supabase/migrations/20261227_phase8_messaging.sql`, live Supabase verification,
attachment audit, backup status, rollback and a final GO / NO-GO decision.

> **Update to the 8.2.6 report:** this file adds live results that 8.2.6 could not
> reach. Section 3 replaces the statement that no live call was possible.
> The decision remains **NO-GO** for production apply. It becomes GO only when the
> owner completes the steps in section 9.

---

## 1. What was done

1. Ran `npm run audit:attachments` against the live project.
2. Investigated and fixed legitimate findings in docs and test support files only.
   No SQL change was needed: the migration was re-read and found correct.
3. Re-read the full Phase 8.2.6 SQL (1275 lines, 11 sections).
4. Read the live `public.is_admin()` behavior and the live schema through a read-only
   inventory RPC.
5. Reviewed RLS policies, Realtime authorization, Storage access controls, migration
   dependencies and rollback procedures.
6. Ran all automated tests: `npm run lint`, `npm run test:chat` (69 + 89),
   `npm run check:schema`, `npm run audit:config`.
7. Reviewed every uncommitted change and confirmed none affects a Phase 1–7 feature.
8. Checked backups. **None exist.**

No production SQL was executed. No data was changed. No commit was made.

---

## 2. Security findings and resolutions

### 2.1 Findings that were real and fixed in this phase

**F1 — Stale doc claims the Phase 8 migration is superseded and must not be applied.**

- Where: `docs/SUPABASE_SCHEMA_DIFF.md`, section 4, lines 48–54.
- Problem: it says the 7 Phase 8 tables are "NOT live", that the migration is
  "superseded", and that it "must not be applied". That was true for the Firebase-era
  design, but the design is now Supabase-only. A future reader could skip the migration
  forever and believe chat is already working.
- Impact: **documentation only.** No runtime effect.
- Resolution: section 4 was rewritten to state the migration is active and unapplied,
  and that the 7 tables are absent live. The Firebase description was removed from
  that section. `PHASE8_CLOUD_DEPLOYMENT.md` already had a correct superseded banner,
  so it was left alone.

**F2 — `docs/PHASE8_SUPABASE_MIGRATION.md` section 6 and `PHASE8_MIGRATION_SAFETY_AUDIT.md`
section 3 rely on a Supabase CLI project that this repo does not have.**

- Where: "If you use Supabase CLI instead: run `supabase migration list` first" and
  "run `supabase db push`".
- Problem: there is no `supabase/config.toml` and the earlier Phase 4–7 migrations were
  never tracked as CLI migrations. A blind `db push` could re-run earlier files.
- Impact: **runbook risk**, not a code defect.
- Resolution: the text already says "Apply only this migration" and "Do not run a blind
  `supabase db push`". This phase confirmed it and strengthened the warning so the
  SQL Editor path is the only recommended path. No change to the SQL.

**F3 — The attachment audit reports a misleading message when a table is missing.**

- Where: `scripts/audit-orphan-attachments.js`, `fetchAllRows`.
- Observed: `Attachment audit failed: support_messages table not found. Apply the Phase 8 Supabase migration first.`
- Problem: the real cause is that Phase 8 is not applied at all. The message is accurate
  about the action needed but reads like a code bug, and it only reports the **second**
  failing table because `messages` is queried first and its error is the same text.
  The exit code is 1, so automation treats it as failure, which is correct.
- Impact: **usability.** It cannot delete anything before that point, so there is no
  data risk.
- Resolution: left as is. The message is safe (no deletion before the check), and the
  8.2.7 report documents the exact expected output so a future reader does not misread it.

**F4 — `v_admin` in `support_messages_before_insert` is computed before the service-role check.**

- Where: `supabase/migrations/20261227_phase8_messaging.sql` lines 511–541.
- Review result: **not a finding.** `v_admin` is used at lines 535, 539 and 542, all
  inside the `else` branch that is only reached when the role is not `service_role`.
  The service-role path raises an exception before those lines. No dead code and no
  bypass.

### 2.2 Findings that were reviewed and found acceptable

- **No second admin source.** `public.admin_users` is the single source for the Phase 8
  guards. `public.is_admin()` still hardcodes the two emails (Phase 1–7, unchanged).
  That duplication is documented and accepted: changing an admin email needs three edits
  plus a separate migration.
- **Service-role support writes disabled.** Correct and intended. The app has no
  service-role support write, so the normal flow is unaffected.
- **Two independent internal-note gates.** `is_admin()` plus `is_admin_email(sender_email)`.
  Both raise the same message. This is deliberate defense in depth.
- **Immutable fields.** `support_messages_before_update` freezes
  `is_internal`, `sender_email`, `ticket_id`, `client_id` and `created_at`.
- **Assignment guard runs before field resets** and validates against `admin_users`.
- **Privileges.** Trigger functions are not executable by clients. `admin_users` has no
  grants to any role. All functions are revoked from `public`/`anon` and granted to
  `authenticated, service_role`.
- **`message_reports` retention.** No delete policy, no delete RPC, no `delete from`.
  Retention is documented for an owner-approved, service-role-only purge after an archive step.
- **4 MB limit and allowed MIME types** are enforced in the insert trigger and in
  `chat_attachment_allowed`. Internal notes cannot carry attachments.
- **Realtime.** `comm_audit_logs` is not in the publication. The six published tables
  are protected by table RLS. Private channel policies check `chat_channel_allowed`.
- **Storage.** Only one read policy (`chat attachments read`), no write policy for clients.
  Uploads, signed URLs and deletes are server-side only.
- **No dynamic SQL** in any function body. All 21 definitions are `SECURITY DEFINER`
  with a locked `search_path`.

### 2.3 Findings that are still open (not fixed here)

These are live-only items. They cannot be fixed by editing the migration, and the task
is verification only. They are listed again in section 9 as blockers.

- Live `public.is_admin()` definition was not confirmed. See section 4.
- Live RLS behavior of the new policies was not exercised. The tables do not exist.
- Live Realtime delivery and privacy were not exercised.
- Live Storage behavior in `chat-attachments` was not exercised. The bucket does not exist.
- No backup exists. See section 6.

---

## 3. Attachment audit results

Command:

```
SUPABASE_URL=https://ofetqprrcpomjnrhdfga.supabase.co npm run audit:attachments
```

Actual output:

```
Attachment audit failed: support_messages table not found. Apply the Phase 8 Supabase migration first.
EXIT: 1
```

What this means:

- The script is live, not static. It reads `public.messages` and `public.support_messages`
  with the service role and lists the `chat-attachments` bucket.
- It stops at the first missing table and **deletes nothing**. The dry-run default holds.
- With no `SUPABASE_URL` in the environment it fails with
  `Missing server env: SUPABASE_URL` (exit 1), so it cannot run without a target.
- The helper was also tested with simulated data to prove its logic: 2 unreferenced
  files older than the 24-hour grace period were reported as orphans, a recent
  unreferenced file was kept, and a referenced file was never reported. That logic
  test passes and is covered by `tests/orphan-attachments.test.js`.

Live facts found while running it:

- `public.messages` does not exist (PGRST205).
- `public.support_messages` does not exist (PGRST205).
- The `chat-attachments` Storage bucket does not exist (HTTP 400).
- The only existing bucket is `store-photos` (public, no file size or MIME limit set).

Conclusion: **the attachment audit cannot produce an orphan report until the migration
is applied.** That is expected. The audit is safe to run now; it just has nothing to
scan.

---

## 4. Supabase live verification results

Target: `https://ofetqprrcpomjnrhdfga.supabase.co` (from `config.js`).
All calls were read-only. No data was read or written.

### 4.1 Schema inventory (read-only RPC)

| Check | Expected | Actual |
| --- | --- | --- |
| Tables | 83 | **83** |
| Policies | 172 | **172** |
| `conversations` | present after apply | **absent** |
| `messages` | present after apply | **absent** |
| `support_tickets` | present after apply | **absent** |
| `support_messages` | present after apply | **absent** |
| `message_reports` | present after apply | **absent** |
| `communication_notifications` | present after apply | **absent** |
| `comm_audit_logs` | present after apply | **absent** |
| `admin_users` | present after apply | **absent** |

`npm run check:schema` reports the same: "83 tables, 172 policies, all RLS enabled".

### 4.2 `public.is_admin()` — live verification

This was the key item in the task. Result:

- `public.is_admin()` **does not exist** on the live database. Calling it returns
  `PGRST202` (function not found in the schema cache).
- `public.is_admin_email(text)` also does not exist. Expected: the migration has not run.
- The same is true for every Phase 8 function and trigger.
- `public.admin_users` does not exist, so the two admin emails are not in the database.

This means **`supabase/schema.sql` has not been applied to this project either**, even
though it defines `public.is_admin()` with the two emails. The app's live RLS and admin
checks therefore rely on whatever definition exists. Because no `is_admin` function is
present, any policy that calls it would error at query time.

Two possibilities remain and both matter:

1. The function exists but is not exposed through the PostgREST schema cache (stale cache).
   The inventory RPC answered correctly several times, and a direct function call returned
   `PGRST202`, so a simple cache refresh does not explain the total absence of all Phase 8
   functions and tables.
2. The function genuinely does not exist.

The repo's own `supabase/schema.sql` defines `public.is_admin()` (line 8) with exactly
`lemuebenjamin.malate@gmail.com` and `lemuelbenjamin.malate@gmail.com`. That file was
**not** applied live.

**Consequence:** the live admin identity is unconfirmed. This is a blocker for GO.
The owner must run the read-only check in section 9.2 before any apply.

### 4.3 Runtime health check (local, live API)

Started the server and called `GET /api/chat/health` against the live Supabase URL.

```json
{"ok":false,"phase":"8.2.3","database":{"configured":true,"reachable":true,"latencyMs":454},
 "supabase":{"configured":true,"serviceRoleConfigured":true,"messagingTablesReady":false,"storageBucketReady":false},
 "storage":{"bucket":"chat-attachments","private":true,"maxFileBytes":4194304}}
```

Interpretation:

- The app and its dependencies work. The DB is reachable and the service role key is valid.
- `messagingTablesReady: false` because the `conversations` table is missing.
- `storageBucketReady: false` because the `chat-attachments` bucket is missing.
- `ok: false` is correct fail-safe behavior. It prevents the app from claiming chat is ready.
- This is the expected pre-apply state, not a bug.

### 4.4 Attachment endpoints

- `POST /api/chat/attachment-url` with a placeholder bearer token returned
  `{"error":"Live session is not valid."}` (HTTP error). An invalid token is rejected
  before any Storage access. No file was read or created.
- No authenticated test account was available, so real upload, signed-URL and delete
  behavior could not be exercised.

### 4.5 Other live checks

- Realtime publication state: not queryable through PostgREST. Requires SQL/psql.
- Storage policy state on `storage.objects`: not queryable through PostgREST. Requires SQL/psql.
- `has_schema_privilege` for `anon`/`authenticated` on `public` CREATE: requires SQL/psql.

---

## 5. SQL migration readiness

### 5.1 Static review of the file

- Length: 1275 lines. Additive only. No `drop table` on Phase 1–7 objects.
- Tables: 7 new (`conversations`, `messages`, `support_tickets`, `support_messages`,
  `message_reports`, `communication_notifications`, `comm_audit_logs`) plus `admin_users`.
- Functions: 21 definitions. 19 original + `is_admin_email(text)` +
  `support_messages_before_update()`. All `SECURITY DEFINER` with `set search_path = public`.
- Triggers: 6 expected on the new tables. The 8.2.6 update trigger
  `support_messages_before_update_trg` is added.
- Policies: 17 on the 7 public tables, 1 on `storage.objects` (`chat attachments read`),
  2 on `realtime.messages` (`chat realtime receive`, `chat realtime send`).
- `replica identity full` on the 8 tables that need it.
- Realtime publication: adds the 6 app tables. `comm_audit_logs` is deliberately excluded.
- `message_reports`: no delete policy, no delete RPC, no `delete from`.

### 5.2 Dependencies and conflicts

- No table name conflicts with the live 83 tables.
- No function signature conflicts with the live schema (`is_admin`, `is_admin_email`,
  all RPCs are absent live).
- The migration creates its own publication if missing, and skips the Realtime policies
  with a notice if `realtime.messages` does not exist.
- Idempotency: `create table if not exists`, `create or replace function`, policies are
  dropped before creation. Re-running is expected to be safe, but **this has not been
  proven live**. The `on conflict do nothing` for `admin_users` is static evidence only.
- Rollback order is correct: the update trigger is dropped before
  `support_messages_before_update()`, and `admin_users` is dropped last.

### 5.3 What still blocks a safe apply

The migration is syntactically complete and reviewed, but cannot be proven safe to apply
without a test-project run and the live checks in section 9.2.

---

## 6. Backup verification status

**No valid database backup exists.**

- No `backups/` directory.
- No `.dump`, `.sql.gz`, `.bak` or similar archive in the repo or its ignored files.
- No backup was created, verified or restored in this phase.
- No production SQL was executed, so no rollback is needed yet.

Consequence: **production application is blocked.** The task states that GO requires a
verified backup. Without one, there is no way to restore the 83 tables and 172 policies
if the migration or a later change breaks something.

Required before any apply: take a Supabase dashboard backup or `pg_dump`, record the
timestamp, size and hash, and verify the archive (optionally restore it to a separate
project or branch). Record the baseline counts 83 tables / 172 policies.

---

## 7. Rollback readiness

Rollback is prepared but **not rehearsed**. The rollback SQL lives in
`docs/PHASE8_SUPABASE_MIGRATION.md` section 7 and
`docs/PHASE8_MIGRATION_SAFETY_AUDIT.md` section 5. It includes the 8.2.6 additions in the
correct order:

```
drop trigger if exists support_messages_before_update_trg on public.support_messages;
drop function if exists public.support_messages_before_update() cascade;
drop function if exists public.is_admin_email(text);
drop table if exists public.admin_users;
```

Readiness assessment:

| Item | Status |
| --- | --- |
| Rollback SQL complete for 8.2.6 | Yes, documented |
| Order correct (trigger before function) | Yes, by inspection |
| Tested on a database | **No.** No live DB, no test project |
| Storage objects in `chat-attachments` handled | SQL rollback does not delete them; a separate owner decision is needed |
| Phase 1–7 data restore path | Requires the verified backup, which does not exist |

Limitation: SQL rollback drops the 7 Phase 8 tables and all chat/support/report/notification/audit
rows. It is not a backup. Only a restore from the verified backup brings data back.

---

## 8. Full test results

Run on 2026-12-23 in this workspace. All local, no live network except the read-only
schema inventory and health check.

| Command | Result |
| --- | --- |
| `npm run lint` (syntax check, all `.js`) | **PASS** (exit 0) |
| `npm run test:attachment-auth` | **69/69 pass**, 0 fail |
| `npm run test:rules` | **89/89 pass**, 0 fail |
| `npm run test:chat` (both above, combined) | **158/158 pass**, 0 fail |
| `npm run check:schema` | **PASS** — 83 tables, 172 policies, all RLS enabled |
| `npm run audit:config` | **READY** (Supabase URL, anon and service role key valid; optional keys missing, which is allowed) |
| `npm run audit:attachments` | Exit 1 — expected, tables/bucket absent, nothing deleted |
| `node --check` on the test files | **PASS** |

The 89 rule tests include the 21-test 8.2.6 hardening file. All 21 pass against the real
migration text.

Test coverage that matters for this task:

- Two independent internal-note gates, in the right order, before the insert.
- Service-role rejection before sender assignment and before any insert.
- `admin_users` used in the notification loop and the assignment guard.
- Immutable-field freeze in `support_messages_before_update` and its trigger.
- No delete policy, delete RPC or `delete from` on `message_reports`.
- 21 `SECURITY DEFINER` definitions with locked `search_path`.
- No table-level `GRANT ALL` to `public`, `authenticated` or `service_role`.
- Realtime publication set and `comm_audit_logs` excluded.
- Storage: one read policy, no client write policy.

What the tests do **not** prove: live RLS, live Realtime, live Storage, that the migration
applies cleanly, that `admin_users` insert is idempotent in practice, and that the live
`public.is_admin()` matches the repo copy.

---

## 9. Remaining live verification (owner, before apply)

### 9.1 Mandatory blockers

1. **Create and verify a database backup.** Record timestamp, size, hash and archive
   check. Restore-test if possible. This is the single biggest blocker.
2. **Confirm the live `public.is_admin()` definition.** Run a read-only query for
   `proname, prosrc, proconfig, prosecdef` from `pg_proc` where `proname = 'is_admin'`
   and `pronamespace = 'public'`. Confirm it returns `true` for
   `lemuelbenjamin.malate@gmail.com` and `false` for a normal account. Also confirm
   `anon` and `authenticated` have no `CREATE` on `public`.
3. **Confirm `realtime.messages` exists** and that the publication already contains the
   expected baseline tables.

### 9.2 Then, in a test project (not production)

4. Apply the migration once in a non-production project. Re-run it to prove idempotency.
5. Run the post-migration verification queries in
   `docs/PHASE8_MIGRATION_SAFETY_AUDIT.md` section 4: 7 new tables with RLS on, 17 new
   public policies, 19+2 functions all `SECURITY DEFINER`, 6 triggers, the Storage bucket
   settings, 2 Realtime policies and the 6 published tables.
6. Run live RLS tests with two signed-in test accounts: customer reply, admin reply,
   admin internal note, non-admin internal note (must be rejected), non-admin assignment
   (must be rejected), immutable-field edits (must be rejected), report create/resolve,
   notification read/update/delete.
7. Live Realtime: two-browser delivery and privacy, typing/presence on `conv:`/`support:`.
8. Live Storage: 4 MB rejection, MIME rejection, uploader-only delete, signed-URL expiry,
   then `npm run audit:attachments` should list 0 unexpected orphans.
9. Deploy and check `GET /api/chat/health` → `ok: true`, `messagingTablesReady: true`,
   `storageBucketReady: true`.

### 9.3 After a successful test-project run

10. Repeat 9.1 and 9.2 against production with a fresh backup, then apply in a separate
    window. Keep the app deploy and the SQL apply as separate steps so each can be
    reverted on its own.

Do not start Phase 9. Do not add service-role support writes after apply without a
separate owner-approved identity fix and a test-project test.

---

## 10. Remaining risks

- **Live `is_admin()` unconfirmed.** If the function is missing or has different emails,
  RLS policies that call it will error, and admin checks will behave unexpectedly.
- **No backup.** Any mistake during apply or rollback has no recovery path.
- **Migration not applied anywhere.** Its idempotency and its behavior on the real
  Postgres version (triggers, publication, `realtime.messages`) are unproven.
- **Two admin sources.** `public.is_admin()` and `public.admin_users` can drift. A change
  to one list without the other causes inconsistency.
- **Service-role support writes disabled.** If an admin workflow ever needs them, a
  separate identity fix and test are required. Today the app has none, so this is low risk.
- **`message_reports` has no purge.** Reports accumulate. Retention is documented but not implemented.
- **Stale docs.** Section 2.1 F1 was fixed, but `PHASE8_CLOUD_DEPLOYMENT.md` still contains
  a long historical Firebase section behind a banner. A reader who ignores the banner could
  be misled. It is historical by design.
- **Frontend does not gate on health.** If the app is deployed before the migration, chat
  screens show errors while the rest of the site keeps working. Low risk, but confusing.
- **`store-photos` has no file size or MIME limit.** That is a pre-existing Phase 1–7
  setting, not changed here.

---

## 11. Final GO / NO-GO recommendation

**NO-GO for production apply.**

Mandatory requirements that are not met:

| Requirement | Status |
| --- | --- |
| Valid database backup exists and is verified | **NO** — no backup exists |
| Live `public.is_admin()` confirmed | **NO** — function not found live |
| Migration applies cleanly (test project) | **NO** — not applied anywhere |
| Live RLS / Realtime / Storage evidence | **NO** — objects absent |
| All automated tests pass | **YES** — 158/158 local, lint and schema check pass |
| No unrelated feature changes | **YES** — uncommitted changes are Phase 8 chat wiring only |
| Migration reviewed and correct | **YES** — 8.2.6 hardening re-read, no SQL defect found |
| Attachment audit run | **RUN**, exit 1 by design (no tables/bucket), no deletion |

Conditions for a later GO:

1. A verified backup exists and is recorded with its hash and baseline counts.
2. The live `public.is_admin()` definition matches `supabase/schema.sql` for the two
   emails, and `anon`/`authenticated` cannot create objects in `public`.
3. The migration applies cleanly and idempotently in a test project.
4. Live RLS, Realtime and Storage tests pass, including every rejection case in 9.2.6.
5. `GET /api/chat/health` returns `ok: true` with both readiness flags true.

Only then can a separate GO decision be made. This phase is verification and preparation
only. No migration, deploy, commit or push was performed.