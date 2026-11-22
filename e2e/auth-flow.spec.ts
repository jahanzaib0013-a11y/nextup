import { test, expect } from '@playwright/test';

test.describe('Auth flow (requires working DB)', () => {
  test.skip(process.env.E2E_DB_READY !== '1', 'Set E2E_DB_READY=1 with a running, migrated database to run this test.');

  test('can sign up with credentials and reach dashboard', async ({ page }) => {
    const email = `e2e+${Date.now()}@example.com`;
    const password = 'TestPass123!';

    await page.goto('/signup');
    await page.getByLabel(/^email$/i).fill(email);
    await page.getByLabel(/^password$/i).fill(password);
    await page.getByLabel(/confirm password/i).fill(password);
    await page.getByRole('button', { name: /create account/i }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
    await expect(page.locator('body')).toContainText(/dashboard|rooms|browse/i);
  });
});
