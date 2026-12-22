// The dial turns in the tab: the page's icon link gets a new picture about ten times a second, on a visible page only.
import type { Page } from '@playwright/test';
import { expect, test } from './base';

const icons = (page: Page) =>
  page.locator('link[rel="icon"]').evaluateAll((all) => all.map((l) => l.getAttribute('href') || ''));

/** The icon's addresses over `ms`, one for each change. */
const watch = (page: Page, ms: number) =>
  page.evaluate(async (ms) => {
    const seen: string[] = [];
    const end = performance.now() + ms;
    while (performance.now() < end) {
      const all = document.querySelectorAll('link[rel="icon"]');
      const now = all.length + ' ' + all[0].getAttribute('href');
      if (seen.at(-1) !== now) seen.push(now);
      await new Promise((r) => setTimeout(r, 10));
    }
    return seen;
  }, ms);

const moving = (page: Page) => expect.poll(async () => (await icons(page))[0]).toMatch(/^data:image\/png;base64,/);

test('the icon link changes on a visible page, and one turn is 32 pictures', async ({ page }) => {
  await page.goto('/install');
  await moving(page);
  const seen = await watch(page, 4000);
  // Only one link is in use, so the tab cannot fall back to a still one.
  expect(seen.every((s) => s.startsWith('1 data:image/png;base64,'))).toBe(true);
  expect(seen.length).toBeGreaterThan(24);
  expect(new Set(seen).size).toBeLessThanOrEqual(32);
  const [w, h] = await page.evaluate(async () => {
    const img = new Image();
    img.src = document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  expect([w, h]).toEqual([32, 32]);
});

test('a hidden page has its still icons back, and a page that returns moves again', async ({ page }) => {
  const still = async () => (await icons(page)).map((h) => h.split('?')[0]);
  await page.goto('/install');
  await moving(page);
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  expect(await still()).toEqual(['/icon.svg', '/icon1.png', '/icon2.png', '/icon3.png']);
  expect((await watch(page, 600)).length).toBe(1);
  await hide(false);
  await moving(page);
});

test('it goes on after a click to another page', async ({ page }) => {
  await page.goto('/install');
  await moving(page);
  await page.evaluate(() => ((window as unknown as { same: boolean }).same = true));
  await page.locator('footer a[href="/privacy"], a[href="/privacy"]').first().click();
  await expect(page).toHaveURL(/\/privacy$/);
  // The same document: the app moved to the page without a reload.
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);
  await moving(page);
  const seen = await watch(page, 1000);
  expect(seen.length).toBeGreaterThan(5);
  expect(seen.every((s) => s.startsWith('1 data:'))).toBe(true);
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('the icon stays still', async ({ page }) => {
    await page.goto('/install');
    const seen = await watch(page, 1500);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^4 \/icon\.svg/);
  });
});
