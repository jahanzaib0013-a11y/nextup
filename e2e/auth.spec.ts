import { test, expect } from '@playwright/test';

test.describe('Auth', () => {
  test('unauthenticated dashboard redirects to home', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/($|\?)/);
  });

  test('rooms browse page is accessible without login', async ({ page }) => {
    await page.goto('/rooms');
    await expect(page).toHaveURL(/\/rooms\/?($|\?)/);
    await expect(page.getByText(/browse rooms/i).first()).toBeVisible();
  });

  test('unauthenticated room page redirects to login with callbackUrl', async ({ page }) => {
    await page.goto('/rooms/test-room-id');
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Frooms%2Ftest-room-id/i, { timeout: 15_000 });
  });

  test('invalid credentials show error', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/email/i).fill('nonexistent-user@example.com');
    await page.getByLabel(/^password$/i).fill('wrong-password');
    await page.locator('form').getByRole('button', { name: /^sign in$/i }).click();

    await expect(page.getByText(/invalid email or password|too many login attempts/i)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/login/);
  });
});
