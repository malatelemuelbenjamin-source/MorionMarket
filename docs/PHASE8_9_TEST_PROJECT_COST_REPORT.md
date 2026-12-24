# Phase 8 + 9 — Test Project Provisioning Cost & Requirements Report

## Outcome (2026-12-24)
The owner authorized the existing project `frogjclbysokffmlulur` (org `ocgrdvdrwhcomtirwdqc`, account `supabase_metope-immask`) as the dedicated isolated test project. It was used for all Phase 8 + 9 tests. No new project was created, no project was paused, no organization was upgraded, and no billing change was made. Cost: $0. The options below are kept as a record of the original analysis only.

## 1. Verified organizations and accounts

| Account (integration) | Organization ID | Organization name | Plan | Active projects | Paused/inactive projects |
|---|---|---|---|---|---|
| supabase_nae-lipan | vercel_icfg_6aC57A3ZHJAvgeXHbVnXMtAP | malatelemuelbenjamin-1711's projects | Free | 2 (morionmarket, recovph) | 3 (bolt-native-database-72426487, supabase-aquamarine-drawer, supabase-erin-window) |
| supabase_metope-immask | ocgrdvdrwhcomtirwdqc | lemuelbenjaminmalate3@gmail.com's Org | Free | 2 (BalikSuki, lemuelbenjaminmalate3@gmail.com's Project) | 0 |

- Production project `ofetqprrcpomjnrhdfga` (morionmarket) lives under org 1. It must not be touched.
- All four projects above are on Free plan. Neither organization has a paid subscription.

## 2. Free plan project quota

- Free plan allows 2 active projects per organization. Paused projects do not count.
- Both organizations are already at the 2-active limit.
- Therefore a new active project cannot be created on the Free plan in either organization without first freeing an active slot (pause an existing project) or upgrading the organization to Pro.

## 3. Proposed project configuration

- Name: MoryonMarket-Phase8-9-Test
- Purpose: Isolated testing of MoryonMarket Phase 8 Messaging and Phase 9 Security migrations.
- Preferred region: ap-southeast-1 (Singapore) — available in both organizations.
- Preferred compute: Free Nano — available only on the Free plan.
- Organization: org 2 (`ocgrdvdrwhcomtirwdqc`, "lemuelbenjaminmalate3@gmail.com's Org") is recommended because it is a different organization from production (org 1). This gives stronger isolation.

## 4. Cost options

### Option A — Free plan with a paused slot (recommended, $0/month)
- Pause the empty project "lemuelbenjaminmalate3@gmail.com's Project" (0 tables, 0 users, 0 storage objects) in org 2 to free one active slot.
- Create MoryonMarket-Phase8-9-Test on the Free plan in org 2, region ap-southeast-1, Nano compute.
- Cost: $0/month.
- Billing risks: none. Pausing is reversible (the project can be unpaused later). Free projects pause automatically after 7 days of inactivity anyway.
- Required user action: authorize pausing the empty project "lemuelbenjaminmalate3@gmail.com's Project".

### Option B — Upgrade org 2 to Pro (paid)
- Upgrade org 2 to Pro so a third active project can exist.
- Cost: Pro base $25/month + compute. Existing projects (BalikSuki, lemuel project) would move from Nano (free) to Micro ($10/month each) because Nano is only available on the Free plan. With 3 projects on Micro: $25 + (3 x $10) - $10 compute credit = ~$45/month.
- Billing risks: higher cost; existing projects become paid; usage overages (egress, storage, MAU) possible but unlikely for test usage. Pro plan projects are not auto-paused.
- Required user action: explicit authorization to upgrade org 2 to Pro and accept ~$45/month.

### Option C — New Free organization
- Not possible through the connected integration (no create-organization tool). Would require manual creation in the Supabase dashboard by the user, then connection of that account.
- Cost: $0/month if successful.
- Required user action: create the organization manually, then reconnect.

## 5. Free plan allowances (Option A) — relevant to testing
- 2 active projects (one will be the new test project).
- 500 MB database size per project.
- Nano compute: shared CPU, up to 0.5 GB RAM.
- 1 GB file storage; 50 MB max upload.
- 5 GB egress.
- 50,000 monthly active users.
- 2 million realtime messages; 200 peak connections.
- No backups.
- Free projects pause after 7 days of inactivity (reversible).

## 6. Security requirements (all options)
- Dedicated isolated database: yes (new project, separate Postgres instance).
- Separate test credentials: yes (new db password, new anon/service-role keys).
- No connection to production: yes (different project ref and organization).
- No production data copied: yes (empty project, migrations applied fresh).
- No production service-role credentials reused: yes (new keys generated for the test project).

## 7. Required user actions before creation
1. Choose Option A, B, or C.
2. If Option A: authorize pausing "lemuelbenjaminmalate3@gmail.com's Project".
3. If Option B: authorize upgrading org 2 to Pro and accept ~$45/month.
4. If Option C: create the organization manually and reconnect.
5. Provide explicit final approval to create the project.

## 8. Billing risks summary
- Option A: none ($0). Only risk is pausing a project (reversible, empty project).
- Option B: ~$45/month; existing Free projects become paid; spend cap applies to usage items but compute can still raise the bill.
- Option C: $0 if successful; requires manual steps outside the integration.

## 9. Recommendation
Option A. It keeps cost at $0, preserves isolation (org 2 is separate from production org 1), and the project to be paused is empty (0 tables, 0 users, 0 storage). Pausing is reversible.

STOP: No project has been created. No organization has been upgraded. No project has been paused. Awaiting explicit final approval and option choice.
