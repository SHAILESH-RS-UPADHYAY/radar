// Settings > Open questions on a made-up API that remembers: the list, an answer saved through the learn route, a
// dropped question, a phone, and no panel before migration 051. Every question and answer here is invented.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { world } from './world';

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

const question = (key: string, text: string, over: object = {}) => ({
  ...{ key, hash: '', question: text, type: 'text', options: null, required: false, asked: 1, companies: ['Acme'] },
  lastAskedAt: '2026-12-22T10:00:00Z',
  ...over,
});
const three = () => [
  question('which city do you live in', 'Which city do you live in?', {
    required: true,
    asked: 4,
    companies: ['Acme', 'Borealis', 'Cobalt', 'Dune'],
  }),
  question('do you have a driving licence', 'Do you have a driving licence?', {
    hash: '0123456789abcdef',
    type: 'select',
    options: ['Yes', 'No'],
    asked: 2,
  }),
  question('describe the largest system you have run', 'Describe the largest system you have run', {
    type: 'textarea',
  }),
];

/** Opens Settings with these questions open. `calls` is every change the page sent. */
async function open(page: Page, questions: object[] | null, { refuse = false } = {}) {
  const calls: unknown[] = [];
  let kept = 0;
  await page.route(/\/api\/settings\/questions(\?.*)?$/, (route) => {
    const q = route.request();
    if (q.method() === 'GET')
      return route.fulfill({ json: questions ? { available: true, questions } : { available: false } });
    const at = new URL(q.url()).searchParams;
    calls.push({ dropped: at.get('key'), hash: at.get('hash') });
    return route.fulfill(refuse ? { status: 500, json: { error: 'no' } } : { json: { ok: true } });
  });
  await page.route('**/api/settings/learn', (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill(refuse ? { status: 500, json: { error: 'no' } } : { json: { learned: ++kept } });
  });
  const broken: string[] = [];
  page.on('pageerror', (e) => broken.push(e.message));
  page.on('console', (m) => /hydrat|React error/i.test(m.text()) && broken.push(m.text()));
  await page.goto('/settings#open-questions');
  return { panel: page.locator('#open-questions'), calls, broken };
}

test('lists what forms left to you, and one answer takes a question off the list', async ({ page }) => {
  const { panel, calls, broken } = await open(page, three());
  await expect(panel).toBeInViewport();
  await expect(panel).toContainText('3 WAITING');
  const rows = panel.getByRole('form');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('ASKED ON 4 FORMS · ACME, BOREALIS, COBALT +1 · REQUIRED');
  await expect(rows.nth(2)).toContainText('ASKED ON 1 FORM · ACME');

  // Nothing to save yet: the button waits for an answer.
  const city = panel.getByRole('form', { name: 'Which city do you live in?' });
  await expect(city.getByRole('button', { name: 'SAVE' })).toBeDisabled();
  await city.getByLabel('Which city do you live in?').fill('  Pune  ');
  await city.getByLabel('Which city do you live in?').press('Enter');
  await expect(page.getByText('Saved. Later forms that ask this get your answer.')).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(panel).toContainText('2 WAITING');

  // A list question offers the form's own choices, and they go along with the answer.
  const licence = panel.getByRole('form', { name: 'Do you have a driving licence?' });
  await licence.getByLabel('Do you have a driving licence?').selectOption('No');
  await licence.getByRole('button', { name: 'SAVE' }).click();
  await expect(rows).toHaveCount(1);

  await panel.getByRole('button', { name: 'DROP' }).click();
  await expect(panel).toContainText('Nothing is waiting.');
  await expect(panel).toContainText('0 WAITING');
  await expect
    .poll(() => calls)
    .toEqual([
      { question: 'Which city do you live in?', answer: 'Pune', type: 'text', hash: '' },
      {
        question: 'Do you have a driving licence?',
        answer: 'No',
        type: 'select',
        options: ['Yes', 'No'],
        hash: '0123456789abcdef',
      },
      { dropped: 'describe the largest system you have run', hash: '' },
    ]);
  expect(broken).toEqual([]);
});

test('an answer the server did not keep stays in its box, and the question stays on the list', async ({ page }) => {
  const { panel } = await open(page, three(), { refuse: true });
  const city = panel.getByRole('form', { name: 'Which city do you live in?' });
  await city.getByLabel('Which city do you live in?').fill('Pune');
  await city.getByRole('button', { name: 'SAVE' }).click();
  await expect(page.getByText('Could not save it. Try again.')).toBeVisible();
  await expect(city.getByLabel('Which city do you live in?')).toHaveValue('Pune');
  await expect(city.getByRole('button', { name: 'SAVE' })).toBeEnabled();
  await panel.getByRole('form').nth(2).getByRole('button', { name: 'DROP' }).click();
  await expect(page.getByText('Could not drop it. Try again.')).toBeVisible();
  await expect(panel.getByRole('form')).toHaveCount(3);
});

test('on a phone everything fits and can be pressed', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { panel } = await open(page, three());
  await expect(panel.getByRole('form')).toHaveCount(3);
  expect(
    await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth),
  ).toBe(0);
  const small = await panel
    .locator('button:visible, select:visible, input:visible, textarea:visible')
    .evaluateAll((all) =>
      all
        .map((el) => ({ name: el.textContent || el.id, ...el.getBoundingClientRect().toJSON() }))
        // A box of 40 px can measure 39.99997.
        .filter((b) => b.width < 39.9 || b.height < 39.9 || b.right > innerWidth + 0.1),
    );
  expect(small).toEqual([]);
  await info.attach('questions-360', { body: await panel.screenshot(), contentType: 'image/png' });
});

test('before migration 051 there is no panel', async ({ page }) => {
  await open(page, null);
  await expect(page.locator('#identity')).toBeVisible();
  await expect(page.locator('#open-questions')).toHaveCount(0);
});

test.describe('NEEDS YOU on the dashboard', () => {
  const parked = {
    ...{ id: 'q1', match_id: 'm1', rank: 1, status: 'needs_you', reason: 'a required question is empty' },
    ...{ form_url: null, ats_provider: null, tailored_id: null, started_at: null, finished_at: null },
    match_scores: {
      score: 88,
      jobs: { title: 'AI Engineer', employer: null, location: 'Pune', apply_url: '', companies: { name: 'Acme' } },
    },
  };
  test.use({
    api: {
      '/api/settings': { profile, dreamCompanies: [], recon: null },
      // With jobs: an empty feed starts a scan by itself, over whatever is open.
      '/api/dashboard': world['/api/dashboard'],
      '/api/autopilot': { parked: [parked] },
      '/api/settings/questions': { available: true, questions: three() },
    },
  });

  test('says how many questions are open and leads to them, on a phone too', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/dashboard');
    // A phone keeps NEEDS YOU behind a chip, so the first job card is on the first screen.
    await page.getByRole('button', { name: /NEEDS YOU · 1/ }).click();
    const link = page.getByRole('link', { name: /3 OPEN QUESTIONS FROM YOUR FORMS/ });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/settings#open-questions');
    const box = (await link.boundingBox())!;
    // A box of 40 px can measure 39.99994.
    expect(box.height).toBeGreaterThanOrEqual(39.9);
    expect(box.x + box.width).toBeLessThanOrEqual(360.1);
    await link.click();
    await expect(page.locator('#open-questions')).toBeInViewport();
  });

  test('says nothing when no question is open', async ({ page }) => {
    await page.route('**/api/settings/questions', (route) => route.fulfill({ json: { available: false } }));
    await page.goto('/dashboard');
    await expect(page.getByText('a required question is empty')).toBeVisible();
    await expect(page.getByRole('link', { name: /OPEN QUESTION/ })).toHaveCount(0);
  });
});
