# Phase 8.2.4 — Phase 8 Supabase Migration Safety Audit

Status: **audit prepared, migration NOT applied, NOT verified live.**
Scope: `supabase/migrations/20261227_phase8_messaging.sql` only.
This file is the backup, execution, verification and rollback runbook for the owner.
It does not replace a database backup.

> Phase 8.2.5 update: see `docs/PHASE8_PREAPPLY_VERIFICATION.md` for admin identity checks,
> read-only privilege/Realtime SQL, backup runbook and the support message trigger fix proposal.
> All findings below are preserved. The decision remains NO-GO until the owner completes those checks.

## 1. Audit summary

- Migration is additive: 7 new tables, no existing table, column or data is changed.
- Live database checked read-only on 2026-12-23: 83 tables, 172 policies, no Phase 8 table exists, Storage has only `store-photos`. No table name conflict found.
- New tables: `conversations`, `messages`, `support_tickets`, `support_messages`, `message_reports`, `communication_notifications`, `comm_audit_logs`.
- New policies: 17 on the new public tables, 1 on `storage.objects` (read only), 2 on `realtime.messages` (receive and send).
- All 19 original new functions are `SECURITY DEFINER` with `set search_path = public`. No dynamic SQL exists in any function body.
- Phase 8.2.6 adds `public.is_admin_email(text)` (scalar, `security definer`, `stable`, `search_path = public`) and `public.support_messages_before_update()` (trigger function, revoked from all client roles). The set of 21 definitions is what the hardening test checks.
- Storage bucket `chat-attachments` is private, 4 MB limit, allowed MIME types, no browser insert/update/delete policy. Uploads, signed URLs and deletes are server-side only.
- **Not proven here:** live RLS, live Realtime delivery/privacy, live Storage signed-URL expiry, multiparty chat. These need owner-approved live tests.

### Findings that are not blockers

1. **8.2.6 fixed this by disabling service-role support inserts.** `support_messages_before_insert` now raises
   `Service-role support message inserts are disabled.` before assigning a sender, and adds two independent
   internal-note gates (`is_admin()` and `public.is_admin_email(sender_email)`). Evidence is static only;
   the migration is not applied. The app still has no service-role support write. A service-role path can be
   added later only after an owner-approved identity fix and a test-project test.
2. Admin emails are hardcoded in `public.is_admin()` (Phase 1–7, not changed), `chat-backend.js` and
   `messages.js`. The Phase 8 guards now read `public.admin_users` instead of embedding the list, so the
   Phase 8 side has one source. `public.is_admin()` and the app copies stay as-is; an admin email change
   still needs one edit in each of those three places plus a separate owner-approved migration.
3. `search_path = public` is fixed but includes `public`. On Supabase, `anon` and `authenticated` normally have no `CREATE` on `public`. Confirm this in the live database.
4. `message_reports` and `communication_notifications` are in the Realtime publication. RLS protects the rows. Admin-only `comm_audit_logs` is not in the publication.
5. **8.2.6 hardening:** the assignment guard was moved to the top of `support_tickets_before_update`
   (before immutable field resets), `support_messages_before_update` was added to freeze
   `is_internal`, `sender_email`, `ticket_id`, `client_id` and `created_at`, and
   `support_messages_before_update_trg` is created and its EXECUTE revoked. All of this is static
   evidence only.
6. The `chat attachments read` Storage policy lets conversation members and ticket owners read objects in their own folder directly with their session. Signed URLs are still used by the app and always checked by the server. Outsiders are blocked by RLS.
7. Soft-deleting a message clears attachment columns but does not delete the Storage object. Clients delete their own attachment after delete; admin deletes and ticket deletes can leave orphans. `npm run audit:attachments` finds them.

### Assumptions to confirm before applying

- `public.is_admin()` exists live and has the same two admin emails as `supabase/schema.sql`.
- Active stores have `owner_email` set to the seller's Supabase Auth email.
- All signed-in users have an `email` claim in the JWT. Identity is email-based, not `auth.uid()`-based.
- `realtime.messages` exists (standard Supabase Realtime). The migration skips the Realtime policies with a notice if it does not.
- No old Storage policy with a name other than `chat attachments *` targets this bucket.
- No old Firebase project holds chat data. If one does, export it before retiring it.

## 2. Backup checklist (owner, before any SQL)

1. Take a database backup: Supabase Dashboard → Database → Backups, or `pg_dump` with a direct connection string. Store it outside the repository.
2. Verify the backup: record timestamp and size; confirm it finished without errors; if a restore test is possible, restore it to a separate project or branch.
3. Record baseline counts before the migration:
   - `select count(*) from pg_tables where schemaname = 'public';` (expected 83)
   - `select count(*) from pg_policies where schemaname = 'public';` (expected 172)
   - `select count(*) from pg_publication_tables where pubname = 'supabase_realtime';`
4. Export a list of existing Storage objects (only `store-photos` exists now). `chat-attachments` is new and empty.
5. Record the current app commit/deployment (`a3b540c` in Git; current Vercel deployment if different) so you can revert the code.
6. Keep `SUPABASE_SERVICE_ROLE_KEY` server-side only. Do not paste keys into SQL, files or chat.

## 3. Migration execution procedure

1. Confirm the backup from section 2 is complete and verified.
2. Recommended: open Supabase → SQL Editor → New query, paste the full file `supabase/migrations/20261227_phase8_messaging.sql`, and Run once. The repository has no `supabase/config.toml`, so SQL Editor is the expected path.
3. If you use Supabase CLI instead: run `supabase migration list` first. Earlier Phase 4–7 migrations were not tracked as CLI migrations in this repository. Do not run a blind `supabase db push` that could re-run earlier files. Apply only this migration.
4. Do **not** rename the file to `20261223_*`. The current date is 2026-12-23, but the Phase 8 file must sort after `20261226_phase7_orders.sql`. Renaming it to 20261223 would put Phase 8 before Phases 4–7. The `20261227` timestamp is intentional.
5. Do not run if the backup is missing, or if the live check below changed.

## 4. Post-migration verification queries (read-only)

```sql
-- New tables exist and all have RLS enabled
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('conversations','messages','support_tickets','support_messages',
                    'message_reports','communication_notifications','comm_audit_logs')
order by tablename; -- expect 7 rows, all true

-- Existing tables stay at 83, plus 7 new = 90
select count(*) from pg_tables where schemaname = 'public';

-- Public policies: 172 existing + 17 new = 189
select count(*) from pg_policies where schemaname = 'public';
select tablename, policyname, cmd
from pg_policies
where schemaname = 'public'
  and tablename in ('conversations','messages','support_tickets','support_messages',
                    'message_reports','communication_notifications','comm_audit_logs')
order by tablename, policyname; -- expect 17 rows

-- Helper and RPC functions, all SECURITY DEFINER
select proname, prosecdef
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and proname in ('conv_is_member','ticket_access','chat_attachment_allowed','chat_channel_allowed',
                  'comm_start_conversation','support_create_ticket','support_rpc_attach_first_message',
                  'comm_rpc_mark_delivered','comm_rpc_mark_read','comm_rpc_delete_message',
                  'comm_rpc_report_conversation','comm_admin_resolve_report','support_rpc_update_ticket',
                  'messages_before_insert','messages_after_insert','support_messages_before_insert',
                  'support_messages_after_insert','support_tickets_before_update','support_tickets_after_update')
order by proname; -- expect 19 rows, all true

-- Triggers exist on the new tables
select event_object_table, trigger_name
from information_schema.triggers
where trigger_schema = 'public'
  and event_object_table in ('messages','support_messages','support_tickets')
order by event_object_table, trigger_name; -- expect 6 rows

-- Storage bucket is private with the 4 MB limit and allowed types
select id, public, file_size_limit, allowed_mime_types
from storage.buckets where id = 'chat-attachments';

-- Only one Storage read policy; no chat attachments write policy
select policyname, cmd
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and policyname like 'chat attachments%'; -- expect only "chat attachments read" (SELECT)

-- Realtime publication contains the six tables
select tablename
from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename in ('conversations','messages','support_tickets','support_messages',
                    'communication_notifications','message_reports')
order by tablename; -- expect 6 rows

-- Private channel policies exist
select policyname, cmd
from pg_policies
where schemaname = 'realtime' and tablename = 'messages'
  and policyname like 'chat realtime%'
order by policyname; -- expect receive (SELECT) and send (INSERT)

-- Confirm anon/authenticated cannot create objects in public
select has_schema_privilege('anon', 'public', 'CREATE') as anon_create,
       has_schema_privilege('authenticated', 'public', 'CREATE') as auth_create;
```

Then deploy the app and check `GET /api/chat/health` → `ok: true`, `messagingTablesReady: true`, `storageBucketReady: true`.
Live RLS, Realtime and Storage tests need two or more signed-in test accounts and real browsers.

## 5. Rollback procedure

Rollback of the code and rollback of the database are separate.

**Code only (before or after SQL):** restore the previous Vercel deployment or Git commit `a3b540c`. This does not change the database.

**Database (destructive; only with owner approval and a fresh backup):**
1. Stop writes: revert the app deployment first.
2. Delete or keep the Storage objects in `chat-attachments` as the owner decides. SQL rollback does not delete Storage objects.
3. Run the rollback SQL in section 7 of `docs/PHASE8_SUPABASE_MIGRATION.md`.
   Phase 8.2.6 adds these rollback statements to that list (order matters: the
   trigger is dropped before the function that backs it):
   ```sql
   drop trigger if exists support_messages_before_update_trg on public.support_messages;
   drop function if exists public.support_messages_before_update() cascade;
   drop function if exists public.is_admin_email(text);
   drop table if exists public.admin_users;
   ```
4. Re-run the baseline counts: 83 public tables, 172 public policies, 7 Phase 8 tables gone, no `chat-attachments` bucket, no `chat realtime *` policies, no `chat attachments read` policy.
5. Check that Phase 1–7 tables and row counts match the backup/records.

## 6. Recovery limitations

- The rollback SQL permanently drops the 7 Phase 8 tables and all chat, support, report, notification and audit rows in them. It is not a backup.
- Reversing schema changes never restores deleted or modified production data. Only a restore from the verified backup can bring data back.
- A full backup restore returns the whole database to the backup time and loses all changes made after that time.
- SQL rollback does not restore deleted Storage objects. Object recovery depends on the owner's Storage export or Supabase support.
- After rollback, the old Firebase code is available in Git history only if you choose to redeploy that version. No Firebase project is assumed live; export any old Firebase data first.
