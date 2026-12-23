// A Yes in Recon, on a made-up API whose worker moves the queue: the card goes to Tailoring… at once and becomes ready
// for HACK, a failed one says why and can be tried again, and several wait their turn. In both looks and on a phone.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { mockExtension } from './extension';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const job = (n: number, title: string, employer: string, score: number) => ({
  id: id(n),
  status: 'new',
  coverage: 80,
  flags: [],
  saved_searches: { name: 'AI roles' },
  match_id: id(n),
  created_at: '2026-12-22T10:00:00Z',
  out: null,
  match_scores: {
    score,
    missing_skills: ['Kubernetes'],
    jobs: {
      ...{ title, employer, location: 'Bengaluru, India', work_type: 'remote', salary_min: null, salary_max: null },
      ...{ experience_required: '0-2', posted_at: '2026-12-21T10:00:00Z', companies: { name: employer } },
    },
  },
});
type Card = ReturnType<typeof job> & Record<string, unknown>;

test.use({
  api: {
    '/api/scout/searches': { available: true, searches: [] },
    ...Object.fromEntries(
      [1, 2, 3, 4, 5].map((n) => [
        '/api/match/' + id(n),
        {
          ...{ have: ['Python', 'FastAPI', 'RAG'], missing: ['Kubernetes'], postedAt: null, ai: true },
          summary: 'You build and run the services behind our document search.',
        },
      ]),
    ),
  },
});

/** The inbox. `move` is the worker: it changes a yes card between two looks of the page. */
async function recon(page: Page) {
  let items: Card[] = [
    job(1, 'AI Engineer', 'Alder Labs', 94),
    job(2, 'Machine Learning Engineer', 'Birch Health', 91),
    job(3, 'Backend Engineer, Search', 'Cedar Robotics', 88),
    job(4, 'Python Developer', 'Dogwood', 84),
    job(5, 'LLM Engineer', 'Elm Street Software', 82),
  ];
  let yes: Card[] = [];
  const calls: { id: string; status: string }[] = [];
  await page.route('**/api/scout/inbox**', (route) => {
    const q = route.request();
    if (q.method() === 'GET')
      return route.fulfill({ json: { available: true, items: q.url().includes('yes=1') ? undefined : items, yes } });
    const body = q.postDataJSON();
    calls.push(body);
    const card = [...items, ...yes].find((i) => i.id === body.id)!;
    items = items.filter((i) => i !== card);
    yes = yes.filter((i) => i !== card);
    if (body.status !== 'yes') return route.fulfill({ json: { ok: true } });
    const queued = { tailor_state: 'queued', tailor_at: new Date().toISOString(), tailor_tries: 0, tailor_error: null };
    card.match_scores.jobs = Object.assign(card.match_scores.jobs, { form_url: 'https://jobs.example.com/' + card.id });
    yes = [{ ...card, ...queued, status: 'yes' }, ...yes];
    return route.fulfill({ json: { ok: true, state: 'queued' } });
  });
  const { launched } = await mockExtension(page);
  const move = (n: number, change: Record<string, unknown>) =>
    (yes = yes.map((i) => (i.id === id(n) ? { ...i, ...change } : i)));
  /** You applied to it: it is on no list any more. */
  const gone = (n: number) => (yes = yes.filter((i) => i.id !== id(n)));
  return { calls, move, gone, launched };
}
const chosen = (page: Page) => page.locator('.rc-yes li');
const press = (page: Page, name: RegExp) => page.locator('.rc-actions').getByRole('button', { name }).click();
const YES = /LOCK ON|Accept mission/;

for (const [look, width] of [
  ['night', 1366],
  ['night', 360],
  ['dossier', 1366],
  ['dossier', 360],
] as const)
  test(`a yes goes from tailoring to ready to apply: ${look}, ${width} px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 360 ? 780 : 900 });
    const { calls, move, launched } = await recon(page);
    const shot = async (name: string) =>
      info.attach(name, {
        body: await page.screenshot({
          path: process.env.SHOTS && `${process.env.SHOTS}-${look}-${width}-${name}.png`,
        }),
        contentType: 'image/png',
      });
    await page.goto('/recon');
    if (look === 'dossier')
      await page
        .getByRole('button', { name: /Dossier/ })
        .first()
        .click();
    const open = async (n: number) => width === 360 && page.locator('.rc-row').nth(n).click();
    await expect(page.locator('.rc-row')).toHaveCount(5);
    await open(0);
    await press(page, YES);
    // At once, before the worker has done anything: the card is in its own list and the next job is up.
    await expect(chosen(page)).toHaveCount(1);
    await expect(chosen(page).first()).toContainText(/Tailoring…/i);
    await expect(chosen(page).first()).toContainText('AI Engineer');
    await expect.poll(() => calls).toEqual([{ id: id(1), status: 'yes' }]);
    move(1, { tailor_state: 'running', tailor_tries: 1 });
    await expect(chosen(page).first()).toHaveAttribute('data-stage', 'running', { timeout: 8000 });
    await page.waitForTimeout(500);
    await shot('tailoring');

    move(1, { tailor_state: 'ready' });
    const told = page.getByRole('status').filter({ hasText: 'Ready to apply: AI Engineer at Alder Labs.' }).last();
    await expect(told).toBeVisible({ timeout: 8000 });
    await expect(chosen(page).first()).toContainText(/Ready to apply/i);
    expect(
      await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth),
    ).toBe(0);
    await page.waitForTimeout(400);
    await shot('ready');
    // From the toast, or on a phone, where the open job lies over it, from the card.
    if (width === 360) await page.getByRole('button', { name: 'Back to the list' }).click();
    if (width === 360) await shot('list');
    await (width === 360 ? chosen(page) : told).getByRole('button', { name: /HACK/ }).last().click();
    await expect.poll(launched).toEqual([{ matchId: id(1), url: 'https://jobs.example.com/' + id(1) }]);
  });

test('several in a row wait their turn, and a failed one says why and can be tried again', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { calls, move } = await recon(page);
  await page.goto('/recon');
  await expect(page.locator('.rc-row')).toHaveCount(5);
  // The keys, without waiting for anything between them, once the page has the first job up.
  await expect(page.getByText('FastAPI')).toBeVisible();
  for (let n = 0; n < 4; n++) await page.keyboard.press('y');
  await expect.poll(() => calls.map((c) => c.id)).toEqual([1, 2, 3, 4].map(id));
  await expect(chosen(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'SHOW ALL' }).click();
  await expect(chosen(page)).toHaveCount(4);

  const two = chosen(page).filter({ hasText: 'Birch Health' });
  move(2, { tailor_tries: 1, tailor_error: "Groq's limit for this key is used up for now." });
  await two.locator('.rc-row').click();
  const told = page.locator('.rc-chosen');
  await expect(told).toContainText("Groq's limit for this key is used up for now. RADAR tries again by itself.", {
    timeout: 8000,
  });
  move(2, { tailor_state: 'failed', tailor_tries: 4 });
  await expect(told).toContainText('The job is safe in your Vault.', { timeout: 8000 });
  await expect(page.getByRole('alert').filter({ hasText: 'Not tailored: Machine Learning Engineer' })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-failed.png` });
  await press(page, /TRY AGAIN/);
  await expect(two).toHaveAttribute('data-stage', 'queued');
  // The button is gone: the keyboard goes on from the job, and not from the top of the page.
  await expect(page.locator('#rc-title')).toBeFocused();
  await expect.poll(() => calls.at(-1)).toEqual({ id: id(2), status: 'yes' });
  // Off the list it can go too, and stays in the Vault.
  move(2, { tailor_state: 'failed' });
  await press(page, /CLEAR/);
  await expect(two).toHaveCount(0);
  await expect(page.locator('#rc-title')).toBeFocused();
  expect(calls.at(-1)).toEqual({ id: id(2), status: 'off' });
});

test('a Y held down decides on one job', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { calls } = await recon(page);
  await page.goto('/recon');
  await expect(page.getByText('FastAPI')).toBeVisible();
  // Down again without a release in between is what a held key sends.
  for (let n = 0; n < 5; n++) await page.keyboard.down('y');
  await page.keyboard.up('y');
  await page.keyboard.press('n');
  await expect
    .poll(() => calls)
    .toEqual([
      { id: id(1), status: 'yes' },
      { id: id(2), status: 'no' },
    ]);
});

test('a job without its letter says so, a HACK the server refuses opens no tab, and one sent elsewhere leaves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { move, gone, launched } = await recon(page);
  await page.route('**/api/apply/prepare', (route) =>
    route.fulfill({
      status: 409,
      json: { error: 'Already applied to Alder · AI Engineer. RADAR will not send it twice.' },
    }),
  );
  await page.goto('/recon');
  await expect(page.getByText('FastAPI')).toBeVisible();
  await page.keyboard.press('y');
  await expect(chosen(page)).toHaveCount(1);
  move(1, { tailor_state: 'ready', tailor_error: 'The cover letter could not be written this time' });
  await expect(chosen(page).first()).toHaveAttribute('data-stage', 'ready', { timeout: 8000 });
  await chosen(page).locator('.rc-row').click();
  const told = page.locator('.rc-chosen');
  await expect(told).toContainText(
    'Your tailored resume is in the Vault. The cover letter could not be written this time. HACK opens the form in a new tab and fills it, with a letter if it asks for one.',
  );
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-no-letter.png` });
  await press(page, /HACK/);
  await expect(told).toContainText('Not opened. Already applied to Alder · AI Engineer. RADAR will not send it twice.');
  expect(await launched()).toEqual([]);
  // Another RADAR tab logs the application and says that something changed (tellOtherTabs in use-hack.ts).
  gone(1);
  await page.evaluate(() => new BroadcastChannel('radar:matches').postMessage('changed'));
  await expect(chosen(page)).toHaveCount(0);
});
