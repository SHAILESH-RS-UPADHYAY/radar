// Every page at every size and in every look: no page is wider than its screen, the home page's scope is large on a
// laptop and whole on its first screen, and text stands out from what is behind it (axe, WCAG AA).
import AxeBuilder from '@axe-core/playwright';
import { LOOKS } from '../../src/lib/ui/looks';
import { expect, test } from './base';
import { pages, world } from './world';

test.use({ api: world, contextOptions: { reducedMotion: 'reduce' } });

const SITE = ['/', '/install', '/protocol', '/system', '/architecture', '/privacy', '/terms', '/outreach/agent-guide'];
const all = [...pages, ...SITE.map((path) => ({ name: path, path, ready: '' }))];

for (const { name, path, ready } of all) {
  test(`${name} is never wider than its screen`, async ({ page }) => {
    await page.goto(path);
    if (ready) await expect(page.getByText(ready).first()).toBeVisible();
    for (const width of [280, 320, 360, 412, 540, 640, 768, 912, 1024, 1180, 1280, 1920]) {
      await page.setViewportSize({ width, height: 780 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `at ${width}` })
        .toBeLessThanOrEqual(0);
    }
  });

  test(`${name} can be read in every look`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(path);
    if (ready) await expect(page.getByText(ready).first()).toBeVisible();
    // What still fades in is faint for a moment.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            [...document.querySelectorAll('[style*="opacity"]')].filter((e) => {
              const { top, bottom } = e.getBoundingClientRect();
              return !e.closest('.radar-native') && bottom > 0 && top < innerHeight && +getComputedStyle(e).opacity < 1;
            }).length,
        ),
      )
      .toBe(0);
    // A colour on its way from one look to the next is no look's colour.
    await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important }' });
    const faint: string[] = [];
    for (const look of [...LOOKS.map((l) => l.id), 'light']) {
      await page.evaluate((id) => {
        const root = document.documentElement;
        root.removeAttribute('data-look');
        root.removeAttribute('data-mode');
        if (id === 'light') root.setAttribute('data-mode', 'light');
        else if (id !== 'radar') root.setAttribute('data-look', id);
      }, look);
      const { violations } = await new AxeBuilder({ page }).withRules('color-contrast').analyze();
      for (const v of violations)
        for (const n of v.nodes) faint.push(`${look}: ${n.target} ${n.any[0]?.message.replace(/^.*contrast of /, '')}`);
    }
    expect(faint).toEqual([]);
  });
}

for (const [width, height] of [
  [1366, 768],
  [1440, 900],
])
  test(`the home page's scope is large, and whole on the first screen, at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const panel = page.locator('.radar-native', { hasText: 'SIGINT://RADAR-01' });
    const box = (await panel.locator('canvas, svg').first().boundingBox())!;
    expect(box.width, JSON.stringify(box)).toBeGreaterThanOrEqual(500);
    expect(box.y + box.height, JSON.stringify(box)).toBeLessThanOrEqual(height);
  });

test('on a phone the comparison on the home page shows all of its columns', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 748 });
  await page.goto('/');
  const table = page.getByRole('table').filter({ hasText: 'NAUKRI' });
  const hidden = () => table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
  await expect.poll(hidden).toBe(0);
});

for (const [width, height] of [
  [1366, 657],
  [1366, 768],
  [1920, 960],
])
  test(`the look picker is one ${width} x ${height} screen, its large dial at the bottom edge`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/briefing/look');
    await expect(page.locator('.bf-look-sample')).toBeVisible();
    // The fonts make the parts taller, and the page fits them again in its next frame.
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
    const edge = (selector: string, side: 'top' | 'bottom') =>
      page.locator(selector).evaluate((e, s) => Math.round(e.getBoundingClientRect()[s]), side);
    const dial = await edge('.bf-arc', 'top');
    expect(height - dial, 'how much of the dial shows').toBe(144);
    for (const part of ['.bf-look-text', '.bf-look-sample'])
      await expect.poll(() => edge(part, 'bottom'), part).toBeLessThanOrEqual(dial);
  });
