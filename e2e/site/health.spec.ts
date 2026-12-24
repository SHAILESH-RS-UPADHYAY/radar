// What RADAR says about its own loop: the new matches of the last 24 hours by source, a warning once the loop or the
// jobs have been silent for 12 hours, and on the admin page the boards that wait after failed reads.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { world } from './world';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const dash = world['/api/dashboard'] as { fresh: object };
/** The page is no wider than the screen; a failure names what stands past the right edge. */
const noSideways = async (page: Page) => {
  const wide = await page.evaluate(() => {
    const over = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth;
    const past = [...document.querySelectorAll('body *')]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => over > 0 && r.width > 0 && r.right > innerWidth + 0.5)
      .map(
        ({ el, r }) =>
          `${el.tagName.toLowerCase()}.${el.getAttribute('class')} ${Math.round(r.left)}-${Math.round(r.right)}`,
      );
    return { over, past: past.slice(0, 15) };
  });
  expect(wide, JSON.stringify(wide)).toEqual({ over: 0, past: [] });
};

test.describe('the loop is running and jobs are coming', () => {
  test.use({ api: world });

  test('the strip counts the new matches of the last 24 hours and names their largest source', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/dashboard');
    await expect(page.getByText('NEW 24 H 14 AT 80%+ · ASHBY 6')).toBeVisible();
    await expect(page.getByText(/PIPELINE:\/\/(STALE|QUIET)/)).toHaveCount(0);
    await noSideways(page);
  });

  test('a small laptop keeps the strip on one line: the source is left out there', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/dashboard');
    const count = page.getByText(/^NEW 24 H 14/).locator('visible=true');
    await expect(count).toBeVisible();
    await expect(count.getByText('24 H')).toBeHidden();
    await expect(count.getByText('AT 80%+ · ASHBY 6')).toBeHidden();
    const tops = await count
      .locator('xpath=..')
      .locator('> span')
      .evaluateAll((all) => all.map((readout) => Math.round(readout.getBoundingClientRect().top)));
    expect(new Set(tops).size, 'every readout on one line').toBe(1);
    await noSideways(page);
  });

  test('on a phone the count is in the list the status line opens, and nothing runs off the side', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/dashboard');
    await page.locator('summary').filter({ hasText: 'LINK ACTIVE' }).click();
    await expect(page.locator('dd', { hasText: '14 AT 80%+ · ASHBY 6' })).toBeVisible();
    await noSideways(page);
  });
});

test.describe('the loop runs, and no job has come for 12 hours', () => {
  test.use({ api: { ...world, '/api/dashboard': { ...dash, fresh: { ...dash.fresh, newest: hoursAgo(13) } } } });

  test('says so, with when the loop last ran', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(
      page.getByText(/PIPELINE:\/\/QUIET · the loop last ran 2h ago, and your newest job came 13h ago/),
    ).toBeVisible();
    await expect(page.getByText(/PIPELINE:\/\/STALE/)).toHaveCount(0);
  });
});

test.describe('the loop has not run for 12 hours', () => {
  test.use({
    api: {
      ...world,
      '/api/dashboard': { ...dash, pipelineRunAt: hoursAgo(13), fresh: { ...dash.fresh, newest: hoursAgo(13) } },
    },
  });

  test('says the loop missed its turns, once', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByText(/PIPELINE:\/\/STALE · jobs were last refreshed 13h ago/)).toBeVisible();
    await expect(page.getByText(/PIPELINE:\/\/QUIET/)).toHaveCount(0);
  });
});

test.describe('the admin page', () => {
  test.use({ api: world });

  for (const width of [1366, 360])
    test(`lists your new matches by source and the boards that wait, at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 768 });
      await page.goto('/admin/sources');
      await expect(
        page.getByText('Your new matches at 80% or more, by source: 14 in the last 24 hours.'),
      ).toBeVisible();
      const row = (name: string) => page.getByRole('row').filter({ hasText: name });
      await expect(row('Jobs by Workable').last()).toHaveText(/Jobs by Workable\s*2\s*2\s*0/);
      await expect(row('Northwind Robotics')).toHaveText(/Northwind Robotics\s*Workable\s*3\s*in 5h/);
      await expect(row('Acme Health')).toHaveText(/Acme Health\s*Lever\s*5\s*in 40h/);
      await noSideways(page);
    });
});
