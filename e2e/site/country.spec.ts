// The country you live in, in Preferences: it can be changed, and the pay fields follow it.
import { expect, test } from './base';
import { world } from './world';

const settings = world['/api/settings'] as { profile: object };

test.use({ api: world });

for (const width of [360, 1366])
  test(`at ${width} px the country can be changed, and pay is no CTC outside India`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 780 });
    let saved: { country?: string } | null = null;
    await page.route('**/api/settings', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      saved = route.request().postDataJSON();
      const profile = { ...settings.profile, country: 'Germany' };
      await route.fulfill({ json: { ok: true, profile, vault: { added: 2, removed: 0 } } });
    });
    await page.goto('/settings');
    const country = page.getByLabel('Country you live in');
    // An account that never said lives in India for RADAR.
    await expect(country).toHaveValue('IN');
    await expect(page.getByLabel('EXPECTED CTC')).toBeVisible();
    await country.selectOption('Germany');
    await expect.poll(() => saved).toEqual({ country: 'DE' });
    await expect(country).toHaveValue('DE');
    await expect(page.getByText('Country saved: 2 jobs moved into your Vault.')).toBeVisible();
    await expect(page.getByLabel('EXPECTED PAY A YEAR')).toBeVisible();
    await expect(page.getByLabel('CURRENCY', { exact: true })).toHaveAttribute('placeholder', 'EUR');
    await expect(page.getByLabel('EXPECTED CTC')).toHaveCount(0);
    // The cities to add with one press are the country's own.
    const quick = page.locator('#locations');
    await expect(quick.getByRole('button', { name: '+ Berlin' })).toBeVisible();
    await expect(quick.getByRole('button', { name: '+ Chennai' })).toHaveCount(0);
    // Inside its panel, on a phone too.
    const [box, panel] = [(await country.boundingBox())!, (await page.locator('#locations').boundingBox())!];
    expect(box.x).toBeGreaterThanOrEqual(panel.x);
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
    await country.scrollIntoViewIfNeeded();
    await info.attach(`country-${width}`, {
      body: await page.screenshot({ path: process.env.SHOTS && `${process.env.SHOTS}-pref-${width}.png` }),
      contentType: 'image/png',
    });
  });
