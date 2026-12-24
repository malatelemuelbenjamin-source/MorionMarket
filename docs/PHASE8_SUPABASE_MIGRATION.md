# Phase 8.2.3 — Supabase-only Messaging Migration Plan & Implementation

Status: **implemented in the working tree, local tests pass, NOT deployed, migration NOT applied.**
Target architecture: **Vercel + Supabase only.** No new Firebase project, no paid VPS.

This document is the current Phase 8 reference. Sections in
`docs/PHASE8_CLOUD_DEPLOYMENT.md` that describe Firebase are historical only.

## 1. Firebase dependency map and replacement

| Firebase dependency (before) | Classification | Supabase replacement (now) |
| --- | --- | --- |
| Realtime Database `conversations`, `messages` | Must migrate | Postgres tables `public.conversations`, `public.messages` with RLS, triggers, RPCs |
| Realtime Database `support_tickets`, `support_messages`, `support_internal_notes` | Must migrate | `public.support_tickets`, `public.support_messages` (`is_internal` column, hidden from customers by RLS) |
| Realtime Database `communication_notifications` | Must migrate | `public.communication_notifications` (created by triggers, read by recipient/admin) |
| Realtime Database `message_reports`, `comm_audit_logs` | Must migrate | `public.message_reports`, `public.comm_audit_logs` (admin-only read/resolve) |
| Realtime Database `presence`, `typing` | Must migrate | Supabase Realtime **private channels** `conv:<uuid>` (Broadcast `typing` + Presence), authorized by `realtime.messages` RLS through `public.chat_channel_allowed(topic)` |
| Realtime Database `notification_tokens`, `notification_prefs` | Safe to remove (push is optional) | Removed from runtime. Core messaging does not need push. |
| Firebase Storage bucket `chat-attachments` | Must migrate | Supabase Storage private bucket `chat-attachments` (4 MB, allowed MIME types, server-only writes, signed URLs valid 900 s) |
| Firebase Admin SDK (`firebase-admin`) | Must migrate | Server-side Supabase REST/Auth/Storage calls with `SUPABASE_SERVICE_ROLE_KEY` in `chat-backend.js` only |
| Firebase custom tokens (`/api/chat/firebase-token`, `firebase-auth`) | Must migrate | Existing Supabase Auth session (`MMDB.client.auth.getSession()`); RLS uses `auth.jwt() ->> 'email'` |
| Firebase client config (`/api/chat/firebase-config`, `firebase-config.js`) | Safe to remove | Removed. `/api/chat/config` reports Supabase realtime/attachment settings only. |
| FCM push (`/api/chat/push-notify`, `firebase-messaging-sw.js`, VAPID) | Optional integration | Removed from runtime. Browser alerts while the app is open are kept. Web Push is an optional future addition and must not block Phase 8. |
| Firebase rules (`database.rules.json`, `storage.rules`, `firebase.json`) | Must migrate | Postgres RLS + Storage read policy + Realtime Authorization policies in the Phase 8 migration. Files removed. |
| Gemini API (`/api/chat/gemini`) | Optional integration | Kept unchanged. Works only when `GEMINI_API_KEY` is set. |
| `scripts/backfill-seller-email.js` | Safe to remove after verification | Retired. Seller is derived from `stores.owner_email` in `conv_is_member`; there is no `seller_email` column to backfill. |
| `scripts/migrate-internal-notes.js` | Safe to remove after verification | Retired. Internal notes are rows in `support_messages` with `is_internal = true`; no legacy Supabase/Firebase split exists in the Supabase database. |
| `scripts/audit-orphan-attachments.js` | Must migrate | Rewritten for Supabase Storage + REST. Dry run is still the default; deletion needs `--apply --confirm-delete`. |

## 2. Files changed

**Modified**
- `chat-backend.js` — Supabase-only attachment routes and health/config/metrics. Supabase Auth user check, service-role membership lookup (`conversations` + `stores.owner_email`, `support_tickets`), signature check, 4 MB limit, Storage upload/delete, 15-minute signed URLs, uploader-only delete. Gemini route kept. Firebase routes removed.
- `messages.js` — Supabase-only messaging frontend: RLS `select`/`insert`, RPCs, Postgres Changes subscriptions, private typing/presence channels, attachment routes, working admin dashboard (tickets, conversations, reports, activity, internal notes, status updates), report form. FCM/push code removed.
- `index.html` — removed the Firebase SDK script tags and `firebase-config.js`; loads `messages.js?v=3`.
- `package.json` — removed Firebase dependencies and Firebase-only scripts; `test:rules` now runs Supabase RLS/Realtime static tests; scripts updated.
- `supabase/migrations/20261227_phase8_messaging.sql` — now the **active** additive Phase 8 migration (was marked superseded). See section 3.
- `scripts/audit-production-config.js` — Supabase-only audit: requires `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; optional `GEMINI_API_KEY`; notes existing platform variables (no values printed).
- `scripts/audit-orphan-attachments.js` — Supabase Storage/REST version.
- `.env.example` — Supabase-only template with placeholders.
- `sw.js` — cache version bumped so browsers load the new messaging code.
- `tests/attachment-auth.test.js`, `tests/attachment-routes.test.js`, `tests/production-config.test.js`, `tests/orphan-attachments.test.js` — rewritten for Supabase.
- `docs/PHASE8_CLOUD_DEPLOYMENT.md` — added a superseded banner pointing here.
- `docs/SUPABASE_SCHEMA_DIFF.md` — added a Phase 8.2.3 note.

**Added**
- `tests/supabase-security.test.js` — server-side authorization, message ownership, internal notes, report privacy, secret separation.
- `tests/rules/supabase-messaging-rls.test.js` — static RLS/Storage/function-permission contract tests over the migration SQL.
- `tests/rules/supabase-realtime.test.js` — static Realtime publication/private-channel tests.

**Removed (after replacement tests passed)**
- `firebase-config.js`, `firebase-messaging-sw.js`, `firebase.json`, `database.rules.json`, `storage.rules`
- `scripts/backfill-seller-email.js`, `scripts/migrate-internal-notes.js`
- `tests/fcm-push.test.js`, `tests/backfill-seller-email.test.js`, `tests/migrate-internal-notes.test.js`, `tests/rules/database.rules.test.js`, `tests/rules/storage.rules.test.js`

## 3. Proposed database changes (NOT applied)

One additive migration: `supabase/migrations/20261227_phase8_messaging.sql`.
It does not touch, drop, truncate or recreate Phase 1–7 tables or data. It uses
`create table if not exists`, `create or replace function` and drops only its own
named policies before creating them.

1. **Tables (7):** `conversations`, `messages`, `support_tickets`, `support_messages`, `message_reports`, `communication_notifications`, `comm_audit_logs`, with indexes and dedupe keys.
2. **Membership helpers:** `conv_is_member`, `ticket_access`, `chat_attachment_allowed`, `chat_channel_allowed`.
3. **RPCs:** `comm_start_conversation`, `support_create_ticket`, `support_rpc_attach_first_message`, `comm_rpc_mark_delivered`, `comm_rpc_mark_read`, `comm_rpc_delete_message`, `comm_rpc_report_conversation`, `comm_admin_resolve_report`, `support_rpc_update_ticket`.
4. **Triggers:** sender identity and membership checks, 4000-char body, attachment path prefix, 4 MB limit, allowed MIME types, internal-note guards, rate limits (30/min, 8/10 s), conversation preview, notifications, ticket status/read handling, audit logs.
5. **RLS (enabled on all 7 tables):** member/admin reads; sender-only inserts; no client update/delete on messages; admin updates on tickets/reports; recipients read/update their own notifications; audit logs admin-only; `support_messages` hides `is_internal` rows from non-admins; tickets/reports created only through RPCs.
6. **Storage:** private bucket `chat-attachments`, 4 MB limit, allowed types (JPEG, PNG, WEBP, GIF, PDF, TXT). Browser insert/update/delete policies are removed/absent; uploads and deletes are server-side only. A member read policy remains as defense in depth.
7. **Realtime:** tables added to `supabase_realtime` publication; `replica identity full`; private channel policies `chat realtime receive` and `chat realtime send` on `realtime.messages` limited to `chat_channel_allowed(topic)` for `broadcast` and `presence`.

Expected live counts after applying: 90 tables (83 + 7). `npm run check:schema` still passes because extra live tables are informational.

After applying: set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in Vercel (Production and Preview). Public URL/anon are already in `config.js`; the service role key must be server-only.

## 4. Security behaviour

- Every browser read/write uses the signed-in Supabase session and RLS. The browser never receives the service role key.
- Conversation access: customer (`customer_email`), store owner (`stores.owner_email`) or admin (`public.is_admin()`). Everyone else is denied by RLS and by server checks.
- Support access: ticket customer or admin. Internal notes are never returned to customers by RLS; clients also filter them.
- Reports: only the reporter and admins can read; only admins can resolve.
- Attachments: server checks session, membership and real magic bytes; rejects wrong type, empty file, oversize, spoofed type, non-member and missing target; signed URLs expire after 900 s; delete requires the uploader's own email in the path (admins cannot delete another user's file).
- Typing/presence: private `conv:<uuid>` channels; `realtime.messages` RLS blocks joins and sends for non-members.
- Push is optional: no FCM, VAPID, Firebase service account or Firebase project is needed. Core chat, support, attachments and Realtime work without push or Gemini.

## 5. Testing

Local tests (all run without live network):

| Command | Type | Result |
| --- | --- | --- |
| `npm run lint` | Local syntax | see final report |
| `npm run test:attachment-auth` | Local, stubbed Supabase fetch | 69 tests |
| `npm run test:rules` | Local, static SQL/Realtime contract | 51 tests |
| `npm run test:chat` | Both of the above | combined |
| `npm run audit:config` | Env name/shape audit | READY locally with config.js public values + service key env |
| `npm run check:schema` | Live Supabase read-only | baseline 83 tables / 172 policies pass |
| `npm run audit:attachments` | Live Supabase Storage/REST | blocked until migration is applied (tables/bucket absent) |

**Not proven by local tests:** live RLS enforcement, live Realtime delivery, live typing/presence privacy, live Storage signed-URL expiry, real multi-user/multi-tab behaviour. These need the owner-approved migration and live tests.

## 6. Deployment sequence (owner approval required)

1. Review this document and the migration SQL. Back up the database first (Supabase Dashboard → Database → Backups, or `pg_dump`).
2. Apply `supabase/migrations/20261227_phase8_messaging.sql` in Supabase SQL Editor (or `supabase db push`). It is additive and rerunnable.
3. Confirm `npm run audit:config` prints READY with Vercel/local env.
4. Deploy the app to Vercel (or local preview) with the new frontend and `chat-backend.js`.
5. Check `GET /api/chat/health` → `ok: true`, `messagingTablesReady: true`, `storageBucketReady: true`.
6. Live tests:
   - customer, seller and admin can read their conversations/tickets; outsider gets no rows and 403 on attachments;
   - two browsers exchange messages in real time; refresh/reconnect works; multi-tab presence works;
   - typing indicator and online dot appear only for the conversation peer;
   - attachment upload (valid), invalid type, oversize (> 4 MB), signed URL works and expires after 15 minutes, uploader can delete, others cannot;
   - support ticket create/reply, admin internal note hidden from customer, status update, report + admin resolve;
   - `npm run audit:attachments` dry run shows 0 unexpected orphans.
7. Optional later: Web Push provider (FCM or another) and Gemini key.

## 7. Rollback instructions

**Before the SQL migration is applied:** no database change exists. To roll back the code, restore the previous Vercel deployment or Git commit (`a3b540c` or the owner's checkpoint tag). The old Firebase code remains available in Git history.

**After the SQL migration is applied (destructive; only with owner approval and a fresh backup):**
1. Revert the Vercel deployment / Git commit to the previous version (`a3b540c`).
2. In Supabase SQL Editor (after a verified backup), remove only the Phase 8 objects:
   ```sql
   drop table if exists public.comm_audit_logs, public.communication_notifications, public.message_reports,
     public.support_messages, public.support_tickets, public.messages, public.conversations cascade;
   drop function if exists public.chat_channel_allowed(text);
   drop function if exists public.support_rpc_attach_first_message(uuid, text, text, text, integer);
   drop function if exists public.support_rpc_update_ticket(uuid, text, text, text);
   drop function if exists public.comm_admin_resolve_report(uuid, text, text);
   drop function if exists public.comm_rpc_report_conversation(uuid, uuid, text, text);
   drop function if exists public.comm_rpc_delete_message(uuid);
   drop function if exists public.comm_rpc_mark_read(uuid);
   drop function if exists public.comm_rpc_mark_delivered(uuid);
   drop function if exists public.support_create_ticket(text, text, text);
   drop function if exists public.comm_start_conversation(text, text, text, text, text);
   drop function if exists public.chat_attachment_allowed(text);
   drop function if exists public.ticket_access(uuid);
   drop function if exists public.conv_is_member(uuid);
   drop table if exists public.admin_users;
   drop function if exists public.messages_before_insert() cascade;
   drop function if exists public.messages_after_insert() cascade;
   drop function if exists public.support_messages_before_insert() cascade;
   drop function if exists public.support_messages_after_insert() cascade;
   drop function if exists public.support_tickets_before_update() cascade;
   drop function if exists public.support_tickets_after_update() cascade;
   drop trigger if exists support_messages_before_update_trg on public.support_messages;
   drop function if exists public.support_messages_before_update() cascade;
   drop function if exists public.is_admin_email(text);
   drop policy if exists "chat realtime receive" on realtime.messages;
   drop policy if exists "chat realtime send" on realtime.messages;
   drop policy if exists "chat attachments read" on storage.objects;
   -- Delete Storage objects in bucket chat-attachments first (owner-approved, after Storage backup), then:
   delete from storage.buckets where id = 'chat-attachments';
   ```
   Phase 1–7 tables and data are not touched by this rollback.
3. Restore `firebase-config.js`, `firebase-messaging-sw.js`, `firebase.json`, `database.rules.json`, `storage.rules` from Git history only if reverting to the Firebase design.

## 8. Remaining blockers and data notes

- Migration not applied to production; live Realtime/Storage/RLS tests blocked until it is.
- Existing Firebase data (if any was ever created in a Firebase project) is separate. No Firebase project is known to be live; if one exists, export `conversations`, `messages`, `support_tickets`, `support_messages`, `support_internal_notes` before retiring it. No export was made.
- No production backups taken here; run the owner backup steps first (section 6).
- Vercel env and deployment not touched here.
- Web Push and Gemini are optional and not required for Phase 8.
