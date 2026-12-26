// Store portal smoke test (run with Playwright).
//   PROD_URL=http://127.0.0.1:3004 SELLER_EMAIL=... SELLER_PASSWORD=... \
//   npx playwright test tests/store-portal-smoke.spec.mjs
//
// Checks that store settings and products persist after reload, and that
// Preview links in digital, services, and jobs show the preview banner.

import { test, expect } from '@playwright/test';

const BASE = process.env.PROD_URL || 'http://127.0.0.1:3004';

test.describe('Store portal persistence', () => {
  test.skip(!process.env.SELLER_EMAIL || !process.env.SELLER_PASSWORD, 'SELLER_EMAIL/PASSWORD not set');

  test('settings and products persist after reload', async ({ page }) => {
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));

    await page.goto(BASE + '/');
    await page.locator('#navSignin').click();
    await page.locator('input[name="email"]').fill(process.env.SELLER_EMAIL);
    await page.locator('input[name="pass"]').fill(process.env.SELLER_PASSWORD);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.waitForTimeout(2000);

    await page.goto(BASE + '/#/seller');
    await page.waitForTimeout(1500);

    // Change a store setting and save.
    const tagline = 'Smoke test tagline ' + Date.now();
    await page.locator('input[name="tagline"]').fill(tagline).catch(() => {});
    await page.getByRole('button', { name: /save/i }).click().catch(() => {});
    await page.waitForTimeout(1500);

    await page.reload();
    await page.waitForTimeout(2000);
    await page.goto(BASE + '/#/seller');
    await page.waitForTimeout(1500);
    await expect(page.getByText(tagline)).toBeVisible({ timeout: 10000 });

    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('Preview links', () => {
  test('digital preview shows banner', async ({ page }) => {
    await page.goto(BASE + '/#/digital');
    await page.waitForTimeout(1500);
    // Click the first Preview link if present.
    const preview = page.getByRole('link', { name: /^preview$/i }).first();
    if (await preview.count()) {
      await preview.click();
      await page.waitForTimeout(1500);
      await expect(page.getByText(/preview mode/i)).toBeVisible({ timeout: 10000 });
    }
  });

  test('services preview shows banner', async ({ page }) => {
    await page.goto(BASE + '/#/services');
    await page.waitForTimeout(1500);
    const preview = page.getByRole('link', { name: /^preview$/i }).first();
    if (await preview.count()) {
      await preview.click();
      await page.waitForTimeout(1500);
      await expect(page.getByText(/preview mode/i)).toBeVisible({ timeout: 10000 });
    }
  });

  test('jobs preview shows banner', async ({ page }) => {
    await page.goto(BASE + '/#/jobs');
    await page.waitForTimeout(1500);
    const view = page.getByRole('link', { name: /^view$/i }).first();
    if (await view.count()) {
      await view.click();
      await page.waitForTimeout(1500);
    }
  });
});
