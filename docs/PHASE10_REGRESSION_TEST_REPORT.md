# PHASE 10 — REGRESSION TEST REPORT

Date: 2026-12-24

## 1. Automated suites

| Command | Result |
| --- | --- |
| npm run lint | PASS (exit 0) |
| npm run test:rules | 124/124 pass |
| npm run test:remediation | 52/52 pass |
| npm run test:attachment-auth | 69/69 pass |
| npm run test:all | 245/245 pass (sum) |
| npm run check:schema (production) | FAIL (expected drift: production not migrated; missing admin_users etc.) |
| npm run audit:config | READY |
| npm run audit:attachments (production) | FAIL (messages table not found on production — expected, not migrated) |

## 2. Isolated live suite

- Script: scripts/verify-phase8-9-live.js (refuses non-test project).
- Result: 86/86 PASS, exit 0.
- Covers: auth, base RLS, messaging, support tickets, Phase 9 security, attachments.

## 3. Browser smoke

- Home page renders (snapshot taken).
- Console: only a 403 on manifest.webmanifest (preview-host protection, not a code defect).
- Full portal walkthrough: NOT VERIFIED this phase.

## 4. Tests added in prior phases (still passing)

- tests/admin-authorization.test.js
- tests/security-events.test.js
- tests/chat-routing.test.js
- tests/gemini.test.js
- tests/protected-paths.test.js
- tests/data-migration.test.js
- tests/frontend-contracts.test.js
- tests/rules/supabase-rls-hardening.test.js (incl. review guard CHECK consistency)
- tests/rules/supabase-messaging-rls.test.js
- tests/rules/supabase-phase8-2-6-hardening.test.js
- tests/rules/supabase-phase9-security.test.js
- tests/rules/supabase-realtime.test.js
- tests/rules/supabase-migration-safety.test.js
- tests/rules/sw-assets.test.js

## 5. Not run

- Frontend integration tests: none exist beyond node --test suites.
- API tests: covered by live suite attachment checks and chat-routing tests.
- Database security tests: covered by rules + live suite.
- Browser regression tests: smoke only; full portal walkthrough NOT VERIFIED.

## 6. Classification

- Automated: PASS (245/245).
- Isolated live: PASS (86/86).
- Browser smoke: PASS (home renders).
- Full portal regression: NOT VERIFIED.
