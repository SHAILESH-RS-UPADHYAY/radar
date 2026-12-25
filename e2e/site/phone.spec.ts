// Discovery on a phone: the first job card is on the first screen, and what stood above it is one tap away.
import { expect, test } from './base';
import { world } from './world';

test.describe('Discovery on a phone', () => {
  test.use({ api: world });

  for (const [width, height] of [
    [360, 740],
    [390, 844],
    [412, 915],
  ] as const)
    test(`the first card starts above 45% of a ${width} x ${height} screen`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/dashboard');
      const card = page.locator('article').first();
      await expect(card).toBeVisible();
      // The list slides up a few pixels as it comes in: the card is measured where it comes to rest.
      const top = async () => Math.round((await card.boundingBox())!.y);
      let last = -1;
      await expect.poll(async () => last === (last = await top()), { intervals: [300] }).toBe(true);
      expect(last, `first card at ${last} px`).toBeLessThan(height * 0.45);
      // Its title and company are on the screen without a scroll.
      await expect(card.getByRole('heading').first()).toBeInViewport();
      // So are its score and its first button, whole and clear of the bar at the bottom of the screen.
      await expect(card.getByText('MATCH', { exact: true })).toBeInViewport();
      const button = (await card.locator('.card-act').locator('a, button').first().boundingBox())!;
      const bar = await page.evaluate(() => {
        let el = document.elementFromPoint(innerWidth / 2, innerHeight - 4);
        while (el && getComputedStyle(el).position !== 'fixed') el = el.parentElement;
        return el ? el.getBoundingClientRect().top : innerHeight;
      });
      expect(
        button.y + button.height,
        `button ends at ${Math.round(button.y + button.height)}, bar at ${bar}`,
      ).toBeLessThanOrEqual(bar);
      const over = await page.evaluate(
        () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
      );
      expect(over).toBe(0);
    });

  test('the chips open NEEDS YOU and the filters as sheets, and Escape and Back close them', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard');
    await expect(page.locator('article').first()).toBeVisible();
    await expect(page.getByText('NEEDS://YOU')).toBeHidden();
    await expect(page.getByText('LANES', { exact: true })).toBeHidden();

    await page.getByRole('button', { name: /NEEDS YOU · 2/ }).click();
    const needs = page.getByRole('dialog', { name: 'Needs you' });
    await expect(needs.getByText('NEEDS://YOU')).toBeVisible();
    await expect(needs.getByRole('button', { name: 'DONE' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByText('NEEDS://YOU')).toBeHidden();

    await page.getByRole('button', { name: 'FILTERS · LANES' }).click();
    const filters = page.getByRole('dialog', { name: 'Filters and lanes' });
    await expect(filters.getByText('LANES', { exact: true })).toBeVisible();
    const sheet = (await filters.boundingBox())!;
    expect(sheet.y + sheet.height).toBeCloseTo(844, 0);
    await page.goBack();
    await expect(page.getByText('LANES', { exact: true })).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('article').first()).toBeVisible();
  });

  test('a laptop has no chips and keeps its left column', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/dashboard');
    await expect(page.locator('article').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'FILTERS · LANES' })).toBeHidden();
    await expect(page.getByText('LANES', { exact: true })).toBeVisible();
    await expect(page.getByText('NEEDS://YOU')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Live signals' })).toBeVisible();
  });
});
