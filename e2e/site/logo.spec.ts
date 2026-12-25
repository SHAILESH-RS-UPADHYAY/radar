// The dial wherever RADAR shows its logo: it turns, a screen reader does not meet it, and it stands still for someone
// who asked for less motion.
import type { Page } from '@playwright/test';
import { expect, test } from './base';

test.use({ api: { '/api/dashboard': { hasProfile: true, matches: [], recon: { waiting: 3 } } } });

/** The angle of every beam on the page. */
const beams = (page: Page) =>
  page.locator('svg .gl-sweep').evaluateAll((all) =>
    all.map((el) => {
      const { a, b } = new DOMMatrix(getComputedStyle(el).transform);
      return Math.round((Math.atan2(b, a) * 1800) / Math.PI) / 10;
    }),
  );

for (const path of ['/dashboard', '/onboarding', '/settings', '/recon', '/sign-in', '/sign-up', '/install'])
  test(`the dial turns on ${path}`, async ({ page }) => {
    await page.goto(path);
    const dials = page.locator('svg:has(.gl-sweep)');
    await expect(dials.first()).toBeVisible();
    // Again when a loader left in between and took its dials with it.
    await expect(async () => {
      const before = await beams(page);
      await page.waitForTimeout(400);
      const after = await beams(page);
      expect(after).toHaveLength(before.length);
      after.forEach((angle, i) => expect(angle).not.toBe(before[i]));
    }).toPass({ timeout: 10_000 });
    // Several dials on a page, each with gradients of its own.
    const dial = await dials.evaluateAll((all) => ({
      hidden: all.every((s) => s.getAttribute('aria-hidden') === 'true'),
      ids: all.flatMap((s) => [...s.querySelectorAll('[id]')].map((e) => e.id)),
    }));
    expect(dial.hidden).toBe(true);
    expect(new Set(dial.ids).size).toBe(4 * (await dials.count()));
  });

for (const width of [360, 1366])
  test(`the dashboard header at ${width} px: the dial stands next to the word RADAR and nothing overlaps`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto('/dashboard');
    const home = page.locator('header').getByRole('link', { name: 'RADAR home' });
    await expect(home.locator('svg')).toBeVisible();
    // Real text, not a drawing.
    await expect(home).toContainText('RADAR');
    const [dial, word, header] = await Promise.all(
      [home.locator('svg'), home.locator('svg + span'), page.locator('header')].map((l) => l.boundingBox()),
    );
    expect(dial!.width).toBe(36);
    expect(dial!.height).toBe(36);
    expect(word!.x).toBeGreaterThan(dial!.x + dial!.width);
    expect(dial!.y).toBeGreaterThanOrEqual(header!.y);
    const next = page.locator('header > div').first().locator('> :not(:first-child)').locator('visible=true').first();
    expect((await next.boundingBox())!.x).toBeGreaterThanOrEqual(word!.x + word!.width);
    // The page is no wider than the screen; a failure names what stands past the right edge. It was 6 and 8 px too
    // wide on two runs of 24 December 2026: the patch bay's plug, while the deck took one more section.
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
    await info.attach(`header-${width}`, { body: await page.locator('header').screenshot(), contentType: 'image/png' });
  });

test('the loading screen shows the dial until the page is there', async ({ page }) => {
  // Watched from inside the page: the dial is up for under half a second, and a look from outside came before or
  // after it one time in six.
  await page.addInitScript(() => {
    const seen = window as unknown as { dial?: true };
    new MutationObserver(() => {
      const sweep = document.querySelector('[role=status] svg .gl-sweep');
      const shown = sweep?.closest('[role=status]')?.textContent?.trim() === 'LOADING';
      if (shown && sweep!.getBoundingClientRect().width > 0) seen.dial = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/recon', { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: 'Recon inbox' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { dial?: true }).dial)).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: /^LOADING$/ })).toHaveCount(0);
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('the beam rests on the job', async ({ page }) => {
    await page.goto('/install');
    await expect(page.locator('svg:has(.gl-sweep)').first()).toBeVisible();
    expect(new Set(await beams(page))).toEqual(new Set([38.4]));
    await page.waitForTimeout(300);
    expect(new Set(await beams(page))).toEqual(new Set([38.4]));
    await expect(page.locator('svg .gl-blip').first()).toHaveCSS('opacity', '1');
  });
});
