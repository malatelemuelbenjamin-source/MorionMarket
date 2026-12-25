# PHASE 11 — PRODUCTION BROWSER SMOKE TEST CHECKLIST

Date: 2026-12-25
Project: MorionMarket
Production URL: https://morionmarketph.vercel.app/
Production project ref: ofetqprrcpomjnrhdfga

## Non-destructive automated smoke test

Run:

```bash
node scripts/smoke-production.js
```

This script checks health, public catalogs, auth gates, and protected paths.
It does not change data. Expected result: RESULT: PASS (0 failures).

## Manual browser smoke test (run in a real browser)

### Buyer flow
1. Open the home page. Expected: page loads, no console errors.
2. Browse products and stores. Expected: lists load.
3. Sign up a new buyer with a unique email and password. Expected: account created.
4. Sign in as that buyer. Expected: buyer dashboard opens.
5. Add a favorite and view orders/reviews/rewards if present. Expected: no errors.
6. Sign out. Expected: session cleared.

### Seller flow
1. Sign in as a buyer. Open seller apply/portal.
2. Submit a store request with basic info. Expected: request appears.
3. Upload cover photo and gallery photos. Expected: previews show.
4. Add a product with photo. Expected: product card shows photo.
5. Open My store settings. Save changes. Refresh. Expected: changes persist.
6. Sign out.

### Rider portal flow
1. Open rider page. Apply with required files.
2. Admin approves the application. Expected: rider badge appears.
3. Rider sees job list after badge.

### Admin flow
1. Sign in as owner email lemuelbenjamin.malate@gmail.com. Expected: admin dashboard opens.
2. Open Requests. Approve/decline a request. Expected: list updates.
3. Open Stores. Edit store, products, photos. Save. Refresh. Expected: changes persist.
4. Open Verification. Approve/reject with reason. Expected: badge updates.
5. Open Digital, Services, Jobs portals. Create/edit/publish content. Expected: content stays after refresh.
6. Delete a declined or duplicate application. Refresh. Expected: it does not come back.
7. Sign out.

### Photo and file upload
1. Upload JPG/PNG/WebP under 5 MB. Expected: preview shows.
2. Upload a product file under 25 MB of an allowed type. Expected: download works.
3. Try a blocked type (for example .exe). Expected: error shown, no save.
4. Refresh. Expected: uploaded photo still shows.

### Save persistence
1. Create a post in each portal (Digital, Services, Jobs). Expected: success message.
2. Refresh page. Expected: post still listed.
3. Simulate a failed save. Expected: request returns an error, not success; remote data unchanged.
4. Retry normally. Expected: save succeeds and persists.

## Classification guide

- PASS: step works and data persists after refresh.
- FAIL: step errors or data disappears after refresh.
- NOT VERIFIED: could not be run in this environment.