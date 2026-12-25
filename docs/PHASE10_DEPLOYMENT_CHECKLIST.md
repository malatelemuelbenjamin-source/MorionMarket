# PHASE 10 — DEPLOYMENT CHECKLIST

Date: 2026-12-24
Status: PREPARED, NOT EXECUTED.

## A. Vercel environment variables

Required:
- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY

Optional:
- GEMINI_API_KEY
- SESSION_SECRET
- DOWNLOAD_SECRET
- ADMIN_PASSCODE

## B. Vercel routing verification

- /api/digital/* -> api/index.js prefix=digital
- /api/services/* -> prefix=services
- /api/jobs/* -> prefix=jobs
- /api/app/* -> prefix=app
- /api/chat/* -> prefix=chat
- /downloads/morionmarket.apk -> api/index.js route=apk
- /.well-known/assetlinks.json -> route=assetlinks
- Protected: /server.js, /digital-backend.js, /services-backend.js, /jobs-backend.js, /app-backend.js, /chat-backend.js, /supabase/*, /scripts/*, /tests/*, /docs/*, /package.json, /package-lock.json

## C. Supabase configuration

- Site URL and redirect URLs set.
- Email provider configured (confirmation on/off decision).
- Storage bucket chat-attachments created (private, 4 MB).
- Realtime publication includes Phase 8 tables.
- admin_users seeded with two admin emails.

## D. Database migration order (11 files)

1. 20261220_smart_storefront.sql
2. 20261220_storefront_docs_rls.sql
3. 20261221_smart_qr_nfc.sql
4. 20261222_suki_rewards.sql
5. 20261223_phase4_reviews.sql
6. 20261224_phase5_promotions.sql
7. 20261225_phase6_analytics.sql
8. 20261226_phase7_orders.sql
9. 20261227_phase8_messaging.sql
10. 20261228_phase9_security.sql
11. 20261228_phase9z_rls_hardening.sql (corrected guard)

## E. Production backup procedure (before migration)

- Snapshot DB (pg_dump / Supabase backup).
- Export auth users.
- Backup storage bucket chat-attachments.
- Record migration checksums.
- Restore test on isolated project.
- Rollback plan: re-run prior migration state / restore backup.

## F. Post-deployment monitoring

- Check /api/chat/health.
- Verify admin sign-in and is_admin().
- Run smoke checks on home, stores, messaging.
- Monitor Vercel function logs and Supabase logs.

## G. Approval gates

- Owner approval required before: applying migrations, re-applying review guard, deploying, committing, pushing.
- No automatic next phase.

## Classification

- Deployment readiness: DOCUMENTED, NOT EXECUTED.
- Production migration: BLOCKED.
