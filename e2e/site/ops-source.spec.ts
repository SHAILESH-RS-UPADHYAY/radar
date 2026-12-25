// C2 · OPS by source: the chips with their counts, the platform filter, the badge on each card and a phone. Every
// company and application here is invented.
import type { Page } from '@playwright/test';
import { expect, test } from './base';

const app = (n: number, company: string, source: string | null, url: string, over: object = {}) => ({
  ...{ id: `00000000-0000-4000-8000-00000000000${n}`, score: 80, reasoning: '', matching_skills: [] },
  ...{ missing_skills: [], section: 'recommended', status: 'applied', auto_saved: false, stage: 'applied' },
  ...{ applied_at: '2026-12-21T10:00:00Z', stage_changed_at: '2026-12-21T10:00:00Z', first_seen_at: null },
  ...{ status_changed_at: '2026-12-21T10:00:00Z', notes: null, resume_version_id: null, last_event: null, events: [] },
  ...{ source, other_sources: [] },
  ...over,
  job: {
    ...{ id: 'j' + n, title: 'Backend Engineer', location: 'Pune, India', work_type: null, skills: [] },
    ...{ apply_url: url, form_url: url, department: null, posted_at: null, is_active: true, salary_min: null },
    ...{ experience_required: null, salary_max: null, salary_currency: null },
    company: { name: company, source: null, category: 'Startup', provider: 'lever' },
  },
});
const four = [
  app(1, 'Alder Labs', 'radar', 'https://jobs.lever.co/alder/1', { other_sources: ['gmail'] }),
  app(2, 'Birch Health', 'radar', 'https://www.linkedin.com/jobs/view/4100000001'),
  app(3, 'Cedar Robotics', 'gmail', 'https://www.linkedin.com/jobs/view/4100000002'),
  app(4, 'Dogwood', 'manual', 'https://www.workatastartup.com/jobs/1', {
    ...{ id: 'outreach:1', apply_kind: 'yc_apply' },
  }),
];
const api = (matches: object[]) => ({ '/api/dashboard': { hasProfile: true, opsReady: true, matches, recon: null } });
test.use({ api: api(four) });
const openOps = async (page: Page) => {
  await page.goto('/dashboard');
  await page.getByRole('navigation', { name: 'Dashboard sections' }).getByRole('button', { name: /OPS/ }).click();
};

test('the chips filter by source and platform, and their counts add up', async ({ page }) => {
  await openOps(page);
  const chips = page.getByRole('group', { name: 'Applications by source' });
  const chip = (name: string) => chips.getByRole('button', { name });
  const cards = page.getByRole('region', { name: 'APPLIED' }).getByRole('article');
  for (const text of ['ALL 4', 'VIA RADAR 2', 'FROM GMAIL 1', 'MANUAL 1']) await expect(chip(text)).toBeVisible();
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: 'ALDER LABS' })).toContainText('RADAR + GMAIL');
  // What only the outreach log holds is read here and changed there.
  await expect(cards.filter({ hasText: 'DOGWOOD' })).toContainText('from your outreach log');
  await expect(cards.filter({ hasText: 'DOGWOOD' }).getByRole('button')).toHaveCount(0);

  await chip('VIA RADAR').click();
  await expect(chip('VIA RADAR')).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(2);
  await page.getByLabel('Applications by platform').selectOption({ label: 'LinkedIn (1)' });
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('BIRCH HEALTH');
  await expect(chip('FROM GMAIL 1')).toBeVisible();
  await chip('ALL 2').click();
  await expect(cards).toHaveCount(2);
});

test('on a phone the chips fit and can be pressed', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openOps(page);
  const chips = page.getByRole('group', { name: 'Applications by source' });
  await expect(chips.getByRole('button')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  for (const el of [...(await chips.getByRole('button').all()), page.getByLabel('Applications by platform')]) {
    const box = (await el.boundingBox())!;
    // A box of 40 px can measure 39.99994.
    expect(box.height).toBeGreaterThanOrEqual(39.9);
    expect(box.x + box.width).toBeLessThanOrEqual(360.1);
  }
  await info.attach('ops-source-360', { body: await chips.screenshot(), contentType: 'image/png' });
});

test.describe('before migration 053', () => {
  test.use({ api: api(four.map((m) => ({ ...m, source: null, other_sources: [] }))) });
  test('the applications are listed without chips', async ({ page }) => {
    await openOps(page);
    await expect(page.getByRole('region', { name: 'APPLIED' }).getByRole('article')).toHaveCount(4);
    await expect(page.getByRole('group', { name: 'Applications by source' })).toHaveCount(0);
  });
});
