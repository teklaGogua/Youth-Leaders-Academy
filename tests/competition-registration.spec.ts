import { expect, test } from '@playwright/test';

test.describe('homepage competition registration', () => {
  test('shows the signed-out action and directs visitors to authentication', async ({ page }) => {
    await page.goto('/');
    const competitionSection = page.locator('section[aria-labelledby="featured-title"]');
    const registrationButton = competitionSection.getByRole('button', { name: 'რეგისტრაცია' });

    await expect(registrationButton).toBeVisible();
    await registrationButton.click();
    await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
  });

  test('keeps the live competition section usable on desktop and mobile', async ({ page }) => {
    for (const viewport of [
      { width: 375, height: 812 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'მიმდინარე კონკურსი' })).toBeVisible();
      await expect(page.locator('section[aria-labelledby="featured-title"]')).toBeVisible();
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasHorizontalOverflow).toBe(false);
    }
  });
});
