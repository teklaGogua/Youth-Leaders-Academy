import { expect, test } from '@playwright/test';

test.describe('competition registration navigation', () => {
  test('homepage is informational and directs to competition details', async ({ page }) => {
    await page.goto('/');
    const competitionSection = page.locator('section[aria-labelledby="featured-title"]');
    const heroSection = page.locator('section').first();
    await expect(
      competitionSection.getByRole('heading', { name: 'მიმდინარე კონკურსები' }),
    ).toBeVisible();
    await expect(
      competitionSection.getByText('ამჟამად გამოქვეყნებული კონკურსი არ არის.'),
    ).toBeVisible();
    await expect(competitionSection.getByRole('button')).toHaveCount(0);
    await expect(heroSection.getByRole('link', { name: 'კონკურსზე რეგისტრაცია' })).toHaveAttribute(
      'href',
      '/competition#registration',
    );
  });

  test('legacy apply route redirects to the competition registration anchor', async ({ page }) => {
    await page.goto('/apply');
    await expect(page).toHaveURL(/\/competition#registration$/);
  });

  test('keeps the live competition section usable on desktop and mobile', async ({ page }) => {
    for (const viewport of [
      { width: 375, height: 812 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'მიმდინარე კონკურსები' })).toBeVisible();
      await expect(page.locator('section[aria-labelledby="featured-title"]')).toBeVisible();
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasHorizontalOverflow).toBe(false);
    }
  });
});
