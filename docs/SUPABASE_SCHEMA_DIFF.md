# Supabase schema drift report (Phase 8.2.1)

> Phase 8.2.3 note: `supabase/migrations/20261227_phase8_messaging.sql` is now the
> active, unapplied Phase 8 Supabase-only migration (7 new tables + policies).
> Once applied, the live database will have 91 tables. It was NOT applied in this
> phase. See `docs/PHASE8_SUPABASE_MIGRATION.md`.

This report compares the live Supabase project with the baseline file `supabase/schema.sql`.
It was produced by a read-only inventory call (`schema_inventory` RPC) and the existing comparator in `scripts/check-supabase-schema.js`. No schema, policy or data was changed.

## 1. Summary

| Item | `supabase/schema.sql` (baseline) | Live Supabase | Difference |
| --- | --- | --- | --- |
| Tables | 53 | 83 | +30 live tables (all documented in migrations, none in `schema.sql`) |
| Policies (expected keys) | 94 | 172 | +78 live policies (all documented in migrations, none in `schema.sql`) |
| Missing baseline tables | — | 0 missing | None |
| Missing baseline policies | — | 0 missing | None |
| RLS disabled on baseline tables | — | 0 | None |
| RLS disabled on extra tables | — | not reported | The comparator only checks baseline tables; check extra tables in Supabase before relying on them |

`npm run check:schema` passes because every object expected by `schema.sql` exists live with RLS enabled. It prints the extra objects as information and does not treat them as failure. Rule: the live database has MORE than the baseline file, not less.

## 2. Extra tables (30) and where they come from

| Migration file | Extra tables | Extra policies | Live has all? |
| --- | --- | --- | --- |
| `20261220_smart_storefront.sql` | `storefront_reports` | 4 | Yes |
| `20261220_storefront_docs_rls.sql` | — (RLS only) | 0 | n/a |
| `20261221_smart_qr_nfc.sql` | `storefront_qr_scans` | 3 | Yes |
| `20261222_suki_rewards.sql` | `suki_accounts`, `suki_audit`, `suki_campaigns`, `suki_points_tx`, `suki_redemptions`, `suki_stamp_cards`, `suki_stamp_tx`, `suki_voucher_claims`, `suki_vouchers` | 18 | Yes |
| `20261223_phase4_reviews.sql` | `customer_feedback`, `product_reviews`, `review_moderation_log`, `review_replies`, `review_reports`, `seller_reviews` | 18 | Yes |
| `20261224_phase5_promotions.sql` | `campaign_events`, `coupon_redemptions`, `promo_codes`, `promotions` | 12 | Yes |
| `20261225_phase6_analytics.sql` | `analytics_events`, `business_alerts`, `report_records` | 7 | Yes |
| `20261226_phase7_orders.sql` | `order_issues`, `order_messages`, `order_notes`, `order_notifications`, `order_status_history`, `order_verifications` | 16 (includes 2 new policies on existing `deliveries` table) | Yes |

Total extra tables: 1 + 1 + 9 + 6 + 4 + 3 + 6 = 30.
Total extra policies: 4 + 3 + 18 + 18 + 12 + 7 + 16 = 78.

## 3. Extra policies on existing tables

Only `deliveries` is an existing baseline table with extra live policies:
- `deliveries::deliveries seller read`
- `deliveries::deliveries party update`

All other extra policies belong to the extra tables listed above. Baseline tables remain protected because the baseline policies and RLS are present.

## 4. Phase 8 messaging migration (active, not applied)

`supabase/migrations/20261227_phase8_messaging.sql` defines 7 tables (`conversations`, `messages`, `support_tickets`, `support_messages`, `message_reports`, `communication_notifications`, `comm_audit_logs`) plus `admin_users`, and 17 policies on the public tables.

> Phase 8.2.7 update: this migration is the **active** Phase 8 Supabase-only migration. It is NOT applied. Applying it adds 8 new tables in total (7 app tables plus `admin_users`) and 17 public policies. Expected post-apply counts: 91 tables and 189 public policies, not 90 and 189. The extra count comes from `admin_users`.

- These 7 tables and `admin_users` are NOT live in Supabase. Confirmed read-only on 2026-12-23: `messages`, `conversations`, `support_tickets`, `support_messages`, `message_reports`, `communication_notifications`, `comm_audit_logs` and `admin_users` all return `PGRST205` (table not found). The only Storage bucket that exists is `store-photos`; `chat-attachments` does not exist.
- They are NOT in `supabase/schema.sql`.
- The migration is Supabase-only. It replaces the old Firebase design described in the historical sections of `docs/PHASE8_CLOUD_DEPLOYMENT.md`. It has not been applied to production. Do not run it without a verified backup and the read-only checks in `docs/PHASE8_2_7_FINAL_PRE_APPLY_AUDIT.md` section 9.1.
- No old Firebase project is assumed to hold chat data. If one exists, export it before retiring it.

## 5. What this means for production readiness

- Messaging does not depend on the extra Supabase tables. Accounts, stores, products and orders use the baseline tables, and those match `schema.sql`.
- The drift is a documentation gap: `supabase/schema.sql` is the base file only and does not fold in the Phase 3–7 migrations (storefront, Suki, reviews, promotions, analytics, orders).
- Do not edit or re-run `schema.sql` during this deployment to "fix" the drift. Re-running it can drop and recreate baseline policies. Folding the migrations into `schema.sql` is a separate documentation task for later, with a backup and review.
- Before any future schema change, list all 83 tables and check RLS on the extra tables directly in Supabase. The current comparator does not assert RLS on tables that are not in `schema.sql`.
- After applying Phase 8, the expected live counts are 91 tables and 189 public policies (83 + 8 tables, 172 + 17 policies). Recheck `npm run check:schema` after the apply; its extra-object list is informational and should not be treated as a failure.

## 6. Reproduce this report (read-only)

```bash
cd morionmarket
npm run check:schema
```

`npm run check:schema` needs `SUPABASE_SERVICE_ROLE_KEY` in the environment. It reads the schema inventory and prints extra tables and policies. It never changes data.