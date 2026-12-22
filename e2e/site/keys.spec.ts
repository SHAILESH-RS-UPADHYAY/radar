// Settings > AI keys on a made-up API that remembers: adding a key, the order, the model, the switch, the pins and
// deleting. The keys are invented and nothing leaves the page: the check itself is tested in src/lib/ai/keys.test.ts.
import type { Page } from '@playwright/test';
import type { SavedKey } from '../../src/lib/ai/providers';
import { expect, test } from './base';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const row = (id: string, provider: SavedKey['provider'], over: Partial<SavedKey> = {}): SavedKey => ({
  id,
  provider,
  label: null,
  base_url: null,
  model: null,
  enabled: true,
  pin_tailor: false,
  pin_quick: false,
  last4: 'x7Qa',
  last_used_at: null,
  last_error: null,
  last_error_at: null,
  ...over,
});
const three = () => [
  row('k1', 'groq', { last4: 'aaa1', last_used_at: ago(2) }),
  row('k2', 'gemini', {
    last4: 'aaa2',
    last_error: "Google Gemini's limit for this key is used up for now.",
    last_error_at: ago(9),
  }),
  row('k3', 'custom', { last4: 'aaa3', label: 'Home server', base_url: 'https://llm.example.com/v1', model: 'qwen3' }),
];

const profile = {
  posting_max_age_days: 14,
  max_exp_years: 2,
  max_exp_ready: true,
  full_name: 'Asha Rao',
  location: 'Pune',
  is_fresher: false,
  experience_years: 1,
  skills: ['Python', 'React'],
  target_roles: ['AI Engineer'],
  has_resume: true,
  resume_skills: [],
  resume_audit: null,
  vault_min_score: 80,
  auto_vault: true,
  auto_overclock: false,
  overclock_daily_cap: 10,
  last_matched_at: null,
  portfolio: null,
  application_kit: null,
};
test.use({ api: { '/api/settings': { profile, dreamCompanies: [], recon: null } } });

/** Opens Settings with these keys saved. `calls` is every change the page sent. */
async function open(page: Page, keys: SavedKey[], { full = true, refuse = '' } = {}) {
  const calls: unknown[] = [];
  const broken: string[] = [];
  page.on('pageerror', (e) => broken.push(e.message));
  page.on('console', (m) => /hydrat|React error/i.test(m.text()) && broken.push(m.text()));
  await page.route('**/api/settings/ai-keys/models**', (r) =>
    r.fulfill({ json: { models: ['openrouter/free', 'llama-4-scout', 'openai/gpt-oss-20b'] } }),
  );
  await page.route(/\/api\/settings\/ai-keys(\?.*)?$/, async (route) => {
    const q = route.request();
    if (q.method() === 'GET') return route.fulfill({ json: { available: true, full, shared: true, keys } });
    const body = q.postDataJSON();
    calls.push(q.method() === 'DELETE' ? { deleted: new URL(q.url()).searchParams.get('id') } : body);
    if (refuse) return route.fulfill({ status: 500, json: { error: refuse } });
    if (q.method() === 'POST') {
      if (body.key.includes('wrong'))
        return route.fulfill({ status: 400, json: { error: 'Groq did not accept this key.' } });
      keys = [...keys, row('new', body.provider, { ...body, key: undefined, last4: body.key.slice(-4) })];
      return route.fulfill({ json: { ok: true, id: 'new', last4: body.key.slice(-4) } });
    }
    if (q.method() === 'DELETE') keys = keys.filter((k) => !q.url().endsWith(k.id));
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/settings#ai-keys');
  const panel = page.locator('#ai-keys');
  await expect(panel).toBeInViewport();
  const names = () =>
    panel.locator('ol > li').evaluateAll((all) => all.map((li) => li.textContent!.match(/aaa\d/)![0]));
  return { panel, calls, names, broken };
}

test('a key is checked before it is saved, and is never shown again', async ({ page }) => {
  const { panel, calls, broken } = await open(page, []);
  await expect(panel).toContainText('Your first key goes here');
  await panel.getByRole('button', { name: 'Groq' }).click();
  const form = panel.getByRole('form', { name: 'Add a key for Groq' });
  await expect(form).toBeFocused();
  await expect(form.getByRole('link', { name: 'Get a free key' })).toHaveAttribute(
    'href',
    'https://console.groq.com/keys',
  );
  await form.getByLabel('YOUR GROQ KEY').fill('gsk_wrong_00000000000000');
  await form.getByRole('button', { name: 'CHECK AND SAVE' }).click();
  await expect(form.getByRole('alert')).toHaveText('Groq did not accept this key.');
  await expect(panel.locator('ol > li')).toHaveCount(0);

  await form.getByLabel('YOUR GROQ KEY').fill('gsk_right_0000000000Qk9Z');
  await form.getByLabel('YOUR GROQ KEY').press('Enter');
  const card = panel.locator('ol > li');
  await expect(card).toContainText('Groq');
  await expect(card).toContainText('••••Qk9Z');
  await expect(card).toBeFocused();
  await expect(form).toHaveCount(0);
  expect(calls).toEqual([
    { provider: 'groq', key: 'gsk_wrong_00000000000000' },
    { provider: 'groq', key: 'gsk_right_0000000000Qk9Z' },
  ]);
  expect(await page.content()).not.toContain('gsk_right');
  expect(broken).toEqual([]);
});

test('a server of your own is saved with its name, address and model', async ({ page }) => {
  const { panel, calls } = await open(page, three().slice(0, 1));
  await panel.getByRole('button', { name: 'Your own server' }).click();
  await panel.getByLabel('NAME').fill('Lab box');
  await panel.getByLabel('ADDRESS').fill('https://llm.example.org/v1');
  await panel.getByLabel('MODEL').fill('qwen3-32b');
  await panel.getByLabel('KEY', { exact: true }).fill('local-key-9f3c');
  await panel.getByRole('button', { name: 'CHECK AND SAVE' }).click();
  const card = panel.locator('ol > li').nth(1);
  await expect(card).toContainText('Lab box');
  await expect(card).toContainText('qwen3-32b');
  expect(calls).toEqual([
    {
      provider: 'custom',
      label: 'Lab box',
      baseUrl: 'https://llm.example.org/v1',
      model: 'qwen3-32b',
      key: 'local-key-9f3c',
    },
  ]);
});

test('the order changes with the buttons, the keyboard and by dragging', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { panel, calls, names } = await open(page, three());
  expect(await names()).toEqual(['aaa1', 'aaa2', 'aaa3']);
  const down = panel.getByRole('button', { name: 'Move the Groq key ending in aaa1 down' });
  await down.focus();
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['aaa2', 'aaa1', 'aaa3']);
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['aaa2', 'aaa3', 'aaa1']);
  // At the end of the list the button has nothing left to do, and the focus is still on it.
  await expect(down).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('status').filter({ hasText: 'number 3' })).toHaveText('Groq is now number 3.');
  expect(calls).toEqual([{ order: ['k2', 'k1', 'k3'] }, { order: ['k2', 'k3', 'k1'] }]);

  await page.waitForTimeout(500); // the cards have settled
  const grip = panel.locator('ol > li').first().getByTitle('Drag to change the order');
  const last = (await panel.locator('ol > li').last().boundingBox())!;
  const from = (await grip.boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, last.y + last.height, { steps: 25 });
  await page.mouse.up();
  await expect.poll(names).toEqual(['aaa3', 'aaa1', 'aaa2']);
  await expect.poll(() => calls.length).toBe(3); // saved once, when it was let go
  expect(calls[2]).toEqual({ order: ['k3', 'k1', 'k2'] });
});

test('each key has its switch, its model and a delete that asks first', async ({ page }) => {
  const { panel, calls, names, broken } = await open(page, three());
  // Off: it loses its number and RADAR's own AI moves up.
  await panel.getByRole('switch', { name: 'Use the Groq key ending in aaa1' }).click();
  await expect(panel.locator('ol > li').first()).toContainText('Off. RADAR skips it.');
  await expect(panel.getByText('3', { exact: true })).toBeVisible();

  await panel.getByRole('button', { name: /^Model of the Google Gemini key/ }).click();
  const dialog = page.getByRole('dialog', { name: 'MODEL · GOOGLE GEMINI' });
  await expect(dialog.getByRole('button', { name: /^Let RADAR choose/ })).toHaveAttribute('aria-current', 'true');
  await dialog.getByRole('button', { name: 'llama-4-scout' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.locator('ol > li').nth(1)).toContainText('llama-4-scout');
  await expect(panel.locator('ol > li').nth(1)).not.toContainText('Last error');

  await panel.getByRole('button', { name: /^Model of the Home server key/ }).click();
  await page.getByLabel('Search, or type a model name').fill('my-own-model');
  await page.keyboard.press('Enter');
  await expect(panel.locator('ol > li').nth(2)).toContainText('my-own-model');

  await panel.getByLabel('First for resumes and cover letters').selectOption({ label: 'Home server ••••aaa3' });

  const bin = panel.getByRole('button', { name: 'Delete the Google Gemini key ending in aaa2' });
  await bin.click();
  await expect(panel.getByRole('button', { name: 'Keep' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(bin).toBeFocused();
  await bin.click();
  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(names).toEqual(['aaa1', 'aaa3']);
  await expect(page.getByText('Google Gemini key deleted.')).toBeVisible();
  expect(calls).toEqual([
    { id: 'k1', enabled: false },
    { id: 'k2', model: 'llama-4-scout' },
    { id: 'k3', model: 'my-own-model' },
    { pin: 'tailor', id: 'k3' },
    { deleted: 'k2' },
  ]);
  expect(broken).toEqual([]);
});

test('a change the server refuses is taken back', async ({ page }) => {
  const { panel } = await open(page, three(), { refuse: 'Something went wrong. Try again.' });
  const groq = panel.getByRole('switch', { name: 'Use the Groq key ending in aaa1' });
  await groq.click();
  await expect(page.getByText('Something went wrong. Try again.')).toBeVisible();
  await expect(groq).toHaveAttribute('aria-checked', 'true');
});

test('on a phone everything fits and can be pressed', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { panel } = await open(page, three());
  const check = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    const small = await panel
      .locator('button:visible, a:visible, select:visible')
      .evaluateAll((all) =>
        all
          .map((el) => ({ name: el.textContent || el.ariaLabel, ...el.getBoundingClientRect().toJSON() }))
          .filter((b) => b.width < 40 || b.height < 40 || b.right > innerWidth),
      );
    expect(small).toEqual([]);
  };
  await check();
  await info.attach('keys-360', { body: await panel.screenshot(), contentType: 'image/png' });
  await panel.getByRole('button', { name: 'Your own server' }).click();
  await check();
});

test('before migration 048 it is one Gemini and one Anthropic key, as it was', async ({ page }) => {
  const { panel, calls } = await open(page, [row('gemini', 'gemini', { last4: 'aaa1' })], { full: false });
  await expect(panel.getByRole('region', { name: 'Add a key' }).getByRole('button')).toHaveText([
    /Google Gemini/,
    /Anthropic Claude/,
  ]);
  await expect(panel.getByRole('switch')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /^(Move|Model)/ })).toHaveCount(0);
  await panel.getByRole('button', { name: /^Delete the/ }).click();
  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(panel.locator('ol > li')).toHaveCount(0);
  expect(calls).toEqual([{ deleted: 'gemini' }]);
});

test('without the byo_keys flag there is no panel', async ({ page }) => {
  await page.route('**/api/settings/ai-keys', (r) => r.fulfill({ json: { available: false } }));
  await page.goto('/settings');
  await expect(page.locator('#identity')).toBeVisible();
  await expect(page.locator('#ai-keys')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'AI_KEYS' })).toHaveCount(0);
});
