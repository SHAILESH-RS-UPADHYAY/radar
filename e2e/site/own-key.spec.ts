// An account without an AI key, on a made-up API: SCAN://LIVE asks for one, any other AI action opens the same panel, and
// what a provider said never reaches the screen.
import { expect, test } from './base';
import { world } from './world';

const NONE = { error: 'Add your free AI key in Settings to use this.', code: 'no_key' };
const LIMIT = 'Your Google Gemini key hit its limit. Try again later or add another key.';
test.use({ api: world });

/** The dashboard with nothing in it: it scans once by itself. */
const emptyFeed = { ...(world['/api/dashboard'] as object), matches: [], saved: [], total: 0 };

for (const width of [360, 1366])
  test(`at ${width} px a scan without a key asks for one and starts nothing`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.route('**/api/dashboard**', (r) => r.fulfill({ json: emptyFeed }));
    let scans = 0;
    await page.route('**/api/match?stream=1', (r) => {
      scans++;
      return r.fulfill({ status: 409, json: NONE });
    });
    await page.goto('/dashboard');
    const live = page.getByRole('dialog', { name: 'SCAN://LIVE' });
    await expect(live.getByRole('heading', { name: 'Add your free key to use this' })).toBeVisible();
    await expect(live.getByRole('link', { name: /GET A GEMINI KEY/ })).toHaveAttribute(
      'href',
      'https://aistudio.google.com/apikey',
    );
    await expect(live.getByRole('link', { name: /GET A GROQ KEY/ })).toHaveAttribute(
      'href',
      'https://console.groq.com/keys',
    );
    await expect(live.getByRole('link', { name: 'OPEN AI KEYS' })).toHaveAttribute('href', '/settings#ai-keys');
    // One panel, not a second dialog over it, and no scan behind it.
    await expect(page.getByRole('dialog')).toHaveCount(1);
    expect(scans).toBe(1);
    expect(
      await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth),
    ).toBe(0);
  });

test('a key at its limit is said in one sentence', async ({ page }) => {
  await page.route('**/api/dashboard**', (r) => r.fulfill({ json: emptyFeed }));
  await page.route('**/api/match?stream=1', (r) =>
    r.fulfill({
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ stage: 'error', error: LIMIT, code: 'key_failed', status: 429 }) + '\n',
    }),
  );
  await page.goto('/dashboard');
  const live = page.getByRole('dialog', { name: 'SCAN://LIVE' });
  await expect(live.getByRole('region', { name: 'AI key' })).toContainText(LIMIT);
  await expect(live).not.toContainText(/googleapis|RESOURCE_EXHAUSTED|\{"/);
});

test('a Yes in Recon without a key opens the panel over the page', async ({ page }) => {
  await page.route('**/api/scout/inbox**', (r) =>
    r.request().method() === 'PATCH'
      ? r.fulfill({
          headers: { 'x-radar-key': 'no_key' },
          json: { ok: true, state: 'failed', error: NONE.error },
        })
      : r.fulfill({ json: world['/api/scout/inbox'] }),
  );
  await page.goto('/recon');
  await page.locator('.rc-act[data-kind="yes"]').first().click();
  const dialog = page.getByRole('dialog', { name: 'AI://KEY' });
  await expect(dialog.getByRole('heading', { name: 'Add your free key to use this' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Escape closes a dialog from the moment it is there', async ({ page }) => {
  await page.route('**/api/scout/inbox**', (r) =>
    r.fulfill(
      r.request().method() === 'PATCH'
        ? { headers: { 'x-radar-key': 'no_key' }, json: { ok: true, state: 'failed', error: NONE.error } }
        : { json: world['/api/scout/inbox'] },
    ),
  );
  await page.goto('/recon');
  // Escape in the same breath as the dialog enters the page, before the browser has drawn it.
  await page.evaluate(() => {
    const w = window as unknown as { early?: boolean };
    new MutationObserver((_, watch) => {
      if (!document.querySelector('[role="dialog"][aria-label="AI://KEY"]')) return;
      watch.disconnect();
      w.early = true;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('.rc-act[data-kind="yes"]').first().click();
  await page.waitForFunction(() => (window as unknown as { early?: boolean }).early);
  await expect(page.getByRole('dialog', { name: 'AI://KEY' })).toHaveCount(0);
});

test('a dashboard that does not load says so and starts no scan', async ({ page }) => {
  let scans = 0;
  await page.route('**/api/dashboard**', (r) => r.fulfill({ status: 500, json: { error: 'down' } }));
  await page.route('**/api/match?stream=1', (r) => {
    scans++;
    return r.fulfill({ status: 409, json: NONE });
  });
  await page.goto('/dashboard');
  await expect(page.getByText('Could not load your matches.')).toBeVisible();
  // Time for a scan to begin, had one been started.
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog', { name: 'SCAN://LIVE' })).toHaveCount(0);
  expect(scans).toBe(0);
});
