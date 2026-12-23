// ↯ HACK on the dashboard, with a made-up extension: it opens the job's form, never one you applied to before, and what
// the form's tab reports is saved.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { mockExtension } from './extension';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const match = (n: number, title: string, company: string, link: string, over: Record<string, unknown> = {}) => ({
  ...{
    id: id(n),
    score: 91,
    reasoning: 'Your FastAPI work fits.',
    section: 'global',
    status: 'new',
    auto_saved: false,
  },
  ...{ matching_skills: ['Python'], missing_skills: [], status_changed_at: null, first_seen_at: null, stage: null },
  ...{ stage_changed_at: null, applied_at: null, notes: null, resume_version_id: null, last_event: null, events: [] },
  job: {
    ...{ id: id(n), title, location: 'Remote', work_type: 'remote', skills: ['Python'], department: null },
    ...{ apply_url: link, form_url: link, resolved_url: null, posted_at: new Date().toISOString(), is_active: true },
    ...{ experience_required: '0-2', salary_min: null, salary_max: null, salary_currency: null },
    company: { name: company, source: null, category: 'Startup', provider: 'greenhouse' },
  },
  ...over,
});
const board = (firm: string, n: number) => `https://job-boards.greenhouse.io/embed/job_app?for=${firm}&token=${n}`;
const sent = { status: 'applied', stage: 'applied', applied_at: '2026-12-20T10:00:00Z' };

test.use({
  api: {
    '/api/dashboard': {
      hasProfile: true,
      matches: [
        match(1, 'AI Engineer', 'Alder Labs', board('alder', 1)),
        // The posting of the application below, as an alert named it: another title, the page instead of the form.
        match(2, 'Backend Dev', 'Birch', 'https://job-boards.greenhouse.io/birchhealth/jobs/2'),
        match(3, 'Backend Engineer', 'Birch Health', board('birchhealth', 2), sent),
      ],
    },
  },
});

async function dashboard(page: Page) {
  const saved: unknown[] = [];
  await page.route('**/api/vault', (route) => {
    if (route.request().method() !== 'PATCH') return route.fulfill({ json: {} });
    saved.push(route.request().postDataJSON());
    return route.fulfill({ json: { updated: 1 } });
  });
  const extension = await mockExtension(page);
  await page.goto('/dashboard');
  return { saved, extension };
}
/** What the server says when HACK asks whether a form may be started. */
const refuses = (page: Page, error: string) =>
  page.route('**/api/apply/prepare', (route) => route.fulfill({ status: 409, json: { error } }));
const hack = (page: Page, title: string) =>
  page
    .locator('article, li, section > div')
    .filter({ has: page.getByRole('button', { name: '↯ HACK', exact: true }), hasText: title })
    .last()
    .getByRole('button', { name: '↯ HACK', exact: true })
    .click();

test('opens the form, and saves the application the employer confirmed', async ({ page }) => {
  const { saved, extension } = await dashboard(page);
  await hack(page, 'AI Engineer');
  await expect.poll(extension.launched).toEqual([{ matchId: id(1), url: board('alder', 1) }]);
  await extension.tell({ type: 'applied', matchId: id(1), tailoredId: null });
  await expect(page.getByRole('status').filter({ hasText: 'Application confirmed' })).toBeVisible();
  await expect.poll(() => saved).toEqual([{ ids: [id(1)], status: 'applied' }]);
});

test('never opens a posting you applied to through another link', async ({ page }) => {
  const { saved, extension } = await dashboard(page);
  await hack(page, 'Backend Dev');
  await expect(
    page.getByText(/Already applied to this role \(Birch Health · Backend Engineer\)/).first(),
  ).toBeVisible();
  await expect.poll(() => saved).toEqual([{ ids: [id(2)], status: 'dismissed' }]);
  expect(await extension.launched()).toEqual([]);
});

test('opens nothing the server says no to, and shows why', async ({ page }) => {
  const { saved, extension } = await dashboard(page);
  await refuses(page, 'Already applied to Alder · AI Engineer. RADAR will not send it twice.');
  await hack(page, 'AI Engineer');
  await expect(
    page.getByText('Not opened. Already applied to Alder · AI Engineer. RADAR will not send it twice.').first(),
  ).toBeVisible();
  expect(await extension.launched()).toEqual([]);
  expect(saved).toEqual([]);
});

test('a form whose answers do not come is told so after two tries, and is not left waiting', async ({ page }) => {
  await page.clock.install();
  const { extension } = await dashboard(page);
  // A server that hangs: the question whether the form may start is answered, the facts never are.
  const asked: unknown[] = [];
  await page.route('**/api/apply/prepare', (route) => {
    const body = route.request().postDataJSON();
    if (body.check) return route.fulfill({ json: { ok: true } });
    asked.push(body);
  });
  await hack(page, 'AI Engineer');
  await expect.poll(() => asked).toEqual([{ matchId: id(1), draft: false }]);
  await page.clock.fastForward(45_000);
  await expect.poll(() => asked.length).toBe(2);
  expect(await extension.armed()).toEqual([]);
  await page.clock.fastForward(45_000);
  await expect
    .poll(extension.armed)
    .toEqual([{ matchId: id(1), error: 'RADAR could not prepare the answers: reading the form took over 45 s' }]);
});

test('a form tab you close is applied when it was filled and dismissed when not, and an application stays one', async ({
  page,
}) => {
  const { saved, extension } = await dashboard(page);
  await expect(page.getByRole('button', { name: '↯ HACK', exact: true }).first()).toBeVisible();
  await extension.tell({ type: 'closed', matchId: id(3), filled: 0 });
  await extension.tell({ type: 'closed', matchId: id(1), filled: 1 });
  await expect(page.getByRole('status').filter({ hasText: 'logged as applied' })).toBeVisible();
  await extension.tell({ type: 'closed', matchId: id(2), filled: 0 });
  await expect
    .poll(() => saved)
    .toEqual([
      { ids: [id(1)], status: 'applied' },
      { ids: [id(2)], status: 'dismissed' },
    ]);
});
