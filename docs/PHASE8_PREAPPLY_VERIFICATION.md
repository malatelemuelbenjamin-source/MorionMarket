# Phase 8.2.5 — Pre-Apply Verification and Final GO/NO-GO Audit

Status: **verification and preparation only. Migration NOT applied. No backup created or verified here.**
Scope: `supabase/migrations/20261227_phase8_messaging.sql`, admin identity, database privileges,
Realtime readiness, backup plan and the support message trigger.
This document preserves every finding from `docs/PHASE8_MIGRATION_SAFETY_AUDIT.md` (Phase 8.2.4).
Nothing in the previous audit is removed or silently changed.

## 1. Admin identity consistency

### Hardcoded admin emails found (set is the same in all four Phase 8 sources)

| Location | Form | Emails |
| --- | --- | --- |
| `supabase/schema.sql` line 13 (`public.is_admin()`) | SQL `in (...)` list | `lemuebenjamin.malate@gmail.com`, `lemuelbenjamin.malate@gmail.com` |
| `supabase/migrations/20261227_phase8_messaging.sql` line 592 (`support_messages_after_insert`) | SQL `array[...]` loop | same two — **replaced in 8.2.6** with a `for ... in select email from public.admin_users` loop (line ~633) |
| `supabase/migrations/20261227_phase8_messaging.sql` line 641 (`support_tickets_before_update`) | SQL `not in (...)` | same two — **replaced in 8.2.6** with an assignment guard against `public.admin_users` (top of the trigger, line ~691) |
| `chat-backend.js` line 15 (`ADMIN_EMAILS`) | JS array (attachment routes) | same two |
| `messages.js` line 16 (`ADMIN_EMAILS`) | JS array | same two (declared but **not used**; admin UI uses `isAdminUser()` → global `isAdmin()` in `data.js`) |

Result: all copies match today. Case is lower-case everywhere. `public.is_admin()` itself is
**not** changed by the Phase 8 migration (checked by static test).

Other copies exist outside Phase 8 and were not changed: `data.js` (`ADMIN_EMAIL`, `ADMIN_EMAILS`),
`digital-backend.js`, `db.js`, `jobs-admin.js`, `README.md`, tests. They are part of the existing
platform and must stay in sync if an admin email ever changes.

### Risks

1. The admin list is duplicated in SQL (`is_admin`), two Phase 8 trigger functions, `chat-backend.js`
   and `messages.js`. A change in one place can make the server and database disagree.
2. The live definition of `public.is_admin()` has **not** been read here. This audit can only confirm
   the repository copy. Owner must run the read-only check in section 3.4.
3. `support_messages_after_insert` and `support_tickets_before_update` embed the email list directly
   instead of calling a shared helper.
4. `messages.js` line 16 is dead code. It does not grant or remove admin access.

### Recommended secure, maintainable approach (not implemented; no production admin change)

- Keep `public.is_admin()` as the single database authority. Do **not** change the live admin list.
- Add one helper `public.is_admin_email(p_email text)` (or a small `public.admin_users` table with
  admin-only RLS) and make `public.is_admin()` call it. Replace the two inline email arrays in the
  Phase 8 triggers with `public.is_admin_email(...)`. New admin changes then need one edit.
- In `chat-backend.js`, stop keeping a second list. After `verifySupabaseUser`, call a read-only
  SECURITY DEFINER RPC such as `public.comm_is_admin()` using the **user's** access token
  (`Authorization: Bearer <user token>`), so Postgres decides admin status with the same `is_admin()`
  rule. Keep the service role key server-side only.
- In `messages.js`, remove the unused `ADMIN_EMAILS` constant and keep using `isAdmin()`.
- Do not expose the admin list in public config or API responses.
- Any change to admin membership is a separate owner-approved change, not part of Phase 8.

## 2. Database privileges (prepared read-only checks)

No privilege was modified. Run these in Supabase SQL Editor or `psql` read-only. Save the output
with the backup records.

### 2.1 Schema CREATE privilege for anon and authenticated

```sql
select
  has_schema_privilege('anon', 'public', 'CREATE') as anon_create,
  has_schema_privilege('authenticated', 'public', 'CREATE') as auth_create,
  has_schema_privilege('anon', 'public', 'USAGE') as anon_usage,
  has_schema_privilege('authenticated', 'public', 'USAGE') as auth_usage;
-- expect anon_create = false, auth_create = false, usage = true
```

### 2.2 Existing public schema privileges (ACL view)

```sql
select grantee, privilege_type
from information_schema.schema_privileges
where schema_name = 'public'
order by grantee, privilege_type;

select nspname, nspacl
from pg_namespace
where nspname = 'public';
```

### 2.3 Function execution privileges (all public functions, read-only)

```sql
select p.proname,
       pg_get_function_identity_arguments(p.oid) as args,
       pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
       p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.proname;
-- Phase 8 functions (19) must show anon_exec = false.
-- Trigger functions must show auth_exec = false.
-- Helper/RPC functions must show auth_exec = true and secdef = true.
```

### 2.4 SECURITY DEFINER safety checks

```sql
-- SECURITY DEFINER functions without a fixed search_path
select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and not exists (
    select 1 from unnest(coalesce(p.proconfig, array[]::text[])) cfg
    where cfg like 'search_path=%'
  )
order by p.proname;

-- SECURITY DEFINER functions granted to PUBLIC or anon
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       has_function_privilege('public', p.oid, 'EXECUTE') as public_exec,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and (has_function_privilege('public', p.oid, 'EXECUTE')
       or has_function_privilege('anon', p.oid, 'EXECUTE'))
order by p.proname;
-- expect no Phase 8 rows; pre-existing rows are reported to the owner, not changed

-- Inspect live public.is_admin() definition (read-only)
select p.proname, p.prosrc, p.proconfig, p.prosecdef
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'is_admin';
```

Note: Phase 8 functions use `set search_path = public`, which is fixed but includes `public`.
That is acceptable only while `anon` and `authenticated` have no `CREATE` on `public` (section 2.1).

## 3. Realtime readiness (prepared read-only checks)

No Realtime policy or publication was created or changed.

### 3.1 `realtime.messages` existence and current Realtime policies

```sql
select to_regclass('realtime.messages') as realtime_messages_table;

select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'realtime' and tablename = 'messages'
order by policyname;
```

If `to_regclass` returns `null`, the Phase 8 migration skips the two private channel policies with
a notice. Typing and presence then do **not** work; table messaging still works. This must be
confirmed before GO.

### 3.2 Existing publication configuration

```sql
select pubname, puballtables, pubinsert, pubupdate, pubdelete
from pg_publication where pubname = 'supabase_realtime';

select schemaname, tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
order by schemaname, tablename;

select c.relname, c.relreplident
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in
  ('conversations','messages','support_tickets','support_messages',
   'message_reports','communication_notifications');
```

### 3.3 Naming conflicts

```sql
-- Expected: no rows before apply.
select 'table' as kind, tablename as name from pg_tables
  where schemaname = 'public' and tablename in
    ('conversations','messages','support_tickets','support_messages',
     'message_reports','communication_notifications','comm_audit_logs')
union all
select 'policy', policyname from pg_policies
  where (schemaname = 'storage' and tablename = 'objects'
         and policyname in ('chat attachments read','chat attachments upload',
                            'chat attachments update','chat attachments delete'))
     or (schemaname = 'realtime' and tablename = 'messages'
         and policyname in ('chat realtime receive','chat realtime send'))
union all
select 'bucket', id from storage.buckets where id = 'chat-attachments';

-- Function names that Phase 8 will create (expected: no rows before apply).
select p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in
  ('conv_is_member','ticket_access','chat_attachment_allowed','chat_channel_allowed',
   'comm_start_conversation','support_create_ticket','support_rpc_attach_first_message',
   'comm_rpc_mark_delivered','comm_rpc_mark_read','comm_rpc_delete_message',
   'comm_rpc_report_conversation','comm_admin_resolve_report','support_rpc_update_ticket',
   'messages_before_insert','messages_after_insert','support_messages_before_insert',
   'support_messages_after_insert','support_tickets_before_update','support_tickets_after_update');
```

### 3.4 Private channel authorization (after apply, read-only)

Policies `chat realtime receive` (SELECT) and `chat realtime send` (INSERT) on `realtime.messages`
must both call `public.chat_channel_allowed((select realtime.topic()))` and accept only
`broadcast` and `presence` for `authenticated`. Re-check with the query in section 3.1.
Live typing/presence with two signed-in accounts is still required after apply.

### 3.5 Live read-only probe run in this audit (2026-12-23)

- `schema_inventory` RPC: 83 tables, 172 policies; no Phase 8 table present.
- `HEAD /rest/v1/messages`: HTTP 404 (table absent, expected).
- `HEAD /storage/v1/bucket/chat-attachments`: HTTP 400 (bucket absent, expected).
- No direct SQL connection (`psql`/`DATABASE_URL`) is available here, so sections 2–3 SQL must be
  run by the owner in Supabase SQL Editor.

## 4. Backup verification

Backup status: **NOT TAKEN OR VERIFIED BY THIS AUDIT.** The steps below are the exact owner runbook.
Do not run the migration until every step is recorded.

1. **Create the backup**
   - Supabase Dashboard → Database → Backups → create/download a backup if the plan provides it, or
     use a direct connection string from Dashboard → Connect:
     ```bash
     export PGPASSWORD='<db-password>'   # do not save this in a file
     pg_dump --format=custom --no-owner --no-privileges \
       --file=backup-phase8-preapply-$(date -u +%Y%m%dT%H%M%SZ).dump \
       'postgresql://postgres:<db-password>@<host>:5432/postgres'
     unset PGPASSWORD
     ```
     Store the dump outside the repository and Git.
2. **Verify completion**
   - Record timestamp, file size and `sha256sum` of the dump.
   - Confirm the command exited 0 with no errors.
   - Check the archive: `pg_restore --list backup-phase8-preapply-*.dump | wc -l`.
   - If possible, restore to a separate Supabase project or branch and run baseline counts there.
3. **Record baseline counts before migration** (run in SQL Editor, save output)
   ```sql
   select count(*) as public_tables from pg_tables where schemaname = 'public';          -- expect 83
   select count(*) as public_policies from pg_policies where schemaname = 'public';      -- expect 172
   select count(*) as realtime_pub_tables from pg_publication_tables
     where pubname = 'supabase_realtime';
   select schemaname, tablename, policyname from pg_policies
     where schemaname in ('storage') and tablename = 'objects'
     order by policyname;
   ```
   Live read-only probe in this audit already showed 83 tables / 172 policies and no Phase 8 table.
4. **Record Storage inventory** (read-only)
   ```sql
   select id, name, public, file_size_limit from storage.buckets order by id;  -- expect only store-photos
   select bucket_id, count(*) as objects, coalesce(sum((metadata->>'size')::bigint), 0) as bytes
     from storage.objects group by bucket_id order by bucket_id;
   ```
   For a full object list and files, use Dashboard → Storage or download objects outside Git.
   `chat-attachments` does not exist before migration and will be empty after it.
5. **Record app and deployment checkpoint**
   - Git: branch `main`, HEAD `a3b540c` (all Phase 8 work currently uncommitted in the working tree).
   - Record the current Vercel Production deployment URL/ID and the previous working deployment.
   - Record the current env variable names only (never values): `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
     `SUPABASE_SERVICE_ROLE_KEY` (server-only), optional `GEMINI_API_KEY`.
6. **Confirm the recovery path**
   - Code rollback: restore the previous Vercel deployment or commit `a3b540c`.
   - Database rollback before apply: nothing to undo.
   - Database rollback after apply (only with owner approval and a fresh backup): run section 7 SQL in
     `docs/PHASE8_SUPABASE_MIGRATION.md`, then recheck baseline counts.
   - Full restore: restore the verified dump to the project or a recovery project, then repoint env.
   - Rollback never restores deleted Storage objects; SQL rollback drops the 7 new tables and their data.

## 5. Support message trigger findings (Task 6)

Current behavior in `support_messages_before_insert`:

- `v_admin := public.is_admin()` is computed **before** the service-role branch.
- With the service role (no user JWT), `auth.jwt() ->> 'email'` is empty, so `public.is_admin()` is
  `false`.
- The service-role branch trusts `new.sender_email` (or defaults to the ticket customer) and keeps
  `new.is_internal`.
- `new.sender_role` is then set only from `public.is_admin()`: `'admin'` if true, else `'customer'`.
- Result: a service-role write can never get `sender_role = 'admin'`, can spoof `sender_email`
  (including an admin email) and still be stored as `customer`. An internal note fails with
  `Only admins can add internal notes.` because the check also uses `public.is_admin()`.

Current impact: the app writes support messages from the signed-in user session, and
`chat-backend.js` has **no** service-role support-message write route. This is a latent issue,
not a current production bug. The Phase 8.2.4 finding stands unchanged: do not add service-role
support message writes until this is fixed.

### Applied fix in 8.2.6 (static only; not executed on any database)

`support_messages_before_insert` now rejects every service-role insert before it
assigns a sender:

```sql
if coalesce(auth.role(), '') = 'service_role' then
  raise exception 'Service-role support message inserts are disabled.';
else
  ... existing customer/admin identity checks ...
end if;
new.sender_role := case when public.is_admin() then 'admin' else 'customer' end;

if coalesce(new.is_internal, false) then
  -- First gate: live is_admin().
  if not public.is_admin() then
    raise exception 'Only admins can add internal notes.';
  end if;
  -- Second gate: sender must be a row in public.admin_users.
  if not public.is_admin_email(new.sender_email) then
    raise exception 'Only admins can add internal notes.';
  end if;
end if;
```

Effect: no service-role support row can be written at all, so the old spoofing
path is closed rather than patched. The two internal-note gates are independent
(live predicate plus `admin_users` membership), and `sender_role` is derived from
the identity only in the non-service path. A service-role path can be added later
only after `is_admin_email` is used for identity and a test project verifies it.
The migration file is not applied and no service-role support write is enabled.

### Recommended safe fix (superseded by the applied 8.2.6 fix, retained for the audit trail)

In `support_messages_before_insert` (old proposal, not applied):

1. Compute `v_service := coalesce(auth.role(), '') = 'service_role'`.
2. For normal users, keep the current rule: `sender_email = jwt email`, reject non-member and
   non-admin, force `is_internal = false` for non-admins.
3. For service role, require an explicit non-empty `sender_email` (no silent fallback). Reject the
   row if the email is empty. Derive the role from the email, not from trust:
   - `sender_role = 'admin'` only when `public.is_admin_email(sender_email)` is true (shared helper
     from section 1) **and** `is_internal` is allowed only in that case;
   - `sender_role = 'customer'` only when `sender_email = lower(ticket.customer_email)`;
   - otherwise raise `Sender is not allowed for this support ticket.`
4. Keep the internal-note protection: allow `is_internal = true` only when the derived role is
   `admin`. Never trust `new.sender_role` from input.
5. Keep the customer and signed-in admin flows unchanged (`support_create_ticket`,
   `support_rpc_attach_first_message`, normal ticket replies).
6. Add static and live tests: service-role plain reply gets `customer`; service-role admin reply gets
   `admin`; service-role internal note is allowed only for an admin sender; spoofed non-member email
   is rejected; normal customer/admin flows still work.
7. Apply only after the owner approves and verifies the trigger in a test project.

## 6. Tests in this phase

All results run on 2026-12-23 in the local working tree. No live write test was run.

| Command | Type | Result |
| --- | --- | --- |
| `npm run lint` | Local syntax | exit 0 |
| `npm run test:attachment-auth` | Local, stubbed Supabase fetch | 69 tests, 69 pass, 0 fail |
| `npm run test:rules` | Local static SQL/Realtime/admin checks | 89 tests, 89 pass, 0 fail (includes the new 21-test 8.2.6 hardening file) |
| `npm run test:chat` | Local combined | exit 0 |
| `npm run check:schema` | Live Supabase read-only | 83 tables, 172 policies, pass |
| `npm run audit:config` | Local env name/shape audit | READY, exit 0 |

Local tests do not prove live RLS, live Realtime delivery/privacy, live Storage signed URL expiry,
or live function privileges. `check:schema` is the only live check; it is read-only.

## 7. Remaining blockers

1. **Backup not taken or verified.** Owner must create and verify a backup (section 4).
2. **Live database assumptions not confirmed by SQL yet.** Owner must run sections 2–3 and 3.4:
   `public.is_admin()` definition, no `anon`/`authenticated` CREATE on `public`,
   `realtime.messages` exists, publication and policy state, no naming conflicts.
3. **Identity assumptions:** active stores have `owner_email` set to the seller's Auth email; all
   signed-in users have an `email` JWT claim; no old Firebase chat data if a Firebase project exists.
4. **Service-role support trigger is unfixed** (latent, not used today). Do not add service-role
   support message writes before the section 5 fix is applied and tested.
5. **Live behavior verification blocked until apply:** RLS, Realtime two-browser delivery,
   typing/presence privacy, attachment expiry/delete, admin dashboard, orphan attachment audit.
6. **Service-role support trigger:** fixed in 8.2.6 as a static change (service-role inserts
   rejected, two independent internal-note gates). The migration is not applied, so this is
   static evidence only. No service-role support write is enabled in the app.
7. **Vercel env not verified here:** `SUPABASE_SERVICE_ROLE_KEY` must be server-only.
8. **Changes uncommitted:** owner decides whether to commit before deploy.

## 8. Final GO/NO-GO decision

**NO-GO now.**

Phase 8.2.5 found no new schema blocker and the admin email set is consistent in all Phase 8
sources. The decision stays NO-GO because the backup is not verified and the live privilege,
`is_admin()` and Realtime checks have not been run yet. This audit cannot mark those as done.

**Conditional GO** after the owner:
1. creates and verifies a backup and records the baseline inventory (section 4);
2. runs the read-only SQL in sections 2–3 without unexpected results;
3. confirms the identity assumptions in blocker 3;
4. accepts the service-role trigger finding (no service-role support message writes) or approves
   the section 5 fix first.

## 9. Exact owner actions before migration

1. Run section 4 backup steps; save dump hash, archive check, baseline counts, Storage inventory,
   Git/Vercel checkpoint outside Git.
2. Run section 2 privileges SQL; confirm `anon_create = false` and `auth_create = false`; confirm no
   Phase 8 function is executable by `anon`, and no SECURITY DEFINER function lacks `search_path`.
3. Run section 3 Realtime SQL; confirm `realtime.messages` exists, `supabase_realtime` publication
   exists, and no naming conflicts exist.
4. Run section 2.4 `public.is_admin()` definition check; confirm the two emails match the repository.
5. Confirm store `owner_email` values, user JWT email claims, and that no old Firebase data exists.
6. Confirm the section 5 trigger finding: the app has no service-role support write today. Decide
   whether to ship as-is (latent, recommended NO service-role writes) or approve the trigger fix.
7. Then, and only then, apply `supabase/migrations/20261227_phase8_messaging.sql` in Supabase SQL
   Editor (not by renaming it; timestamp `20261227` is intentional), run section 4 verification
   queries in `docs/PHASE8_MIGRATION_SAFETY_AUDIT.md`, deploy, check `/api/chat/health`, and run the
   owner-approved live tests.
8. Do not start Phase 9.
