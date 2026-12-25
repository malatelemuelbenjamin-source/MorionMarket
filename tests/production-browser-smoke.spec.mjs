// Production browser smoke tests for MorionMarket.
// Run locally after installing Playwright:
//   npm i -D @playwright/test
//   npx playwright install chromium
//   PROD_URL=https://morionmarketph.vercel.app BUYER_EMAIL=... BUYER_PASSWORD=... \
//   SELLER_EMAIL=... SELLER_PASSWORD=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
//   npx playwright test tests/production-browser-smoke.spec.mjs
//
// Tests are skipped when credentials are not provided. No destructive actions
// are performed; the suite only signs in, checks key screens, and signs out.

import { test, expect } from '@playwright/test';

const BASE = process.env.PROD_URL || 'https://morionmarketph.vercel.app';

test.describe('Production smoke (public)', () => {
  test('home page loads without console errors', async ({ page }) => {
    const errors = [];
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(BASE + '/');
    await expect(page).toHaveTitle(/MorionMarket/i);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('health endpoint returns ok', async ({ request }) => {
    const res = await request.get(BASE + '/api/chat/health');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/sb_secret|service_role|eyJhbGci/i);
  });

  test('protected paths are blocked', async ({ request }) => {
    for (const p of ['/digital-backend.js', '/services-backend.js', '/jobs-backend.js',
                     '/supabase/migrations/20261230_admin_full_access.sql',
                     '/tests/', '/docs/', '/scripts/', '/package.json']) {
      const res = await request.get(BASE + p);
      expect([403, 404, 307, 308]).toContain(res.status());
    }
  });
});

test.describe('Buyer flow', () => {
  test.skip(!process.env.BUYER_EMAIL || !process.env.BUYER_PASSWORD, 'BUYER_EMAIL/PASSWORD not set');

  test('buyer can sign in and see account area', async ({ page }) => {
    await page.goto(BASE + '/');
    // Open sign-in UI. Adjust selector if the app changes.
    await page.getByRole('button', { name: /sign in|log in/i }).click().catch(() => {});
    await page.getByLabel(/email/i).fill(process.env.BUYER_EMAIL);
    await page.getByLabel(/password/i).fill(process.env.BUYER_PASSWORD);
    await page.getByRole('button', { name: /sign in|log in|submit/i }).click();
    await page.waitForTimeout(2000);
    // Buyer area should show account/orders or dashboard text.
    await expect(page.getByText(/account|orders|favorites|my orders/i)).toBeVisible({ timeout: 10000 });
    // Sign out
    await page.getByRole('button', { name: /sign out|logout/i }).click().catch(() => {});
  });
});

test.describe('Seller flow', () => {
  test.skip(!process.env.SELLER_EMAIL || !process.env.SELLER_PASSWORD, 'SELLER_EMAIL/PASSWORD not set');

  test('seller can open seller portal', async ({ page }) => {
    await page.goto(BASE + '/');
    await page.getByRole('button', { name: /sign in|log in/i }).click().catch(() => {});
    await page.getByLabel(/email/i).fill(process.env.SELLER_EMAIL);
    await page.getByLabel(/password/i).fill(process.env.SELLER_PASSWORD);
    await page.getByRole('button', { name: /sign in|log in|submit/i }).click();
    await page.waitForTimeout(2000);
    // Seller portal should show store/products/settings.
    await expect(page.getByText(/my store|products|store settings|seller/i)).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /sign out|logout/i }).click().catch(() => {});
  });
});

test.describe('Admin flow', () => {
  test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, 'ADMIN_EMAIL/PASSWORD not set');

  test('admin can open admin dashboard', async ({ page }) => {
    await page.goto(BASE + '/');
    await page.getByRole('button', { name: /sign in|log in/i }).click().catch(() => {});
    await page.getByLabel(/email/i).fill(process.env.ADMIN_EMAIL);
    await page.getByLabel(/password/i).fill(process.env.ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in|log in|submit/i }).click();
    await page.waitForTimeout(2000);
    // Admin dashboard should show admin tabs.
    await expect(page.getByText(/requests|stores|verification|digital|services|jobs/i)).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /sign out|logout/i }).click().catch(() => {});
  });

  test('guest cannot access admin route', async ({ page }) => {
    await page.goto(BASE + '/#/admin');
    await page.waitForTimeout(1000);
    // Admin route should not show admin dashboard for a guest.
    await expect(page.getByText(/page not found|not found/i)).toBeVisible({ timeout: 5000 });
  });
});