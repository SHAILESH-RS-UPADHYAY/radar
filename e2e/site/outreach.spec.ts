// The Outreach page: what was sent and to whom, the filters, a status changed in place, an import with its preview,
// and the notice when the same act is logged again. Its API here remembers what the page sends it.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { outreach, outreachStats, world } from './world';

test.use({ api: world });

type Row = Record<string, unknown>;
/** Answers /api/outreach from the invented log. Returns every write, in order. */
async function mockLog(page: Page, { extra = 0 } = {}) {
  let rows: Row[] = [
    ...outreach,
    ...Array.from({ length: extra }, (_, i) => ({ ...outreach[2], id: 'more-' + i, company: 'Company ' + i })),
  ];
  const writes: { method: string; path: string; body: Row }[] = [];
  await page.route(/\/api\/outreach(\/|\?|$)/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/outreach', '');
    if (req.method() === 'GET') {
      if (path === '/export')
        return route.fulfill({ contentType: 'text/csv', body: 'kind,status\nlinkedin_dm,sent\n' });
      const p = url.searchParams;
      const among = (name: string, value: unknown) => !p.get(name) || p.get(name)!.split(',').includes(String(value));
      const q = (p.get('q') ?? '').toLowerCase();
      const hits = rows.filter(
        (r) =>
          among('kind', r.kind) &&
          among('status', r.status) &&
          (!q || `${r.person_name} ${r.company} ${r.job_title}`.toLowerCase().includes(q)) &&
          (!p.get('due') || r.followup_due),
      );
      const from = Number(p.get('offset') ?? 0);
      const entries = hits.slice(from, from + Number(p.get('limit') ?? 50));
      return route.fulfill({
        json: { ready: true, entries, total: hits.length, ...(p.get('stats') && { stats: outreachStats }) },
      });
    }
    const body = (req.postDataJSON() ?? {}) as Row;
    writes.push({ method: req.method(), path, body });
    if (path === '/import') {
      const results = (body.entries as Row[]).map((e) =>
        rows.some((r) => r.person_name === e.person_name) ? 'exists' : 'created',
      );
      const count = (what: string) => results.filter((r) => r === what).length;
      return route.fulfill({ json: { created: count('created'), merged: count('exists'), results } });
    }
    if (req.method() === 'PATCH') {
      rows = rows.map((r) => (r.id === path.slice(1) ? { ...r, ...body } : r));
      return route.fulfill({ json: { entry: rows.find((r) => r.id === path.slice(1)) } });
    }
    const old = rows.find((r) => r.kind === body.kind && r.person_name === body.person_name);
    if (old) return route.fulfill({ json: { entry: old, created: false } });
    const entry = { ...outreach[0], followup_due: null, ...body, id: 'new' };
    rows = [entry, ...rows];
    return route.fulfill({ status: 201, json: { entry, created: true } });
  });
  return writes;
}
const log = (page: Page) => page.getByRole('list', { name: 'Outreach log' });
const open = async (page: Page, width = 1366, height = 768) => {
  await page.setViewportSize({ width, height });
  await page.goto('/outreach');
  await expect(log(page).getByRole('listitem').first()).toBeVisible();
};

test('the tab opens from the screen’s edge, with its counters and what is due', async ({ page }) => {
  await mockLog(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/dashboard');
  await page.getByRole('link', { name: /^UPLINK/ }).click();
  await expect(page).toHaveURL(/\/outreach$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('UPLINK');
  await expect(page.getByRole('row', { name: 'DMs 2 9 64' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Careers applies 0 2 19' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Everything 3 21 148' })).toBeVisible();
  await expect(page.getByText('3 DAYS LATE')).toBeVisible();
  await expect(log(page).getByRole('listitem')).toHaveCount(7);
  await expect(page.getByText('7 of 7', { exact: true })).toBeVisible();

  const job = log(page).getByRole('link', { name: 'Job page: Backend Engineer, Search' });
  await expect(job).toHaveAttribute('target', '_blank');
  await expect(job).toHaveAttribute('rel', /noreferrer/);
  // A stored address that is not a web address is no link.
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
});

test('the rail holds every section on the shortest screen that has the deck', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  await page.goto('/dashboard');
  await page.locator('.nav-root').evaluate((el) => el.setAttribute('data-deck', 'rail'));
  const last = (await page.locator('.deck').getByRole('link', { name: 'ZERO-DAY' }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(600);
});

test('filters narrow the list, show as chips and clear', async ({ page }) => {
  await mockLog(page);
  await open(page);
  await page.getByLabel('Filter by kind').selectOption('careers_apply');
  await expect(log(page).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByText('2 of 2 that match')).toBeVisible();
  await page.getByLabel('Filter by status').selectOption('rejected');
  await expect(log(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove the filter CAREERS APPLY' }).click();
  await expect(page.getByRole('button', { name: 'Remove the filter REJECTED' })).toBeVisible();
  await page.getByRole('button', { name: 'CLEAR', exact: true }).click();
  await expect(log(page).getByRole('listitem')).toHaveCount(7);
  await page.getByLabel('Search the log').fill('dogwood');
  await expect(log(page).getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Search the log').fill('nobody');
  await expect(page.getByText('No row matches.')).toBeVisible();
});

test('a long log says how much of it is shown, and loads the rest', async ({ page }) => {
  await mockLog(page, { extra: 60 });
  await open(page);
  await expect(page.getByText('50 of 67', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'LOAD MORE' }).click();
  await expect(page.getByText('67 of 67', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'LOAD MORE' })).toHaveCount(0);
});

test('a status changes in the row, and the details save only what changed', async ({ page }) => {
  const writes = await mockLog(page);
  await open(page);
  await log(page).getByLabel('Status of Cedar Robotics').selectOption('interview');
  await expect
    .poll(() => writes)
    .toEqual([{ method: 'PATCH', path: '/' + outreach[2].id, body: { status: 'interview' } }]);
  await expect(log(page).getByLabel('Status of Cedar Robotics')).toHaveValue('interview');

  await log(page).getByRole('button', { name: 'Open Dogwood, YC apply' }).click();
  await page.getByLabel('NOTES').fill('Call on Monday');
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(writes[1]).toEqual({ method: 'PATCH', path: '/' + outreach[3].id, body: { notes: 'Call on Monday' } });
});

test('a refused status goes back to what it was, and says why', async ({ page }) => {
  await mockLog(page);
  await page.route('**/api/outreach/0*', (r) =>
    r.fulfill({ status: 409, json: { error: 'Another row already holds this one.' } }),
  );
  await open(page);
  await log(page).getByLabel('Status of Cedar Robotics').selectOption('interview');
  await expect(page.getByRole('alert').getByText('Another row already holds this one.')).toBeVisible();
  await expect(log(page).getByLabel('Status of Cedar Robotics')).toHaveValue('applied');
});

test('a follow-up that is done is logged and leaves the list', async ({ page }) => {
  const writes = await mockLog(page);
  await open(page);
  await page.getByRole('button', { name: 'DONE: Asha Menon' }).click();
  await expect(page.getByText('3 DAYS LATE')).toBeHidden();
  expect(writes.map((w) => [w.method, w.body.kind ?? w.body.followup_due])).toEqual([
    ['POST', 'followup'],
    ['PATCH', null],
  ]);
  await page.getByRole('button', { name: '+3 DAYS: Alder Labs' }).click();
  await expect.poll(() => writes[2]?.body.followup_due).toMatch(/^\d{4}-\d\d-\d\d$/);
});

test('logging the same act again shows the row that is there', async ({ page }) => {
  await mockLog(page);
  await open(page);
  await page.getByRole('button', { name: 'LOG ONE' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: 'LOG IT' }).click();
  await expect(form.getByRole('alert')).toContainText('Say who or what this was for');
  await form.getByLabel('PERSON', { exact: true }).fill('Asha Menon');
  await form.getByRole('button', { name: 'LOG IT' }).click();
  await expect(page.getByText('Already logged on 22 Dec 2026. Nothing was added.')).toBeVisible();
  await expect(form).toBeHidden();

  await page.getByRole('button', { name: 'LOG ONE' }).click();
  await form.getByLabel('PERSON', { exact: true }).fill('Nila Bose');
  await form.getByRole('button', { name: 'LOG IT' }).click();
  await expect(log(page).getByRole('button', { name: /Open Nila Bose/ })).toBeVisible();
  await expect(page.getByText('Nothing was added.')).toHaveCount(0);
});

test('an import is previewed line by line before anything is saved', async ({ page }) => {
  const writes = await mockLog(page);
  await open(page);
  await page.getByRole('button', { name: 'IMPORT' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.locator('input[type="file"]').setInputFiles({
    name: 'log.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(
      [
        '| Kind | Person | Company | Status |',
        '| --- | --- | --- | --- |',
        '| linkedin_dm | Asha Menon | Acme | sent |',
        '| linkedin_dm | Kiran Das | Borealis | sent |',
        '| linkedin_dm |  |  | sent |',
      ].join('\n'),
    ),
  });
  await expect(sheet.getByRole('row', { name: /Kiran Das.*WILL BE ADDED/ })).toBeVisible();
  await expect(sheet.getByRole('row', { name: /Asha Menon.*ALREADY LOGGED/ })).toBeVisible();
  await expect(sheet.getByRole('row', { name: /^5 / })).toBeVisible();
  expect(writes.map((w) => w.body.dryRun)).toEqual([true]);
  await sheet.getByRole('button', { name: 'MERGE 2 ROWS' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('1 added, 1 already there.')).toBeVisible();
  expect(writes.map((w) => [w.path, w.body.dryRun])).toEqual([
    ['/import', true],
    ['/import', undefined],
  ]);
});

test('the log downloads as a CSV file', async ({ page }) => {
  await mockLog(page);
  await open(page);
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'EXPORT CSV' }).click();
  expect((await file).suggestedFilename()).toBe('outreach.csv');
});

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [1024, 768],
] as const)
  test(`at ${width} px nothing sticks out, and a phone's controls are 44 px`, async ({ page }) => {
    await mockLog(page);
    await open(page, width, height);
    const wide = () =>
      page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
    expect(await wide()).toBe(0);
    if (width < 768)
      for (const el of await page.locator('main').locator('button, select, input, a').all()) {
        const box = (await el.boundingBox())!;
        expect(Math.min(box.height, box.width), await el.innerText()).toBeGreaterThanOrEqual(43.9);
      }
    await page.getByRole('button', { name: 'IMPORT' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await wide()).toBe(0);
  });

test.describe('before the database update', () => {
  test.use({ api: { ...world, '/api/outreach': { ready: false, entries: [], total: 0 } } });
  test('the page says so and offers nothing that cannot work', async ({ page }) => {
    await page.goto('/outreach');
    await expect(page.getByText('The database update for this page is not applied yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'LOG ONE' })).toHaveCount(0);
  });
});

test.describe('an empty log', () => {
  test.use({ api: { ...world, '/api/outreach': { ready: true, entries: [], total: 0 } } });
  test('says what to do first', async ({ page }) => {
    await page.goto('/outreach');
    await expect(page.getByText('Nothing is logged yet.')).toBeVisible();
    await page.getByRole('button', { name: 'IMPORT A TABLE' }).click();
    await expect(page.getByRole('dialog', { name: 'UPLINK://IMPORT' })).toBeVisible();
  });
});

test('Preferences makes an agent key, shows it once and revokes it after a second yes', async ({ page }) => {
  let keys = (world['/api/settings/agent-keys'] as { keys: Row[] }).keys;
  await page.route('**/api/settings/agent-keys', (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { available: true, keys } });
    if (req.method() === 'DELETE') {
      keys = keys.filter((k) => k.id !== req.postDataJSON().id);
      return route.fulfill({ json: { ok: true } });
    }
    const made = { id: 'k2', name: req.postDataJSON().name, last4: 'abcd', created_at: new Date().toISOString() };
    keys = [...keys, { ...made, last_used_at: null }];
    return route.fulfill({ json: { ...made, key: 'example-key-abcd' } });
  });
  await page.goto('/settings#agent-keys');
  const panel = page.locator('#agent-keys');
  await panel.getByLabel('NAME').fill('desk agent');
  await panel.getByRole('button', { name: 'CREATE KEY' }).click();
  await expect(panel.getByText('example-key-abcd')).toBeVisible();
  await panel.getByRole('button', { name: 'I HAVE IT' }).click();
  await expect(panel.getByText('example-key-abcd')).toHaveCount(0);
  await expect(panel.getByRole('link', { name: 'Read the agent guide' })).toHaveAttribute(
    'href',
    '/outreach/agent-guide',
  );
  await panel.getByRole('button', { name: 'Revoke laptop agent' }).click();
  await panel.getByRole('button', { name: 'REVOKE', exact: true }).click();
  await expect(panel.getByText('laptop agent')).toHaveCount(0);
});

test('at the edge three looks take turns, one for each visit, clear of the page', async ({ page }) => {
  await mockLog(page);
  const edge = page.locator('.up-edge');
  const tab = page.getByRole('link', { name: 'UPLINK, your outreach log, 2 follow-ups due' });
  for (const [width, height] of [
    [1366, 768],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height });
    for (const look of ['wheel', 'slot', 'tape']) {
      await page.goto('/dashboard');
      await expect(edge).toHaveAttribute('data-look', look);
      await expect(tab).toBeVisible();
      const [box, main] = [(await tab.boundingBox())!, (await page.getByRole('main').boundingBox())!];
      const pad = await page.getByRole('main').evaluate((m) => parseFloat(getComputedStyle(m).paddingRight));
      expect(box.x, `${look} at ${width}`).toBeGreaterThanOrEqual(main.x + main.width - pad);
      // The keyboard opens it, with the numbers.
      await tab.focus();
      await expect(tab.getByText('Follow-ups due', { exact: true })).toBeInViewport();
      // All of it: nothing of the open panel is cut off by the box it opens in.
      const [end, panel] = await tab.evaluate((el) =>
        [el.closest('.up-edge')!, el.querySelector('.up-panel, .up-letter')!].map(
          (x) => x.getBoundingClientRect().bottom,
        ),
      );
      expect(panel, `${look} at ${width}`).toBeLessThanOrEqual(end);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  // Opening a section passes the turn as well.
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/dashboard');
  await expect(edge).toHaveAttribute('data-look', 'wheel');
  await page
    .getByRole('navigation', { name: 'Dashboard sections' })
    .getByRole('button', { name: /THE VAULT/ })
    .click();
  await expect(edge).toHaveAttribute('data-look', 'slot');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(edge).toBeHidden();
});
