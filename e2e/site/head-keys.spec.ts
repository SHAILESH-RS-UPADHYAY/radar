// The right end of the top bar on the pages behind the dashboard: the way back, and in Preferences the lamp that says
// whether the changes are saved.
import { expect, test } from './base';
import { world } from './world';

test.use({ api: world });

for (const [path, esc] of [
  ['/settings', true],
  ['/outreach', false],
  ['/zero-day', false],
] as const)
  for (const width of [360, 1366])
    test(`${path} at ${width} px: the way back is a key a thumb can hit, inside the bar`, async ({ page }) => {
      await page.setViewportSize({ width, height: 768 });
      await page.goto(path);
      const key = page.locator('header').getByRole('link', { name: 'DASHBOARD' });
      const [box, bar] = [(await key.boundingBox())!, (await page.locator('header').boundingBox())!];
      expect(box.height).toBeGreaterThanOrEqual(43.9);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(bar.y);
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y + bar.height);
      // Only a page that goes back on Esc says so, and only where there is a keyboard.
      await expect(key.locator('.esc:visible')).toHaveCount(esc && width > 640 ? 1 : 0);
      await key.click();
      await expect(page).toHaveURL(/\/dashboard$/);
    });

test('in Preferences the lamp says when a change is on its way, saved, or lost', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/settings');
  const lamp = page.locator('header').getByRole('status');
  await expect(lamp).toHaveText('ALL CHANGES SAVED');

  let answer = (_status: number) => {};
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    const status = await new Promise<number>((done) => (answer = done));
    await route.fulfill({ status, json: status === 200 ? { ok: true } : { error: 'no' } });
  });
  const add = async (role: string) => {
    await page.getByPlaceholder('Add more…').first().fill(role);
    await page.keyboard.press('Enter');
  };
  await add('Data Engineer Intern');
  await expect(lamp).toHaveText('SAVING');
  answer(200);
  await expect(lamp).toHaveText('ALL CHANGES SAVED');
  await add('Platform Engineer');
  await expect(lamp).toHaveText('SAVING');
  answer(500);
  await expect(lamp).toHaveText('SAVE FAILED');
});
