// The AI keys step of onboarding, on a made-up API: with a key, skipped, on a phone, and not there without byo_keys.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './base';
import { mockKeys } from './keys-api';

test.use({ api: { '/api/onboarding': { ok: true }, '/api/companies': { companies: [] } } });

const next = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true }).click();
const home = (page: Page) => page.getByLabel('Country you live in');

/** Steps 1 to 3: a fresher, one role, a degree. */
async function studies(page: Page, steps = 8) {
  await page.goto('/onboarding');
  await page.getByRole('button', { name: /^🎓/ }).click();
  await page.getByRole('button', { name: 'AI / ML Engineer' }).click();
  await expect(page.locator('header')).toContainText(`STEP 2/${steps}`);
  await next(page);
  await page.getByRole('button', { name: 'Graduate', exact: true }).click();
  await page.locator('select').first().selectOption('Computer Science & IT');
  await page.locator('select').nth(1).selectOption({ index: 1 });
  await next(page);
}

/** Steps 5 and 6: one culture, no companies. */
async function companies(page: Page, steps = 8) {
  const loaded = page.waitForResponse('**/api/companies?**');
  await page.getByRole('button', { name: /The Garage/ }).click();
  await next(page);
  await expect(page.locator('header')).toContainText(`STEP 6/${steps}`);
  await loaded;
  await next(page);
  await expect(page.locator('header')).toContainText(`STEP 7/${steps}`);
}

/** Answers the seven steps before the AI keys and saves the profile. */
async function profile(page: Page, steps: number) {
  await studies(page, steps);
  await home(page).selectOption('India');
  await page.getByRole('button', { name: 'Remote', exact: true }).click();
  await page.getByRole('button', { name: 'Worldwide' }).click();
  await next(page);
  await companies(page, steps);
  // The panel: the company list of step 6 has the same class and is still on the page while it fades out.
  await page
    .locator('.custom-scrollbar')
    .first()
    .evaluate((e) => e.scrollTo(0, 9999));
  await page.getByRole('button', { name: 'LAUNCH RADAR' }).click();
}
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test('a key is checked and saved before the last screen', async ({ page }) => {
  const calls = await mockKeys(page, []);
  await profile(page, 8);
  await expect(title(page, 'AI keys')).toBeVisible();
  await expect(page.locator('header')).toContainText('STEP 8/8');
  await page.getByRole('button', { name: 'Groq' }).click();
  await expect(page.getByRole('link', { name: 'Get a free key' })).toHaveAttribute(
    'href',
    'https://console.groq.com/keys',
  );
  await page.getByLabel('YOUR GROQ KEY').fill('gsk_right_0000000000Qk9Z');
  await page.getByRole('button', { name: 'CHECK AND SAVE' }).click();
  await expect(page.locator('ol > li')).toContainText('••••Qk9Z');
  await expect.poll(() => calls).toEqual([{ provider: 'groq', key: 'gsk_right_0000000000Qk9Z' }]);
  await next(page);
  await expect(title(page, "You're in.")).toBeVisible();
});

for (const width of [360, 1366])
  test(`at ${width} px the step fits and can be skipped`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 780 });
    const calls = await mockKeys(page, []);
    await profile(page, 8);
    await expect(title(page, 'AI keys')).toBeVisible();
    expect(
      await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth),
    ).toBe(0);
    await page.waitForTimeout(500);
    // A new step starts at its top, whatever the step before it was scrolled to.
    expect(
      await page
        .locator('.custom-scrollbar')
        .first()
        .evaluate((e) => e.scrollTop),
    ).toBe(0);
    await info.attach(`onboarding-keys-${width}`, {
      body: await page.screenshot({ path: process.env.SHOTS && `${process.env.SHOTS}-${width}.png` }),
      contentType: 'image/png',
    });
    await page.getByRole('button', { name: 'Look around without AI' }).click();
    await expect(title(page, "You're in.")).toBeVisible();
    await expect.poll(() => calls).toEqual([]);
  });

test('the country you live in is asked first, offers its cities, and is what the server gets', async ({ page }) => {
  await mockKeys(page, []);
  await studies(page);
  // For a remote job too: it decides which jobs are abroad and how a form is answered.
  await page.getByRole('button', { name: 'Remote', exact: true }).click();
  await page.getByRole('button', { name: 'Worldwide' }).click();
  await next(page);
  await expect(page.getByText('Please choose the country you live in.')).toBeVisible();
  await home(page).selectOption('Kenya');
  await page.getByRole('button', { name: 'In-Office' }).click();
  await expect(page.getByLabel('Cities in')).toHaveValue('Other');
  await home(page).selectOption('United States');
  await expect(page.getByLabel('Cities in')).toHaveValue('USA');
  await page.getByRole('button', { name: 'Boston' }).click();
  // Changed after a city was picked: the cities follow, and the one you picked stays.
  await home(page).selectOption('Canada');
  await expect(page.getByLabel('Cities in')).toHaveValue('Canada');
  await expect(page.getByRole('button', { name: 'Toronto' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Boston' })).toBeVisible();
  await next(page);
  await companies(page);
  await page.getByRole('button', { name: 'Continue without a resume' }).click();
  const sent = page.waitForRequest('**/api/onboarding');
  await page.getByRole('button', { name: 'LAUNCH RADAR' }).click();
  const body = (await sent).postData()!;
  const field = (name: string) => body.match(new RegExp(`name="${name}"\\r\\n\\r\\n(.*)\\r\\n`))?.[1];
  expect([field('country'), field('location')]).toEqual(['CA', '["Boston"]']);
});

test('without byo_keys onboarding has its seven steps', async ({ page }) => {
  await page.route('**/api/settings/ai-keys', (r) => r.fulfill({ json: { available: false } }));
  await profile(page, 7);
  await expect(title(page, "You're in.")).toBeVisible();
});

test('the buttons that add a city, a skill or no resume can be read, also under the pointer', async ({ page }) => {
  const readable = async (button: Locator) => {
    for (const hover of [false, true]) {
      if (hover) await button.hover();
      const same = () => button.evaluate((e) => getComputedStyle(e).color === getComputedStyle(e).backgroundColor);
      await page.waitForTimeout(300); // its colours change over 150 ms
      expect(await same(), `${await button.textContent()}, hover ${hover}`).toBe(false);
    }
  };
  await mockKeys(page, []);
  await studies(page);
  await home(page).selectOption('India');
  await page.getByRole('button', { name: 'In-Office' }).click();
  await page.getByRole('button', { name: '+ Other' }).click();
  await page.getByPlaceholder('Type city name...').fill('Rourkela');
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await readable(add);
  await add.click();
  await expect(page.getByRole('button', { name: 'Rourkela' })).toBeVisible();
  await next(page);
  await companies(page);
  const without = page.getByRole('button', { name: 'Continue without a resume' });
  await readable(without);
  await without.click();
  await readable(add);
});
