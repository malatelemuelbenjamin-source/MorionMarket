# PHASE 11 — VERCEL DEPLOYMENT REPORT

Date: 2026-12-24
Project: MoryonMarket
Production project ref: `ofetqprrcpomjnrhdfga`
Hosting: Vercel

## 1. Overall status

**PREPARED, NOT DEPLOYED.**

No Vercel deployment has been attempted or performed. Static readiness checks pass, required environment variable names are documented, and `vercel.json` is ready for import. Production deployment still needs explicit owner approval and Vercel access.

## 2. Verified static readiness

| Check | Classification | Evidence |
|---|---|---|
| `npm run build` | PASS | Static site; no build step required. |
| `npm run lint` | PASS | All JavaScript files pass syntax checks. |
| `vercel.json` structure | PASS | Static framework, build command, output directory, redirects, rewrites, headers and function config present. |
| API routing | PASS (static) | Rewrites map `/api/digital`, `/api/services`, `/api/jobs`, `/api/app` and `/api/chat` to `api/index.js`. |
| Protected paths | PASS (static) | Redirects and rewrites block tests, docs, supabase and scripts. |
| Function config | PASS (static) | `api/**/*.js`, max duration 30 seconds, includes backend and config files. |
| Health endpoint | PASS (local) | `/api/chat/health` returned `ok: true` against the test project. |
| Production deploy | NOT VERIFIED | No deploy attempted. |

## 2a. Prepared project settings

| Setting | Value |
|---|---|
| Framework | null (static site) |
| Build command | `echo static-site-no-build` |
| Output directory | `.` |
| Install command | `echo skip-install` |
| Function pattern | `api/**/*.js` |
| Function max duration | 30 seconds |
| Function included files | digital-backend.js, services-backend.js, jobs-backend.js, app-backend.js, chat-backend.js, config.js |
| Health endpoint | `/api/chat/health` |
| Production Supabase ref | `ofetqprrcpomjnrhdfga` |

## 3. Required Vercel environment variables

Set these in Vercel without exposing values:

Required:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Optional:
- `GEMINI_API_KEY`
- `SESSION_SECRET`
- `DOWNLOAD_SECRET`
- `ADMIN_PASSCODE`

Public browser values also come from `config.js`. Do not put the service role key in `config.js`.

## 4. Production verification checklist

- Production build succeeds.
- Environment variables are present with correct names and shapes.
- API routes reach `api/index.js`.
- Function duration and included files are correct.
- Supabase connection uses the production project.
- Authentication callbacks work.
- Storage access works for `chat-attachments`.
- Messaging endpoints work.
- Protected internal routes return 403 or redirect.
- Domain and HTTPS are configured.
- Error handling does not expose keys.
- Production logs are clean.

## 5. Security checks

- `audit:config`: READY.
- `config.js`: unchanged and contains only URL and anon key.
- Service role key is server-only.
- Health endpoint does not return key values.
- Gemini is optional and returns 503 when unset.

## 6. Classification

| Item | Classification |
|---|---|
| Static Vercel configuration | PASS |
| Local protected-path checks | PASS |
| Production environment variables set | NOT VERIFIED |
| Production Supabase connection | NOT VERIFIED |
| Production API smoke test | NOT VERIFIED |
| Production domain and HTTPS | NOT VERIFIED |
| Production deployment | PREPARED (approval required) |
