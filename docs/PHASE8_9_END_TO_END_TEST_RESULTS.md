# Phase 8 + 9 — End-to-End Test Results

Date: 2026-12-24
Project: `frogjclbysokffmlulur` (isolated test project only)
Status: PASS

## Automated checks (static)
- `npm run lint` — PASS
- `npm run test:rules` — 109/109 PASS
- `npm run test:attachment-auth` — 69/69 PASS
- `npm run check:schema` — PASS ("Schema check passed: 83 tables, 172 policies, all RLS enabled as in supabase/schema.sql.")
- `npm run audit:config` — READY (production `config.js` restored)

## Live database suite (test project)
Command (needs the local server on port 3004 started with `.env.test`, because the attachment checks call it):
```
set -a; . ./.env.test; set +a; node scripts/verify-phase8-9-live.js
```
Result: **86/86 passed, 0 failed.** The script refuses to run unless the target ref is `frogjclbysokffmlulur`.

Covered:
- Auth of both test accounts, base RLS and privilege checks.
- Phase 8: `comm_rpc_*` functions, conversation/message/support RLS, triggers, notifications, message reports, admin access, spoofed sender neutralized.
- Attachments: upload, signed URL, download (HTTP 200), delete, spoofed sender/foreign target rejection, support-ticket attachment.
- Phase 9: security events, risk events and review, account restrictions (admin set/clear, owner clear denied, direct insert denied), seller trust, security settings visibility, security audit log visibility, security reports (file, view, resolve).

## Two-account browser testing (test project)
Environment: local dev server on port 3004 started with `.env.test` (test `SUPABASE_URL`, service key, `ADMIN_PASSCODE`); `config.js` temporarily pointed at `https://frogjclbysokffmlulur.supabase.co` for the browser sessions, then restored from backup (`git diff config.js` is empty). Two separate browser contexts: admin and regular buyer.

Verified:
- **Public portals** (signed out): home, stores, digital, services, jobs, storefronts, orders, account, messages, support, admin gate — all render, no console errors.
- **Buyer portals** (signed in): account, orders, rewards, digital, services, jobs, storefronts, messages ("My conversations"), support ("Support tickets"), seller dashboard (`#/seller`) — all render with no console errors and no failed API requests.
- **Admin dashboard** (signed in via the owner sign-in): all 21 tabs render with no "module unavailable" or errors, including:
  - "Phase 8 Messages & Support": connected status, Conversations 1, Active tickets 2, Messages today 12, support ticket list (`SUP-…`) and conversations.
  - "Phase 9 Security & Trust": overview counters (8 security events, 0 suspicious logins, 2 high-risk accounts, 2 risk events, 0 restricted accounts) and recent security events.
- **Two-account chat**:
  - Buyer opened store `test-store-admin` → "Message seller" → "💬 Chat with seller" → conversation opened ("Connected · live updates").
  - Buyer sent a message; admin signed in (landed on `#/admin`) and opened the same conversation (`#/messages/<id>`) and saw the buyer message.
  - Admin replied; the buyer's open page showed the reply in realtime without a reload.
- **Attachment through the UI**: buyer attached a PNG and sent it; the image loaded for the buyer and for the admin from `frogjclbysokffmlulur.supabase.co` storage via signed URL.
- **Support center**: the live-suite ticket is listed in the admin "Phase 8 Messages & Support" tab and in the buyer Support Center.

## Defects found and fixed during testing
1. **Attachment signed URL 404** — `chat-backend.js` `storageSignedUrl` ignored the `/storage/v1` prefix returned in Supabase Storage signed URLs (`/object/sign/...`). Fixed to handle absolute URLs, `/storage/v1/...`, `/object/...` and bare paths. Unit test expectation in `tests/attachment-routes.test.js` updated. Live check now downloads with HTTP 200.
2. **Messaging showed "not signed in" after admin sign-in inside the app** — `messages.js` `ensureSession()` cached an empty session at app boot and only registered `onAuthStateChange` when a session already existed, so the admin SPA sign-in did not update it until a page reload. Fixed: always register the auth listener, and re-read the session when the cached value is empty. Retested in the browser: admin opened the conversation and replied without a reload.
3. **Stray `EOF` line at the end of `suki.js`** — caused `Uncaught ReferenceError: EOF is not defined` on every page load and could block the app boot while the script ran. Removed; `node --check suki.js` passes and Suki Rewards renders.
4. **Phase 9 migration function permissions** — added the "3b) FUNCTION PERMISSIONS" block to `20261228_phase9_security.sql` (and applied the same grants on the test project).
5. **Live test expectation for spoofed sender** — the trigger rewrites a forged `sender_email` to the real JWT email (no impersonation). Test renamed to `msg_spoof_sender_neutralized` and accepts rejection or a row owned by the real user.

## Observations (not changed)
- Two old attachments from the earlier live test run were deleted on purpose (`attachment-delete` test); the remaining messages that reference them produce `404 Attachment not found` from `/api/chat/attachment-url` when the thread loads. The UI handles this; it is expected for deleted attachments.
- Cold load in the preview environment took about 7 seconds before the first render because the boot sequence waits for database init. Not specific to Phase 8/9.

## Not verified
- Production behavior (production was not modified and no migration was applied there).
- Real email/push delivery, since no external notification provider is configured.
