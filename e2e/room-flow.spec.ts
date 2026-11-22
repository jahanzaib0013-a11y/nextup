import { test, expect } from '@playwright/test';

test.describe('Room flow (requires working DB)', () => {
  test.skip(process.env.E2E_DB_READY !== '1', 'Set E2E_DB_READY=1 with a running, migrated database to run this test.');

  test('authenticated user can create a room and open it', async ({ page }) => {
    const email = `e2e-room-${Date.now()}@example.com`;
    const password = 'TestPass123!';

    // Sign up (auto signs in and redirects to dashboard on success)
    await page.goto('/signup');
    await page.getByLabel(/^email$/i).fill(email);
    await page.getByLabel(/^password$/i).fill(password);
    await page.getByLabel(/confirm password/i).fill(password);
    await page.getByRole('button', { name: /create account/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });

    // Create a room
    await page.goto('/rooms/create');
    await expect(page.getByRole('heading', { name: /create watch party room/i })).toBeVisible();
    const roomName = `E2E Room ${Date.now()}`;
    await page.getByLabel(/room name/i).fill(roomName);
    await page.getByRole('button', { name: /create room/i }).click();

    // Stream selection modal appears; skip for now and go to room
    await expect(page.getByRole('heading', { name: /add your first stream/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /skip for now/i }).click();

    await expect(page).toHaveURL(/\/rooms\/[^/]+$/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: roomName })).toBeVisible({ timeout: 20_000 });
  });
});
