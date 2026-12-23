// Every signed-in page on the invented data of world.ts: it shows its content and raises no error, at a laptop's
// width and at a phone's. The text and layout checks of batch 15 stand on these pages.
import { expect, test } from './base';
import { pages, world } from './world';

test.use({ api: world });

for (const { name, path, ready } of pages)
  for (const [size, viewport] of [
    ['laptop', { width: 1366, height: 768 }],
    ['phone', { width: 360, height: 748 }],
  ] as const)
    test(`${name} shows its content on a ${size}`, async ({ page }) => {
      const broken: string[] = [];
      page.on('pageerror', (e) => broken.push(e.message));
      page.on('console', (m) => /hydrat|React error/i.test(m.text()) && broken.push(m.text()));
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.getByText(ready).first()).toBeVisible();
      expect(broken).toEqual([]);
    });
