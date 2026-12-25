# PHASE 10 — SECURITY AUDIT

Date: 2026-12-24
Test project: frogjclbysokffmlulur. Production: ofetqprrcpomjnrhdfga (untouched).

## 1. Authentication and authorization

- Admin source: public.admin_users (single source). is_admin() is security definer, reads admin_users, no email literal. PASS (tests).
- Admin UI gated by isAdmin() checking signed-in email. DB enforces via is_admin(). PASS.
- RLS on all tables. PASS (test project; production not checked this phase).

## 2. Phase 8/9 security

- Messaging: conversation membership, sender spoofing neutralized by trigger, mark read/deliver RPCs. PASS (live 86/86).
- Support tickets: internal notes hidden from customer; closed ticket blocks reply. PASS (live).
- Attachments: path validation, magic-byte sniffing, signed URLs, owner/admin delete. PASS (live).
- Security events: risk score capped for non-admin, account restriction self-clear denied. PASS (live).
- Seller trust, risk events, security reports, security settings, audit log: admin-only writes; hidden from users. PASS (live).

## 3. Six permissive Phase 1-2 insert policies (investigation)

| Table / policy | Risk | Legitimate workflow | Recommendation | Status |
| --- | --- | --- | --- | --- |
| deliveries / deliveries insert | High | Buyer creates a delivery request | Require authenticated buyer; bind buyer_email to JWT; force status=requested, rider_email empty; compute fees server-side | NOT VERIFIED (policy change not applied) |
| reviews / reviews insert | Medium | Buyer posts a store review | Require signed-in user; bind author to JWT; add rate limit | NOT VERIFIED |
| rides / rides insert | High | Buyer books a ride | Same as deliveries | NOT VERIFIED |
| store_questions / questions insert | Medium-High | Buyer asks a question | Require auth; bind asker_email to JWT; force reply fields empty on insert | NOT VERIFIED |
| store_requests / requests insert | Medium | Guest sends store request | Force status=pending; length checks; rate limit | NOT VERIFIED |
| storefront_qr_scans / qr scans insert | Low-Medium | Anonymous scan recording | Keep anonymous if needed; validate lengths; force scanned_at; rate limit or aggregate via RPC | NOT VERIFIED |

Special attention (deliveries, rides): read policy exposes all requested rows (buyer name, phone, address, towns) to every caller; update policy lets any caller update requested rows. These are documented as separate, higher-risk items.

## 4. Corrected Phase 9z review guard

- Source fixed: non-admin insert with invalid/null status now forced to 'published' (matches CHECK published|hidden|removed).
- Not yet re-applied to test project (owner approval required). Live verification of the corrected guard: BLOCKED.

## 5. Environment and config

- audit:config: READY (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY present; GEMINI_API_KEY optional missing).
- config.js unchanged (git diff empty). No secrets in tracked files (only .env.example tracked).
- .env.test gitignored.

## 6. Classifications

- Phase 8/9 security: PASS on isolated test project (86/86).
- Six base policies: OPEN findings, documented, not changed.
- Review guard corrected source: FIXED in migration file; live re-verify BLOCKED pending approval.
- Production policies: NOT CHANGED (by instruction).
