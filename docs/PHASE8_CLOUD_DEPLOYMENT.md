# Phase 8 — Cloud-ready Messaging Architecture & Deployment Guide

> **SUPERSEDED for the Phase 8 runtime (Phase 8.2.3):** MoryonMarket now uses a
> **Supabase-only** messaging stack on Vercel + Supabase. The Firebase sections
> below are kept for historical reference only. Current architecture, migration,
> rollback and live-test steps are in `docs/PHASE8_SUPABASE_MIGRATION.md`.

This guide explains how the Phase 8 communication system is built, what it costs while developing, and how to move it to a DigitalOcean VPS later. No VPS or paid service is needed for development right now.

## 1. What runs where

| Part | Where it runs now | Notes |
| --- | --- | --- |
| Frontend UI (`messages.js`, `orders.js`, `app.js`, `admin.js`) | Static site (existing host, local `server.js`, or future VPS behind Nginx) | No build step. |
| Data + security (conversations, messages, support tickets, notifications, audit, presence, typing) | Firebase Realtime Database | Firebase Security Rules enforce every read/write. Supabase remains the source of truth for accounts, stores, products and orders. |
| Real-time delivery (new messages, ticket updates, notifications, typing, presence) | Firebase Realtime Database (WebSocket) | Firebase client SDK reconnects automatically. |
| Attachments | Firebase Storage private bucket `chat-attachments` | 4 MB limit (fits the Vercel 4.5 MB body cap), signature-checked file types, short-lived signed URLs issued only to conversation or ticket members. |
| Optional AI support | Gemini API via `/api/chat/gemini` (server-side key) | Rate-limited proxy; can be disabled by leaving `GEMINI_API_KEY` unset. |
| Health & status API (`/api/chat/health`, `/api/chat/config`, `/api/chat/metrics`) | `chat-backend.js` (Node, no dependencies) | Works locally (`node server.js`), on Vercel (`api/chat/[...path].js`), or on a VPS. |

The messaging layer is separated from presentation: the frontend uses Supabase for accounts and Firebase for messaging data, attachments and real-time updates. A future VPS can serve the same static frontend plus the same API.

## 2. Firebase setup (Phase 8)

Phase 8 now uses Firebase. The old Supabase migration `supabase/migrations/20261227_phase8_messaging.sql` is superseded and is no longer applied.

1. Create a Firebase project and enable Realtime Database and Storage.
2. Set the public client config in `firebase-config.js` or as server environment variables (`FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`, `FIREBASE_VAPID_KEY`).
3. Create a service account and set `FIREBASE_SERVICE_ACCOUNT_JSON` on the server.
4. Publish `database.rules.json` to Realtime Database rules and `storage.rules` to Storage rules.
5. (Optional) Add `GEMINI_API_KEY` for AI support features.
6. Deploy the FCM service worker `firebase-messaging-sw.js` at the site root.

It creates:
- Tables: `conversations`, `messages`, `support_tickets`, `support_messages`, `message_reports`, `communication_notifications`, `comm_audit_logs`
- RLS policies on all 7 tables (members / owners / admin only; internal admin notes hidden from customers)
- Server-side validation + rate-limit triggers on message inserts (30 messages/minute, 8 per 10 seconds per sender; 4000 character limit; safe attachment types <= 4 MB)
- Security-definer RPCs: `comm_start_conversation`, `comm_rpc_mark_delivered`, `comm_rpc_mark_read`, `comm_rpc_delete_message`, `comm_rpc_report_conversation`, `comm_admin_resolve_report`, `support_create_ticket`, `support_rpc_update_ticket`
- Realtime publication for `messages`, `conversations`, `support_tickets`, `support_messages`, `communication_notifications`, `message_reports`
- Private Storage bucket `chat-attachments` + storage policies

## 3. Environment variables

Frontend (`config.js` + `firebase-config.js`):
- `SUPABASE_URL` and `SUPABASE_ANON_KEY` (still used for accounts, stores, products, orders).
- Firebase client config (see `firebase-config.js` or `/api/chat/firebase-config`).

Server / VPS / Vercel environment:
- `PORT` — port for `node server.js` (default `3000`; use `3004` locally if that is your preview port)
- `SUPABASE_URL` and `SUPABASE_ANON_KEY` — used for account verification and health checks.
- `FIREBASE_SERVICE_ACCOUNT_JSON` — **server only**, Firebase service account JSON. Required for `/api/chat/firebase-token`.
- `GEMINI_API_KEY` — **server only**, optional, for `/api/chat/gemini`.
- Firebase client config may also be provided as `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`, `FIREBASE_VAPID_KEY`.
- For a future directly-connected Postgres service on the VPS: `DATABASE_URL` (Supabase pooled connection string, port `6543`) — keep it in a `.env` file readable only by the service user.

Never commit real keys. The repo's `.gitignore` already excludes local secret files.

## 4. Local development

```bash
cd morionmarket
npm ci
PORT=3004 node server.js
# open http://localhost:3004/
# health check: http://localhost:3004/api/chat/health
```

Dependencies: Node.js 18+ (VPS: Node.js 20 LTS recommended), `firebase-admin` (server only) and Supabase JS v2 loaded by the frontend from `esm.sh` (already used by `db.js`).

### Local rules tests (Firebase Emulator, demo project only)

```bash
cd morionmarket
npm run test:attachment-auth   # server attachment checks, sessions, MIME signatures, limits (no emulator, no live calls)
npm run test:rules             # database.rules.json + storage.rules in the Firebase Emulator
npm run test:chat              # both
```

The rules tests use only the local demo project `demo-morionmarket` (`firebase.json`). They need Java 11+ on `PATH` for the Database and Storage emulators. The firebase-tools CLI downloads the emulator JARs once. The tests never connect to a live Firebase project and never deploy rules.

## 5. Free-tier limits during development (Supabase Free plan)

- Database: 500 MB, 2 active projects, project pauses after ~1 week of inactivity.
- Realtime: up to 200 concurrent connections and 2 million messages/month on the Free plan; 100 channels per connection. For a small Marinduque marketplace this is enough for development and early use. Realtime `postgres_changes` scales per row change per subscriber; for heavy chat volume later, move to filtered channels or a dedicated WebSocket service.
- Storage: 1 GB total legacy bucket policy cap of 5 MB per file; the chat app limit is 4 MB.
- Egress (bandwidth): 5 GB/month.
- Auth: 50,000 monthly active users.
- If the project is paused, messaging goes offline until the project is restored. A VPS does not remove this dependency on the hosted Supabase project.

## 6. Security model (summary)

- Firebase custom tokens are issued only by `/api/chat/firebase-token` after the server verifies the Supabase session. The token carries `email` and `admin` claims. Admin access is limited to the owner emails.
- Realtime Database rules in `database.rules.json` deny root reads of private data. Users can read only their own conversations (by `customer_email` or `seller_email`), their own messages, their own notifications and their own support tickets. Admin claims can read all.
- Message writes require conversation membership and `sender_email == auth.token.email`. A receiver may update only `read_at` and `delivered_at` on a peer message. Message body is limited to 4000 characters.
- Conversations store both `customer_email` and `seller_email`. Creation requires the signed-in user to be the customer. Sellers cannot change the customer, and customers cannot change conversation ownership.
- Support tickets are readable by the ticket customer or an admin. Only admins can change status, priority or assignment. Internal admin notes are stored in the separate `support_internal_notes/<ticketId>/<noteId>` path, which only admins can read or write. Customers cannot read that path or create a message with `is_internal: true` in `support_messages` (enforced by rules, not only hidden in the UI).
- Attachments live in the private Storage bucket `chat-attachments` at `conv/<convId>/<email>/<file>` or `support/<ticketId>/<email>/<file>`, with a random UUID file name. `storage.rules` denies all direct client reads and writes. Uploads go only through `POST /api/chat/attachment-upload?kind=conv|support&id=<id>` (session token in `Authorization: Bearer`, file bytes in the request body, file type in `Content-Type`). The server checks the Supabase session, rejects spoofed Content-Type headers by checking the real file signature (magic bytes) for JPEG, PNG, WEBP, GIF, PDF and TXT, enforces the 4 MB limit, checks conversation or ticket membership, then writes the file with the Admin SDK. `/api/chat/attachment-url` checks membership and file existence, then returns a 15-minute signed URL. `/api/chat/attachment-delete` lets only the original uploader remove their own file (membership checked); a missing file returns 404.
- Typing indicators live at `typing/<convId>/<firebaseUid>`. Rules require the key to equal the signed-in Firebase uid, require conversation membership, require `email == auth.token.email`, and require a numeric `at`. Only conversation members and admins can read typing keys; guests and outsiders cannot.
- Message reports are readable and editable only by admins. A reporter can create a report only for their own email with `status: open` and cannot set `admin_note`, `resolved_by` or `resolved_at`.
- Firebase Admin credentials stay in `FIREBASE_SERVICE_ACCOUNT_JSON` on the server only. If `FIREBASE_PROJECT_ID` is set, the service account `project_id` must match it, and default `FIREBASE_DATABASE_URL` / `FIREBASE_STORAGE_BUCKET` names must belong to the same project. After the Admin app starts, a later change of project or bucket is rejected with 503.
- Server error logs use `logServerError` and `redactSensitive`, which remove service account JSON, API keys, bearer tokens, JWTs, PEM blocks and long token-like strings. Client error responses are generic; details stay in server logs only.
- Deleting a conversation message soft-deletes the message first, then removes the sender's own stored attachment best-effort. A failed Storage delete leaves a file that cannot be read by non-members; remove such files in the Firebase console if needed.
- Requests to `/api/chat/gemini`, `/api/chat/attachment-url`, `/api/chat/attachment-upload` and `/api/chat/attachment-delete` require a valid Supabase session. Gemini has an in-memory limit of 20 requests per minute per user, a 20-second timeout, one retry on 429/503, and a model allowlist.
- Browser notifications are opt-in and appear only while the site is open and connected. FCM background push needs live credentials and browser testing.

## 7. Moving to a DigitalOcean VPS later (optional, paid)

Example: a 1 GB RAM / 1 vCPU droplet (about US$6–6.50/month, region Singapore) running Ubuntu 24.04 LTS, Nginx, Node.js 20, and `systemd` or PM2. This is a cost estimate for planning only; nothing is purchased now.

### Ports
- `22/tcp` — SSH (key-only login; firewall to your IP if possible)
- `80/tcp` — HTTP → redirect to HTTPS (Certbot)
- `443/tcp` — HTTPS + WSS (Nginx reverse proxy, TLS via Let's Encrypt)
- App binds to `127.0.0.1:3000` only; do not expose it publicly.
- Outbound `443` to `https://<project>.supabase.co` for REST, Auth, Storage and Realtime (`wss://`).

### Steps
```bash
# 1) Server prep
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx git
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 2) App user and files
sudo useradd --system --create-home --shell /usr/sbin/nologin morion
sudo -u morion git clone <your-repo-url> /home/morion/app
# copy morionmarket files into /home/morion/app

# 3) Environment (server-side only)
sudo -u morion tee /home/morion/app/morionmarket/.env >/dev/null <<'EOF'
PORT=3000
SUPABASE_URL=https://ofetqprrcpomjnrhdfga.supabase.co
SUPABASE_ANON_KEY=<anon key>
# DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
EOF
sudo chmod 600 /home/morion/app/morionmarket/.env

# 4) systemd service (logs go to journald)
sudo tee /etc/systemd/system/morionmarket.service >/dev/null <<'EOF'
[Unit]
Description=MorionMarket web + chat health API
After=network.target

[Service]
Type=simple
User=morion
WorkingDirectory=/home/morion/app/morionmarket
EnvironmentFile=/home/morion/app/morionmarket/.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now morionmarket

# 5) Nginx (HTTPS + WebSocket upgrade for future local WS gateway)
sudo tee /etc/nginx/sites-available/morionmarket >/dev/null <<'EOF'
server {
  listen 80;
  server_name your-domain.example;
  client_max_body_size 8m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
}
EOF
sudo ln -s /etc/nginx/sites-available/morionmarket /etc/nginx/sites-enabled/morionmarket
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your-domain.example

# 6) Firewall
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

### Health checks and logs
- `curl -fsS https://your-domain.example/api/chat/health` → `{ "ok": true, ... }`
- `journalctl -u morionmarket -f` for app logs; `/var/log/nginx/access.log` and `error.log` for proxy logs.
- Add an external uptime monitor (for example UptimeRobot free tier) on `/api/chat/health`.

### Real-time on the VPS
Two options, both keep the same database and RLS model:
1. **Recommended:** keep Supabase Realtime for chat events (`wss://<project>.supabase.co`) and run only the static frontend + health API on the VPS. Least work, no extra moving parts.
2. **Full self-hosted WebSocket gateway (later, if realtime volume grows):** add a Node process with `ws` behind the same Nginx `Upgrade` block, authenticated by the Supabase JWT and authorized through the same Postgres functions (`conv_is_member`, `ticket_access`). The frontend already queues unsent text in `localStorage` and re-syncs missed rows on reconnect, so switching transports does not lose messages.

### Expected recurring costs (planning estimates only)
| Item | Estimated cost |
| --- | --- |
| Supabase Free plan (development / early use) | US$0 |
| Supabase Pro (when you need no pausing, backups, more limits) | about US$25/month |
| DigitalOcean droplet 1 GB (Singapore) | about US$6–6.50/month |
| Domain name | about US$10–15/year |
| TLS certificate (Let's Encrypt) | US$0 |

No paid service is required now. Nothing was purchased in this phase.

## 8. Known limitations (honest list)

- In-page browser notifications work only while the site is open and the realtime connection is alive. FCM background push is implemented (token registration, preferences, server send route) but needs VAPID keys, a real browser permission and live device tests; it is not live-tested yet.
- Online presence shows "online now" only for users who have the site open with a live session.
- Message search loads message bodies from conversations the account can read and filters them in the browser; there is no server-side full-text index yet.
- Attachments are stored in Firebase Storage. Soft-deleting a message removes the stored file best-effort for the uploader; unreferenced files can also be removed in the Firebase console. Vercel Functions cap the request body at 4.5 MB (a hard platform limit), so the app limit is 4 MB on every host. To allow larger files, either host `server.js` on a Node VPS (Nginx `client_max_body_size` can be raised) or switch to direct signed uploads with a server-issued signed policy that enforces `content-length-range`. This 4 MB limit has not been tested on a live Vercel deployment. The upload route reads raw bytes, so the platform must pass the body stream (`bodyParser: false`, already set for the chat API).
- Internal admin notes now live in the admin-only `support_internal_notes` path. Before deploying rules, check whether live `support_messages` contains old messages with `is_internal: true`; if yes, move them to `support_internal_notes` and delete them from `support_messages` (the new rules block new internal messages there, but cannot filter old children on a ticket read).
- Conversations created before Phase 8.1 do not have a `seller_email` field. Run the backfill before sellers use the new rules: `npm run migrate:seller-email` (dry run) then `npm run migrate:seller-email -- --apply`.
- Local demo mode (no Supabase session) does not store chat messages locally; the UI shows a clear live-database gate instead of fake conversations.
- A soft-deleted message removes the stored attachment only when the uploader's browser still has a valid session and network access. Files left behind stay private in Storage and can be removed in the Firebase console.

## 9. Phase 8.1.3 deployment and rollback

No rules or production settings were deployed in this phase. The owner must approve each live step.

### 9.1 Before deployment

1. Set all required server variables in Vercel and in any local `.env` (never commit them): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`, `FIREBASE_VAPID_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, and optionally `GEMINI_API_KEY`.
2. Confirm the service account and `FIREBASE_PROJECT_ID` are from the same Firebase project, and that `FIREBASE_DATABASE_URL` and `FIREBASE_STORAGE_BUCKET` match that project. The server returns 503 on a clear mismatch.
3. Run `npm run lint`, `npm run test:rules`, `npm run test:attachment-auth`, and `npm run test:chat`.
4. Back up Realtime Database rules and data from the Firebase console (or `firebase database:get / --project <id> > backup.json`).
5. Run the seller email backfill in dry-run mode, then apply it:
   ```bash
   npm run migrate:seller-email
   npm run migrate:seller-email -- --apply
   ```
   The script reads `stores.owner_email` from Supabase and writes `conversations/<id>/seller_email` with the Admin SDK. It does nothing without `--apply`.

### 9.2 Deploy rules (owner approval only)

```bash
firebase deploy --only database,storage --project <firebase-project-id>
```

This publishes `database.rules.json` and `storage.rules`. Do not run it from CI or automatically.

### 9.3 Vercel checks

- API routes: `/api/index` (rewrites in `vercel.json`) and native `/api/chat/[...path].js`, both with `bodyParser: false` so the raw upload stream reaches the handler.
- Attachment limit stays 4 MB (below the 4.5 MB Vercel Functions body cap). Larger files need a Node VPS or direct signed uploads.
- `maxDuration` is 30 seconds for `api/**/*.js`. Supabase session checks time out after 8 seconds; Gemini calls time out after 20 seconds and retry once on 429/503.
- Live checks after deployment: `/api/chat/health`, upload a file under 4 MB as a member, open the signed URL as the same member, try the same URL as an outsider (must be 403), delete the file as the uploader, and try deleting it as another user (must be 403). These live checks were not performed in this phase.

### 9.4 Rollback

1. **Rules:** restore the previous rules JSON from the backup or from Git, then run `firebase deploy --only database,storage --project <firebase-project-id>` again. The previous rules work without the new `support_internal_notes` path.
2. **App code:** use Vercel instant rollback to the previous deployment, or revert the code commit and redeploy. No database table changes are needed.
3. **Internal notes:** if you roll back to an older UI, notes stored in `support_internal_notes` are not shown there. Export that path first from the Firebase console if you need to keep them visible.
4. **seller_email backfill:** added `seller_email` values are safe for older code. Remove them only if you also restore the older conversation rules.
5. **Attachments:** stored files are unchanged by a rollback. Keep `storage.rules` deny-all so files stay private.

### 9.5 Production checklist

- [ ] Firebase client and server variables set in Vercel (no secrets in the repo).
- [ ] `FIREBASE_PROJECT_ID`, service account project, database URL and Storage bucket belong to the same project.
- [ ] `npm run lint` passes.
- [ ] `npm run test:rules` passes (37+ emulator tests).
- [ ] `npm run test:attachment-auth` passes.
- [ ] `npm run test:chat` passes.
- [ ] Old `is_internal` support messages checked and moved if any exist.
- [ ] Seller email backfill dry run and apply done.
- [ ] Rules backed up before deployment.
- [ ] Rules deployed only with owner approval.
- [ ] Live two-account upload, signed URL, delete and outsider-denied checks passed in real browsers.
- [ ] One live upload under 4 MB verified on Vercel.
- [ ] Rollback steps known and backup files kept.

**Current decision:** code and local tests are ready for owner review. Production deployment stays on hold until the missing Firebase and Gemini credentials are set, the backfill is reviewed, rules are deployed with approval, and the live browser and Vercel checks pass.

## 10. Phase 8.1.4 — live integration verification and deployment preparation

Nothing was deployed in this phase. No production data or credentials were changed.

### 10.1 Production configuration audit

Run the audit script. It prints only variable names and status, never values:

```bash
npm run audit:config
```

It exits with code 1 while a required variable is missing or invalid. Set the same names in Vercel → Project → Settings → Environment Variables (Production and Preview) for the server, and in `firebase-config.js` or the server env for the browser. Do not put server-only values in `firebase-config.js`.

| Variable | Where | Required | Purpose |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Server env | Yes | Account check, health check. |
| `SUPABASE_ANON_KEY` | Server env | Yes | Supabase Auth `/auth/v1/user` check. Must be the anon key, not service_role. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server env / local scripts | No | Seller email backfill and schema check scripts only. Never expose in browser. |
| `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL` | Server env or `firebase-config.js` | Yes | Firebase web SDK config. Public values. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET` | Server env or `firebase-config.js` | Yes | Must match the service account project and bucket. |
| `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID` | Server env or `firebase-config.js` | Yes | Firebase web app and FCM sender. |
| `FIREBASE_VAPID_KEY` | Server env or `firebase-config.js` | No | FCM web push. Needed only when FCM token registration is added. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Server env only | Yes | Admin SDK: custom tokens, attachment upload/URL/delete, migrations. |
| `GEMINI_API_KEY` | Server env only | No | AI support. When unset, `/api/chat/gemini` returns 503. |
| `PORT` | Local / VPS | No | Local server port. Vercel sets its own port. |

The audit also checks that `SUPABASE_ANON_KEY` is not a `service_role` token, that `FIREBASE_DATABASE_URL` and `FIREBASE_STORAGE_BUCKET` belong to `FIREBASE_PROJECT_ID`, and that `FIREBASE_SERVICE_ACCOUNT_JSON` parses with project, client_email and private_key fields.

Local audit result in this phase: **NOT READY**. Missing: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, all Firebase variables and `GEMINI_API_KEY`. Only `SUPABASE_SERVICE_ROLE_KEY` is set. Vercel environment is **NOT TESTED** because no Vercel access is available here.

### 10.2 Data migration safety (`seller_email` backfill)

Script: `scripts/backfill-seller-email.js` (`npm run migrate:seller-email`).

- Dry run by default. Nothing is written without `--apply`.
- Reads `stores` from Supabase and `conversations` from Firebase with the Admin SDK.
- Fills `seller_email` only when `conversations/<id>/seller_email` is empty or missing.
- Duplicate conversations for the same store each get the same `stores.owner_email`. Nothing is merged or deleted.
- A conversation whose store is missing or has no `owner_email` is listed as unresolved and skipped.
- An existing `seller_email` that differs from `stores.owner_email` is listed as a conflict and kept unchanged for manual review.
- The script stops when `FIREBASE_SERVICE_ACCOUNT_JSON.project_id` does not equal `FIREBASE_PROJECT_ID`.

Backup before apply:

```bash
firebase database:get /conversations --project <firebase-project-id> > conversations-backup.json
firebase database:get / --project <firebase-project-id> > rtdb-full-backup.json
```

Apply and rollback:

```bash
npm run migrate:seller-email                # review the dry-run list first
npm run migrate:seller-email -- --apply     # writes only the planned seller_email values
```

To roll back, remove `seller_email` only from the conversation IDs listed in the dry-run output, or restore the backup with `firebase database:set /conversations conversations-backup.json --project <id>`. Added `seller_email` values are safe for older code; do not keep the new rules without the backfill for old conversations.

### 10.3 Legacy internal notes (`is_internal: true`)

Script: `scripts/migrate-internal-notes.js` (`npm run migrate:internal-notes`).

- Dry run by default. Nothing is written or removed without `--apply`.
- Finds `support_messages/<ticketId>/<msgId>` records where `is_internal === true` (string `"true"` and other truthy values are ignored).
- Writes a note to `support_internal_notes/<ticketId>/<msgId>` with `sender_email`, `sender_role`, `body`, `is_internal: true`, `created_at` and `migrated_from: 'support_messages'`, then removes the legacy row. The write happens first.
- An existing destination note with the same ID is reported as a conflict and left unchanged.
- Records without `sender_email`/`created_at` or with a non-string body are reported as unresolved and left unchanged.
- With `--apply`, a JSON backup is written first to `backups/internal-notes-<timestamp>.json` (gitignored, mode 600).
- The script stops when the service account project does not match `FIREBASE_PROJECT_ID`.

```bash
npm run migrate:internal-notes                # identify old internal notes
npm run migrate:internal-notes -- --apply     # move them and remove legacy rows
```

Customer access check: the emulator rules tests (`npm run test:rules`) confirm that a signed-in customer cannot read or write `support_internal_notes`, cannot create an `is_internal: true` message in `support_messages`, and that guests and outsiders are denied. Live customer access is **BLOCKED BY MISSING CREDENTIALS** until rules are deployed.

Rollback: restore the legacy rows from the backup file or the RTDB backup, then remove the migrated notes from `support_internal_notes`. Do this only together with a rules rollback if the old UI must show the notes again.

### 10.4 Live integration test procedure

Run these checks with three real accounts (customer, seller, admin) and one outsider account after rules are deployed. Mark each line PASSED or FAILED with a date and browser. Do not simulate a live pass.

| # | Check | How | Status in this phase |
| --- | --- | --- | --- |
| 1 | Customer authentication | Sign in as customer, open Messages, confirm Firebase custom token works and conversations load. | BLOCKED BY MISSING CREDENTIALS |
| 2 | Seller authentication | Sign in as seller, confirm only own store conversations load (needs seller_email backfill). | BLOCKED BY MISSING CREDENTIALS |
| 3 | Admin authentication | Sign in with an owner email, confirm admin ticket and report views load. | BLOCKED BY MISSING CREDENTIALS |
| 4 | Unauthorized outsider access | Outsider opens another user's conversation URL and tries RTDB read and `/api/chat/attachment-url`; must be denied (403 / permission denied). | BLOCKED BY MISSING CREDENTIALS |
| 5 | Attachment upload, download, delete | Customer uploads PNG/PDF/TXT under 4 MB; member opens signed URL; uploader deletes; other member cannot delete (403). | BLOCKED BY MISSING CREDENTIALS |
| 6 | Signed URL expiration | Open signed URL before 15 minutes (works) and after 15 minutes (fails). | BLOCKED BY MISSING CREDENTIALS |
| 7 | Typing indicators | Customer types while seller has the chat open; seller sees the typing text; outsider cannot read `typing/<convId>`. | BLOCKED BY MISSING CREDENTIALS |
| 8 | Internal admin notes | Admin adds an internal note on a ticket; admin sees it; customer reloads the ticket and does not see it; customer RTDB read of `support_internal_notes` is denied. | BLOCKED BY MISSING CREDENTIALS |
| 9 | Message reports | Customer submits a report for own email; admin sees and resolves it; customer cannot read `message_reports`. | BLOCKED BY MISSING CREDENTIALS |
| 10 | Gemini | POST `/api/chat/gemini` with a valid session; check reply, model allowlist, rate limit 20/min, and 503 when key is unset. | BLOCKED BY MISSING CREDENTIALS |
| 11 | FCM | Needs VAPID key, service worker registration, token storage and a server send path. Client token registration is not built yet. | BLOCKED — NOT IMPLEMENTED YET |
| 12 | Vercel upload under 4 MB | On the live Vercel URL, upload a file just under 4 MB as a member and open the signed URL. | BLOCKED — NO VERCEL ACCESS |
| 13 | Vercel over 4 MB | Upload a file over 4 MB; must return 413, not a platform 413 page. | BLOCKED — NO VERCEL ACCESS |
| 14 | Local upload route (no live creds) | Covered by stubbed route tests in `npm run test:attachment-auth`. | PASSED (unit only, not live) |

Helper commands for the live checks:

```bash
# health and config
curl -fsS https://<site>/api/chat/health
curl -fsS https://<site>/api/chat/config
# signed URL (replace <token> with a real Supabase access token)
curl -fsS -X POST https://<site>/api/chat/attachment-url \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"path":"conv/<convId>/<email>/<file>"}'
# upload under 4 MB
curl -fsS -X POST "https://<site>/api/chat/attachment-upload?kind=conv&id=<convId>" \
  -H "Authorization: Bearer <token>" -H "Content-Type: image/png" --data-binary @test.png
```

### 10.5 Performance and reliability review

| Area | Current behavior | Finding / recommendation |
| --- | --- | --- |
| Firebase Admin startup | One Admin app per server process, started on first protected request. Project and bucket are recorded and later mismatches return 503. | Good. On Vercel each cold instance starts its own app; this is expected. |
| Client Firebase connection | Firebase web SDK keeps one connection and reconnects automatically. A 15-second polling sync runs only when connected state is not `connected` and a chat view is open. | Good. Listeners are removed with `.off()` when leaving a conversation. |
| Supabase check timeout | `verifySupabaseUser` aborts after 8 seconds. | Below the 30-second Vercel function limit. Good. |
| Gemini timeout and rate limit | 20-second timeout, one retry on 429/503, in-memory limit of 20 requests/minute per user, model allowlist. | The rate limit is per server instance and resets on a cold start. It is not shared across Vercel instances. For strict limits later, use a shared store or lower the limit. |
| Attachment cleanup | Delete is soft-delete first, then client best-effort `attachment-delete` of the uploader's own file. | Orphan files can stay private in Storage if the browser closes or the delete fails. Review Storage usage in the Firebase console and remove orphans manually. A scheduled cleanup job would need a message-to-file reference map; not added in this phase. |
| Presence and typing | Presence writes on connect and uses `onDisconnect().remove()`. Typing writes are throttled to one per 1.5 seconds and removed after 3 seconds or on disconnect. | Cost is low (small writes). Presence rules let any signed-in user read the whole `presence` node, and the client does not drop stale entries by timestamp. Consider checking `at` freshness and scoping presence later. |
| RTDB listeners | Conversations use two indexed queries (`customer_email`, `seller_email`), messages by conversation, typing by open conversation only. | Good. Keep `database.rules.json` indexes when rules are deployed. |
| Upload body limit | 4 MB application limit under the 4.5 MB Vercel body cap. Raw stream read (`bodyParser: false`). | Good. Do not raise the limit on Vercel. |

Cost reduction options (no paid plan required now):

- Keep `GEMINI_API_KEY` unset until AI support is needed; this turns off Gemini calls and their cost.
- Stay on the Firebase Spark plan for early use; watch Storage bytes and RTDB download for attachments and messages.
- Keep attachments at 4 MB or lower, and remove orphan files in the console.
- Keep presence and typing lean; avoid adding whole-database listeners.
- Use Vercel Hobby/Pro only as needed; the app is static with a few functions, so function invocations are the main cost driver.
- Supabase Free plan is enough for early use; upgrade only when pausing or backups become a problem.

### 10.6 Phase 8.1.4 production checklist

- [ ] Set all required variables from table 10.1 in Vercel (Production and Preview) and local `.env`.
- [ ] `npm run audit:config` prints READY.
- [ ] `npm run check:schema` passes with the live Supabase service role key.
- [ ] Back up RTDB data and current rules from the Firebase console.
- [ ] Run `npm run migrate:internal-notes` dry run, move legacy notes with `--apply`, keep the backup file.
- [ ] Run `npm run migrate:seller-email` dry run, review unresolved and conflict rows, apply, keep the backup.
- [ ] `npm run lint`, `npm run test:attachment-auth`, `npm run test:rules`, `npm run test:chat` all pass.
- [ ] Deploy rules only with explicit owner approval: `firebase deploy --only database,storage --project <id>`.
- [ ] Complete the live two-account, outsider, attachment, expiry, typing, internal-note, report, and Gemini checks in section 10.4 and record the date.
- [ ] Complete one live upload under 4 MB and one over 4 MB check on Vercel.
- [ ] Keep rollback steps from section 9.4 ready.

**Current decision:** NOT READY FOR PRODUCTION YET. Local checks pass, but live credentials are missing, no rules are deployed, the backfill and legacy note migration are not applied, and the live browser, Gemini and Vercel checks are not done.

## 11. Phase 8.1.5 — presence privacy, FCM push, rate limits and attachment cleanup

Nothing was deployed in this phase. No production credentials, rules or data were changed. FCM is implemented in code but is **NOT LIVE-TESTED** because no Firebase credentials or real device are available here.

### 11.1 What changed

- **Presence privacy:** presence moved from global `presence/<email>` to conversation-scoped `presence/<convId>/<firebaseUid>`. Rules require the key to equal the signed-in uid, the email to equal `auth.token.email`, and the user to be a conversation member (or admin). Only conversation members and admins can read it. The conversation online/offline dot still works.
- **FCM push:** device tokens live at `notification_tokens/<uid>/<tokenKey>` (own uid only; email must match the signed-in user). Preferences live at `notification_prefs/<uid>` (own uid only). A new server route `POST /api/chat/push-notify` checks membership, recipient, preferences and duplicate state, then sends a generic data-only message with the Admin SDK. Invalid or expired tokens are removed automatically. Message text is never put in a push payload.
- **Support notifications:** admins get a notification when a customer replies to a ticket; customers get a notification when an admin replies. Internal notes never create notifications.
- **Gemini limits:** per-user limit (20 per minute per user) plus a per-instance limit (120 per minute). Expired keys are pruned and the map size is capped. Responses over the limit include `Retry-After`.
- **Orphan attachments:** new dry-run script `scripts/audit-orphan-attachments.js` (`npm run audit:attachments`).

### 11.2 Firebase configuration checklist

- [ ] Firebase project with Realtime Database, Storage and Cloud Messaging enabled.
- [ ] Web app config set in `firebase-config.js` (or server env). Public values only.
- [ ] Service account JSON set as `FIREBASE_SERVICE_ACCOUNT_JSON` on the server only.
- [ ] VAPID key set as `FIREBASE_VAPID_KEY` (needed for FCM web push).
- [ ] Back up current Realtime Database rules and data before deployment.
- [ ] Deploy rules only with explicit owner approval: `firebase deploy --only database,storage --project <id>`.
- [ ] Before the new rules go live, clear the old global `/presence` node (it only holds short-lived online markers). The new client writes `/presence/<convId>/<uid>` instead.
- [ ] Do not roll out the new rules while old open tabs must keep presence. Reload old tabs after deploy.
- [ ] Confirm `storage.rules` still denies all direct client access.

### 11.3 Vercel configuration checklist

- [ ] Set every required variable from table 10.1 in Vercel (Production and Preview).
- [ ] Add `FIREBASE_VAPID_KEY` to the server env or `firebase-config.js` so `/api/chat/firebase-config` can return it.
- [ ] `npm run audit:config` prints READY.
- [ ] `/api/chat/health` shows `push.serverReady: true` and `push.clientConfigured: true`.
- [ ] `api/chat/[...path].js` and `api/index.js` keep `bodyParser: false`.
- [ ] `maxDuration` stays 30 seconds. Attachment limit stays 4 MB.
- [ ] Confirm `firebase-config.js` and `/api/chat/firebase-config` do not return server-only values. Only the public web config is returned.

### 11.4 FCM configuration checklist

- [ ] VAPID key pair exists in Firebase Console → Project settings → Cloud Messaging → Web configuration.
- [ ] `firebase-messaging-sw.js` is served from the site root.
- [ ] Service worker is registered with scope `/firebase-cloud-messaging-push-scope` so the existing PWA worker `sw.js` stays active.
- [ ] Browser permission prompt works only after the user clicks **Enable push notifications**.
- [ ] Denied permission leaves the rest of the site usable and saves no token.
- [ ] Token saved under `notification_tokens/<uid>/<tokenKey>` with `email`, `enabled`, `created_at`.
- [ ] Preference saved under `notification_prefs/<uid>` with `push`, `updated_at`.
- [ ] `POST /api/chat/push-notify` returns `200` with `{ sent, failed, removedInvalidTokens }` for a real notification.
- [ ] Invalid or expired token is removed from `notification_tokens`.
- [ ] Generic payload only: title, short generic body, `ref_type`, `ref_id`, `url`, `tag`. No message text.

FCM status in this phase: **code complete, unit tested with stubs, NOT LIVE-TESTED.** No real device, browser permission or FCM credential test was run. Do not call FCM operational until these live checks pass.

### 11.5 Database backup procedure

Run before any rules deploy or migration, with the owner's Firebase login or service account:

```bash
firebase database:get / --project <firebase-project-id> > rtdb-full-backup.json
firebase database:get /conversations --project <firebase-project-id> > conversations-backup.json
firebase database:get /support_messages --project <firebase-project-id> > support-messages-backup.json
firebase database:get /support_internal_notes --project <firebase-project-id> > internal-notes-backup.json
```

Also export Storage file metadata for `conv/` and `support/` from the Firebase Console, and keep a copy of the previous rules files.

### 11.6 Safe migration and cleanup procedure

1. **Legacy internal notes:** `npm run migrate:internal-notes` dry run, review, then `-- --apply`. Backup is written to `backups/`.
2. **Seller email backfill:** `npm run migrate:seller-email` dry run, review unresolved/conflicts, then `-- --apply`.
3. **Orphan attachments:**
   ```bash
   npm run audit:attachments                              # dry run report only
   npm run audit:attachments -- --apply --confirm-delete  # only after owner approval
   ```
   The script keeps every file referenced by a non-deleted message. It skips files younger than the grace period (default 24 hours, change with `--grace-hours N`) and files with unexpected paths. `--apply` without `--confirm-delete` exits with an error. A manifest is written to `backups/` before any delete. No production files were deleted in this phase.

### 11.7 Deployment and rollback instructions

1. Back up RTDB data and rules (section 11.5).
2. Deploy code first (Vercel), then run live config checks (`/api/chat/health`, `/api/chat/config`).
3. Clear the old `/presence` node if present.
4. Deploy rules with owner approval: `firebase deploy --only database,storage --project <id>`.
5. Rollback rules: restore the backed-up rules JSON and deploy again. Rollback code: use Vercel instant rollback. Old presence paths are ignored by the new rules, and new paths are ignored by old rules, so no data conversion is needed for rollback.
6. FCM can be turned off without a deploy by removing `FIREBASE_VAPID_KEY` (button hides) and by leaving tokens in place or deleting `notification_tokens` from the console.
7. Orphan cleanup rollback: restore deleted files from Firebase Storage backups only if Storage versioning or an export exists. Treat deletion as permanent and require owner approval.

### 11.8 Live testing checklist (after credentials and deploy)

- [ ] Customer and seller sign-in, send messages both ways.
- [ ] Support ticket create, customer reply, admin reply; admin and customer each see their notification.
- [ ] Internal admin note: saved, visible to admin, hidden from customer; customer RTDB read of `support_internal_notes` denied.
- [ ] Typing indicator visible to the peer only; outsider denied.
- [ ] Presence: peer shows online in the open conversation; outsider cannot read `presence/<convId>`.
- [ ] Attachment upload, download, uploader delete, other-user delete denied (403).
- [ ] Notification token: customer writes only own token; another user cannot read it.
- [ ] Enable push in a real browser on a device; send a message from the other account; confirm one notification appears (no duplicate) and it opens the right page.
- [ ] Disable push; confirm no push arrives. Deny permission; confirm the site still works.
- [ ] Message text does not appear in the push payload or notification body.
- [ ] Gemini: allowed model works; 21st request in a minute returns 429 with `Retry-After`.
- [ ] Orphan audit dry run on the live bucket lists only unreferenced old files; no delete without owner approval.
- [ ] Vercel upload under 4 MB works and over 4 MB returns 413.

All items above are **BLOCKED** in this phase because live credentials and devices are unavailable.

## 12. Phase 8.2 — controlled production deployment and live integration verification

Nothing was deployed in this phase. No production rules, migrations, data, credentials or environment settings were changed. Every live check stays **BLOCKED** until the owner sets the missing credentials and approves each production step.

### 12.1 Source control review and clean commit plan

- The real Git repository is `morionmarket/.git` (branch `main`, remote `origin` → GitHub `MorionMarket`). The workspace wrapper folder is a separate outer folder and is not the deploy repo.
- Uncommitted work: 15 modified tracked files and 30+ untracked files (Phases 3–8.1.5). Last commit: `a3b540c feat(storefront): add Phase 2 Smart QR Code & NFC integration`.
- Secret scan of all tracked and untracked repo files found only the public Supabase anon key in `config.js` and `digital-backend.js` (by design). No service role key, service account JSON, private key, Gemini key or VAPID key is in any tracked or untracked repo file.
- Ignored local files: `.mm_data/` (local demo vault, do not commit), `node_modules/`, `package-lock.json`, `*.log`, `backups/`, `.env`, `.env.*` (except the new `.env.example` template), `.firebaserc`, and key/secret file patterns (`*.pem`, `*.key`, `*.p12`, `service-account*.json`, `*service-account*.json`, `*service_account*.json`, `*serviceAccount*.json`, `*ServiceAccount*.json`, `*firebase-adminsdk*.json`).
- Deleted lines in modified tracked files belong to replaced Phase 2 code only. No unrelated existing feature was removed.
- `.github/workflows/build-android-apk.yml` runs only on manual `workflow_dispatch` and never deploys rules or the site.

Commit plan with a rollback checkpoint (run by the owner, not run in this phase). The current HEAD is `a3b540c`. At review time 50 files would be added: 15 modified tracked files and 35 new files (checked with `git add -A -n`).

```bash
cd morionmarket
git status --short                            # confirm the file list
git branch backup/pre-phase-8.2 a3b540c       # local rollback checkpoint, points at old HEAD
git switch -c release/phase-8.2               # or stay on main if that is your habit
git add -A                                    # .env.example is included; .env, .mm_data, logs, backups are ignored
git diff --cached --stat                      # review before commit
git diff --cached --name-only | grep -E '(\.env$|\.env\.|\.mm_data|secret|backup)' || echo "no local secret files staged"
git commit -m "feat: Phase 8 messaging hardening for production deployment"
git tag phase-8.2-checkpoint                 # optional named checkpoint after review
```

Rollback: `git switch backup/pre-phase-8.2` to inspect the old tree, `git revert <commit>` to undo on the branch (keeps history), or `git reset --hard a3b540c` only if the commit was never pushed. Do not push to `origin` until the owner approves.

### 12.2 Production configuration status

- Template added: `.env.example` (placeholders only, no real values). Copy to `.env` for local server runs; set the same names in Vercel → Settings → Environment Variables (Production and Preview).
- `npm run audit:config`: **NOT READY**. Missing required names: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`. Only `SUPABASE_SERVICE_ROLE_KEY` is set in this environment. Optional `FIREBASE_VAPID_KEY` and `GEMINI_API_KEY` are not set.
- Supabase live check: `npm run check:schema` **PASSED** — 83 tables, 172 policies, all RLS enabled. Live Supabase has extra tables and policies from Phases 3–7 that are not in `supabase/schema.sql`. That is schema drift in the documentation file, not a blocker for messaging.
- `firebase-config.js` contains only empty placeholders. Public client values come from server env via `/api/chat/firebase-config`.
- Vercel environment is **NOT TESTED** (no Vercel access here).

### 12.3 Database backup status

**BLOCKED / NOT DONE.** No Firebase credentials or Firebase CLI login are available here, so no RTDB data or rules export was made. Run before any deploy or migration:

Never write backups into Git. `backups/` is ignored. Create it first:

```bash
cd morionmarket
mkdir -p backups
chmod 700 backups
firebase login                               # interactive owner login, never in CI
firebase database:get / --project <firebase-project-id> > backups/rtdb-full-backup.json
firebase database:get /conversations --project <firebase-project-id> > backups/conversations-backup.json
firebase database:get /support_messages --project <firebase-project-id> > backups/support-messages-backup.json
firebase database:get /support_internal_notes --project <firebase-project-id> > backups/internal-notes-backup.json
ls -la backups                               # confirm each file is non-empty
```

Rules backup (do this in the Firebase Console, then keep the files outside Git):

1. Realtime Database → Rules tab → copy the whole current JSON into `backups/rtdb-rules-before.json`.
2. Storage → Rules tab → copy the current rules into `backups/storage-rules-before.rules`.
3. Alternative for RTDB rules: REST GET `https://<database-host>/.settings/rules.json` with a valid owner OAuth token and save the JSON. Do not print tokens in the shell history or logs.
4. Export the Storage file list for `conv/` and `support/` from the Firebase Console (Storage → Files) and save it as a CSV/JSON note. Record the file count and total bytes.
5. Record the backup date, project ID and operator in a short `backups/README.txt` (no keys).

Do not run `firebase deploy --only storage --dry-run`; the Firebase CLI has no dry-run flag for rules deploy. Use the console copy instead. Check that every backup file is readable and non-empty before any write operation. `backups/` is gitignored; do not commit it.

### 12.4 Migration status

| Item | Review result | Status |
| --- | --- | --- |
| Legacy internal notes (`is_internal: true`) | Script: dry run by default, writes new note first, backup to `backups/` on apply, conflict/unresolved records kept. | **NOT RUN ON PRODUCTION** — needs live credentials and owner approval. |
| `seller_email` backfill | Script: dry run by default, adds only missing `seller_email`, reports conflicts/unresolved. | **NOT RUN ON PRODUCTION** — needs live credentials and owner approval. |
| Old global `/presence` cleanup | Old path is ignored by the new rules. No production presence data is touched. | **NOT RUN** — clear `/presence` in the Firebase Console just before rules deploy, then reload open tabs. |
| Orphan attachment audit | Dry run by default; `--apply` requires `--confirm-delete`; default 24 h grace; manifest written to `backups/`. | **NOT RUN ON PRODUCTION** — needs live credentials and owner approval. No file deleted. |

Required order after credentials are set and backups exist: dry runs first, review output, then owner-approved `--apply`; deploy rules after the two data migrations; run orphan audit dry run last.

### 12.5 Firebase rules deployment status

**NOT DEPLOYED.** Emulator tests pass (`npm run test:rules`, `demo-morionmarket` only). `storage.rules` denies all direct client read/write. `database.rules.json` contains the Phase 8.1.5 rules (presence privacy, notification tokens/prefs, support notes, reports, typing).

Exact commands for the owner (run only with explicit approval):

```bash
cd morionmarket
npm run lint
npm run test:attachment-auth
npm run test:rules
firebase deploy --only database,storage --project <firebase-project-id>
```

### 12.6 Live integration test status

| Check | Status |
| --- | --- |
| Customer, seller and admin authentication | **BLOCKED** — missing Firebase and Supabase server env; no deploy. |
| Unauthorized outsider denial (RTDB + attachment URL) | **BLOCKED** — missing credentials; emulator rules tests pass only. |
| Real-time messaging | **BLOCKED** — missing credentials. |
| Attachment upload, download, delete | **BLOCKED** — missing credentials; stubbed route tests pass only. |
| Signed URL expiration (15 min) | **BLOCKED** — missing credentials. |
| Typing and presence | **BLOCKED** — missing credentials; emulator rules tests pass only. |
| Internal admin notes | **BLOCKED** — missing credentials; emulator rules tests pass only. |
| Message reports | **BLOCKED** — missing credentials; emulator rules tests pass only. |
| FCM registration and push delivery | **BLOCKED** — no VAPID key, no real browser/device, no deployment. Code complete and stub-tested only. **NOT LIVE-TESTED.** |
| Gemini rate limiting | **BLOCKED** — no `GEMINI_API_KEY`; limiter unit-tested only. |
| Vercel upload under 4 MB | **BLOCKED** — no Vercel access or deployment. |

No live test was simulated or marked passed.

### 12.7 Cost monitoring notes

- Architecture stays low-cost: static frontend on Vercel, Firebase RTDB/Storage/FCM, Supabase Free plan, optional Gemini on demand. No paid service is added. No DigitalOcean VPS is needed; only consider it if the Vercel 4.5 MB body cap or a future self-hosted WebSocket gateway becomes a real requirement.
- Firebase Spark (free) limits to watch: RTDB simultaneous connections (100), download 1 GB/day, Storage 5 GB stored / 1 GB download per day. Chat attachments count toward Storage and download. Orphan cleanup reduces waste; keep files at 4 MB or lower.
- FCM itself has no charge. Firestore is not used.
- Supabase Free: project pauses after about 1 week of inactivity; messaging stops while paused. Upgrading to Pro is optional (about US$25/month) when no-pause or backups are needed.
- Vercel: static files plus a few serverless functions. Watch function invocations and bandwidth if traffic grows; Hobby or Pro plan depends on owner needs.
- Gemini: paid per token on the owner's API key. Keep `GEMINI_API_KEY` unset until AI support is needed; the server per-user limit is 20/min and per-instance limit 120/min, which caps accidental spikes but is not shared across Vercel instances.
- Firebase Admin SDK does not send pushes by itself; pushes happen only when the client calls `/api/chat/push-notify` after a new notification. Monitor RTDB writes from notifications and push state.

### 12.8 Rollback instructions

1. **Rules:** restore the previous rules JSON from the console backup, then `firebase deploy --only database,storage --project <firebase-project-id>`. Old clients and old rules ignore the new presence and notification paths.
2. **App code:** Vercel instant rollback to the previous deployment, or `git revert <commit>` and redeploy. No database table changes are needed.
3. **Internal notes migration:** restore legacy rows from `backups/internal-notes-<timestamp>.json` or the RTDB backup, then delete the migrated notes from `support_internal_notes`. Do this together with a rules rollback if the old UI must show them.
4. **Seller email backfill:** restore `conversations` from `backups/conversations-backup.json` or remove only the IDs listed in the dry-run output. Added `seller_email` values are safe for older code.
5. **Presence:** clearing `/presence` has no rollback need; markers are short-lived and clients rewrite them on connect.
6. **FCM:** remove `FIREBASE_VAPID_KEY` to hide the push toggle; remove tokens with `firebase database:remove /notification_tokens --project <id>` only with owner approval.
7. **Orphan attachments:** deletion is permanent. Do not run `--apply --confirm-delete` unless a Storage backup or export exists and the owner accepts the loss.
8. **Credentials:** if a key is suspected leaked, rotate it in Firebase/Supabase/Google Cloud and update Vercel env; do not commit new keys.

### 12.9 Phase 8.2 decision

**NOT READY FOR PRODUCTION YET.** Local checks pass. Production configuration is incomplete, no backup exists yet, no migration or rules deploy was run, and no live test (including FCM and Vercel) was performed. Next step is owner-provided credentials in Vercel and local env, then owner approval for backups, migrations, rules deploy and live tests.

## 13. Phase 8.2.1 — production configuration, backup and migration readiness

This phase only reviewed and documented. Nothing was deployed, migrated, deleted or reconfigured on production. No production credential was changed.

### 13.1 Validation result

| Command | Result | Notes |
| --- | --- | --- |
| `npm run lint` | PASSED | All JS files pass `node --check`. |
| `npm run test:attachment-auth` | PASSED — 70 tests | Stubbed unit tests only; no live network calls. |
| `npm run test:rules` | PASSED — 55 tests | Firebase Emulator, project `demo-morionmarket` only. |
| `npm run test:chat` | PASSED | Runs both suites above. |
| `npm run audit:config` | Expected NOT READY (exit 1) | Missing credentials in this environment; prints names only. |
| `npm run check:schema` | PASSED | Live Supabase read-only check: 83 tables, 172 policies, baseline RLS on. |

Checks that cannot run here: live sign-in, RTDB and Storage rules on the real project, live attachment upload/URL/delete, signed URL expiration, typing/presence with two accounts, FCM device push, Gemini calls, and Vercel upload tests. They stay BLOCKED until credentials, deployment and real browsers are available.

### 13.2 Configuration reference

Public values (safe in the browser; also accepted from server env through `/api/chat/firebase-config`):

| Name | Source | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Supabase → Project Settings → API | Also defaults to `config.js` value. |
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API (anon public) | Never use `service_role` here. |
| `FIREBASE_API_KEY` | Firebase → Project settings → Your apps → Web app | Public web SDK key, not a secret. |
| `FIREBASE_AUTH_DOMAIN` | Same web app config | |
| `FIREBASE_DATABASE_URL` | Realtime Database URL | Must match `FIREBASE_PROJECT_ID`. |
| `FIREBASE_PROJECT_ID` | Firebase project ID | Must match the service account `project_id`. |
| `FIREBASE_STORAGE_BUCKET` | Storage bucket name | Must belong to the same project. |
| `FIREBASE_MESSAGING_SENDER_ID` | Web app config | FCM sender. |
| `FIREBASE_APP_ID` | Web app config | Web app ID. |
| `FIREBASE_VAPID_KEY` | Cloud Messaging → Web configuration → Web Push certificates | Optional. When unset, the push toggle is hidden and `/api/chat/push-notify` cannot send web push. |

Server-only values (never put in `firebase-config.js`, frontend files or Git):

| Name | Purpose | Notes |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Admin SDK: custom tokens, attachments, push send, migrations, schema-independent scripts | One-line JSON. Required for messaging in production. |
| `SUPABASE_SERVICE_ROLE_KEY` | `check:schema`, `migrate:seller-email`, legacy app persistence | Also lets the digital module derive session/download secrets when those are not set. Required only for scripts and existing app persistence; never in the browser. |
| `GEMINI_API_KEY` | `/api/chat/gemini` | Optional. When unset the route returns 503 and AI support stays off. |

Other existing app variables (outside the chat config audit, documented for Vercel completeness and listed as commented placeholders in `.env.example`): `SESSION_SECRET`, `DOWNLOAD_SECRET` (optional; derived from `SUPABASE_SERVICE_ROLE_KEY` when unset), `ADMIN_PASSCODE` (optional server-only passcode for the digital admin UI), `MM_DATA_DIR` (local file store only, not for Vercel). `PORT` applies to local `node server.js` only. Do not copy `.env` or `.env.*` to Git; `.env.example` has placeholders only. `.gitignore` also blocks key files and service account JSON files, and a staged-file check in section 12.1 catches local secret files before commit.

Setup steps:

1. Firebase Console: create the web app, enable Realtime Database, Storage and Cloud Messaging, and generate a Web Push certificate (VAPID) pair.
2. Copy the public web config into Vercel env (Production and Preview) or `firebase-config.js`.
3. Paste the service account JSON into `FIREBASE_SERVICE_ACCOUNT_JSON` in Vercel only.
4. Confirm the project, database URL, bucket and service account belong to one project. `npm run audit:config` checks this.
5. Deploy `firebase-messaging-sw.js` at the site root and deploy `database.rules.json` / `storage.rules` only after owner approval.
6. Supabase: keep `config.js` with the public URL and anon key; set `SUPABASE_SERVICE_ROLE_KEY` in Vercel for server scripts only.
7. Schema drift: see `docs/SUPABASE_SCHEMA_DIFF.md`. Live has 30 tables and 78 policies from Phases 3–7 and QR/Suki that are not in `supabase/schema.sql`. No schema change is needed for messaging; do not re-run `schema.sql` or the superseded Phase 8 SQL migration.

### 13.3 `npm run audit:config` behavior

- Exits 0 only when every required variable is present and valid.
- Exits 1 when a required variable is missing or invalid, and lists names only.
- Rejects a `service_role` JWT placed in `SUPABASE_ANON_KEY`.
- Rejects project mismatches between `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_URL`, `FIREBASE_STORAGE_BUCKET` and the service account `project_id`.
- Rejects invalid JSON, missing fields or a non-PEM private key in `FIREBASE_SERVICE_ACCOUNT_JSON`.
- Never prints values. Unit tests in `tests/production-config.test.js` confirm this.

Current local output: **NOT READY**. Missing: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`. Only `SUPABASE_SERVICE_ROLE_KEY` is set. Optional `FIREBASE_VAPID_KEY` and `GEMINI_API_KEY` are unset. Vercel env cannot be checked from here.

### 13.4 Backup readiness

**NOT DONE — BLOCKED.** No Firebase login or service account is available here. Before any write operation, the owner runs the backup procedure in section 12.3: `mkdir -p backups`, export full RTDB and key subtrees with `firebase database:get`, copy current RTDB and Storage rules from the Firebase Console, and export the Storage file list. Check each backup file is non-empty. `backups/` is ignored by Git.

### 13.5 Migration dry-run readiness

All three scripts were run without credentials in this phase. Each exits 1 with a clear `Missing server env: ...` list and writes nothing:

```bash
npm run migrate:seller-email          # dry run by default; --apply to write
npm run migrate:internal-notes        # dry run by default; --apply to write
npm run audit:attachments             # dry run by default; --apply --confirm-delete to delete
```

Safety facts verified in the scripts:
- Dry run is the default for all three.
- `seller_email`: fills only missing values, keeps conflicts unchanged, never merges or deletes conversations, stops on project mismatch.
- Internal notes: moves only `is_internal === true`, writes the new note before removing the old row, keeps conflicts and unresolved rows, writes a mode-600 backup to `backups/` before apply.
- Orphan attachments: never flags files referenced by non-deleted messages, keeps recent or unknown-time files, rejects `--apply` without `--confirm-delete`, writes a manifest to `backups/` before delete.
- No migration was run on production. Dry runs on production are also pending because credentials are missing.

### 13.6 Old global presence cleanup instructions

The new client writes only `presence/<convId>/<firebaseUid>`. Old data may still sit at the old global `/presence/<email>` path. Do not clear it before taking the RTDB backup.

Exact steps (owner, after backup and before rules deploy):

1. Inspect the old node (read-only): `firebase database:get /presence --project <firebase-project-id>` and confirm it has only `<email>` keys with short-lived fields.
2. With owner approval, clear it: `firebase database:remove /presence --project <firebase-project-id>`.
3. Deploy the rules with owner approval: `firebase deploy --only database,storage --project <firebase-project-id>`.
4. Ask open tabs to reload. New tabs write `presence/<convId>/<uid>`.
5. Verify with a member account that the peer online dot works, and with an outsider that reading `presence/<convId>` is denied.

The new rules deny reads of the old global path to non-admins; the old path is ignored, so cleanup is tidy-up, not a security dependency. Cleanup is **NOT DONE** in this phase.

### 13.7 Owner approval checklist (every production operation)

Nothing below was executed. Each line needs an explicit owner OK before the operator runs it.

| # | Operation | Exact command or action | Reversible? | Evidence to keep | Owner OK |
| --- | --- | --- | --- | --- | --- |
| 1 | Set Vercel env vars | Vercel → Settings → Environment Variables (Production and Preview), then `npm run audit:config` locally | Yes (edit env) | Audit output showing READY | [ ] |
| 2 | Commit code | Section 12.1 commands (`git branch backup/pre-phase-8.2`, `git add -A`, `git commit`, optional tag) | Yes (local Git) | Commit hash and tag | [ ] |
| 3 | Push to GitHub | `git push origin <branch>` | Hard to undo if public | Push confirmation | [ ] |
| 4 | Deploy app to Vercel | Vercel deploy from approved commit | Yes (instant rollback) | Deployment URL and commit | [ ] |
| 5 | Take RTDB and rules backups | Section 12.3 commands and console copies | Read-only | Non-empty backup files and counts | [ ] |
| 6 | Run internal-note dry run | `npm run migrate:internal-notes` | Read-only | Dry-run output | [ ] |
| 7 | Apply internal-note migration | `npm run migrate:internal-notes -- --apply` | Yes (backup file) | `backups/internal-notes-*.json` | [ ] |
| 8 | Run seller_email dry run | `npm run migrate:seller-email` | Read-only | Dry-run output and conflict list | [ ] |
| 9 | Apply seller_email backfill | `npm run migrate:seller-email -- --apply` | Yes (conversations backup) | Apply output and backup file | [ ] |
| 10 | Clear old `/presence` | Section 13.6 step 2, after backup | Low impact (short-lived markers) | Before/after listing | [ ] |
| 11 | Deploy Firebase rules | `firebase deploy --only database,storage --project <id>` | Yes (restore rules backup and redeploy) | Deploy log and rules backup | [ ] |
| 12 | Run orphan attachment dry run | `npm run audit:attachments` | Read-only | Orphan report | [ ] |
| 13 | Delete orphan attachments | `npm run audit:attachments -- --apply --confirm-delete` only with a Storage backup | **No — permanent** | `backups/orphan-attachments-*.json` | [ ] |
| 14 | Live browser checks | Section 10.4 / 11.8 with customer, seller, admin and outsider accounts | Read-only checks | Pass/fail table with date and browser | [ ] |
| 15 | FCM device test | Enable push in a real browser, send a message, confirm one generic notification, then disable push | Read-only plus own token entry | Result with browser and device | [ ] |
| 16 | Vercel upload tests | Upload under 4 MB and over 4 MB, check signed URL, outsider 403 and expiry | Test data only | Result with date | [ ] |
| 17 | Gemini live test | Enable key only if wanted, then test allowed model and 21st request 429 with `Retry-After` | Yes (unset key) | Result with date | [ ] |

### 13.8 Phase 8.2.1 decision

**NOT READY FOR PRODUCTION YET.** Local code, rules tests and the Supabase live schema check pass. Every production write step (env setup, backups, migrations, rules deploy, FCM/Vercel live tests) is still blocked by missing credentials, missing owner approval and no live environment here. No production change was made.
