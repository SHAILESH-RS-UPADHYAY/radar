// A job abroad under MAYBE: one press brings it to the main feed and one press sends it back; a save that fails is undone.
import { expect, test } from './base';
import { world } from './world';

test.use({ api: world });
const TITLE = 'Applied Machine Learning Engineer';

for (const width of [360, 1366])
  test(`at ${width} px a MAYBE job comes to Discovery and goes back`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    const sent: string[] = [];
    let at = 'maybe';
    let updated = 1;
    await page.route('**/api/vault', (r) => {
      if (r.request().method() !== 'PATCH') return r.fallback();
      const body = r.request().postDataJSON() as { lane: string };
      sent.push(body.lane);
      if (updated) at = body.lane;
      return r.fulfill({ json: { updated } });
    });
    // The page reads its list again after a save: the server's answer has to agree.
    const feed = world['/api/dashboard'] as { matches: { maybe?: string | null }[] };
    await page.route('**/api/dashboard', (r) =>
      r.fulfill({
        json: {
          ...feed,
          matches: feed.matches.map((m) => (at === 'main' && m.maybe ? { ...m, maybe: null, back: m.maybe } : m)),
        },
      }),
    );
    await page.goto('/dashboard');
    const lane = async (name: RegExp) => {
      if (width < 768) await page.getByRole('button', { name: /^FILTERS/ }).click();
      await page.getByRole('button', { name }).first().click();
      if (width < 768) await page.keyboard.press('Escape');
    };
    const card = page.locator('article', { hasText: TITLE });
    await lane(/^MAYBE/);
    await expect(card.getByTestId('maybe-reason')).toHaveText(/^MAYBE · Hybrid in Berlin/);
    const bring = card.getByRole('button', { name: 'BRING TO DISCOVERY' });
    if (width < 768) expect((await bring.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);

    // Nothing was saved: it stays where it was, and the page says so.
    updated = 0;
    await bring.click();
    await expect(page.getByText('Could not save that change')).toBeVisible();
    await expect(bring).toBeVisible();

    updated = 1;
    await bring.click();
    await expect(card).toHaveCount(0);
    await lane(/^DRAGNET/);
    await expect(card.getByTestId('maybe-reason')).toHaveText(/^FROM MAYBE · Hybrid in Berlin/);
    await page.reload();
    await expect(card.getByTestId('maybe-reason')).toHaveText(/^FROM MAYBE/);
    await card.screenshot({ path: `node_modules/.cache/radar-scratch/maybe-${width}.png` });
    await card.getByRole('button', { name: 'BACK TO MAYBE' }).click();
    await expect(card).toHaveCount(0);
    expect(sent).toEqual(['main', 'main', 'maybe']);
  });
