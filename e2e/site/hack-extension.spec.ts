// ↯ HACK and the toolbar icon with the extension itself. RADAR's dashboard, the bridge in its page, the worker and the
// script that fills run in one browser here. hack.spec.ts makes up the extension and extension-power.spec.ts makes up
// RADAR's page, so neither sees the two meet. The employer's form is a page from this file and RADAR's API is answered
// here: no request leaves this computer.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page, type Route, type Worker } from '@playwright/test';
import type { Prepared } from '../../src/lib/apply/client';
import { sessionCookies, standInClerk } from './base';
import { PORT } from './env.mjs';
import { world } from './world';

// The extension talks to RADAR at this address only (and at two of localhost), so the built site is served under it.
const RADAR = 'https://radar-jobs.tech';
const BUILD = `http://localhost:${PORT}`;
const EXTENSION = path.resolve('extension');
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

// A posting someone opens by hand, and the card on the dashboard whose link HACK opens. Both show the form below.
const OWN_FIND = 'https://careers.dune.example/jobs/backend-engineer';
const CARD = 'AI Engineer, Document Search';
const FORM = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Backend Engineer at Dune Robotics</title></head>
  <body>
    <h1>Backend Engineer</h1>
    <form>
      <label for="name">Full name</label><input id="name" name="name" required />
      <label for="email">Email</label><input id="email" name="email" type="email" required />
      <label for="city">Which city do you live in?</label><input id="city" name="city" required />
      <button>Submit application</button>
    </form>
  </body>
</html>`;

/** What RADAR knows about the person signed in, by what a question asks. */
const FACTS: [asks: RegExp, answer: string][] = [
  [/name/i, 'Asha Rao'],
  [/email/i, 'asha@example.com'],
  [/city/i, 'Pune'],
];
interface Asked {
  name: string;
  label: string;
  type: string;
}
/** POST /api/apply/prepare for a form RADAR could not read ahead: your facts first, then the questions its tab read. */
function prepare(body: { check?: boolean; fields?: Asked[] }): object {
  if (body.check) return { ok: true };
  const fields: Asked[] = body.fields ?? [
    { name: 'name', label: 'Full name', type: 'text' },
    { name: 'email', label: 'Email', type: 'email' },
  ];
  const answered = fields.map((f) => ({
    ...f,
    required: true,
    value: FACTS.find(([asks]) => asks.test(f.label))?.[1] ?? '',
    by: 'profile',
  }));
  const prepared: Prepared = {
    ...{ source: body.fields ? 'page' : 'standard', formUrl: OWN_FIND, fields: answered as Prepared['fields'] },
    ...{ model: null, aiError: null, humanized: null, tailoredId: null, kitReady: true },
  };
  return prepared;
}

let profile: string;
let ctx: BrowserContext;
let worker: Worker;
/** What RADAR's page sent to its API. */
let sent: { path: string; body: Record<string, unknown> }[];

// The worker's own functions (extension/background.js), which its scope makes reachable from here.
declare const adopt: (tab: object) => Promise<void>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the chrome.* API, without adding its types for one file
declare const chrome: any;

function api(route: Route, pathname: string) {
  const request = route.request();
  const body = request.method() === 'GET' ? {} : ((request.postDataJSON() ?? {}) as Record<string, unknown>);
  if (request.method() !== 'GET') sent.push({ path: pathname, body });
  if (pathname === '/api/apply/prepare') return route.fulfill({ json: prepare(body) });
  if (pathname === '/api/apply/adopt')
    return route.fulfill({ json: { matchId: id(901), company: 'Dune Robotics', title: 'Backend Engineer' } });
  if (pathname in world) return route.fulfill({ json: world[pathname] });
  return route.fulfill({ status: 404, json: { error: 'Not in this test' } });
}

// Each test starts a browser of its own: they run one after another, with more time than a page test gets.
test.describe.configure({ mode: 'default', timeout: 60_000 });

test.beforeEach(async () => {
  sent = [];
  profile = mkdtempSync(path.join(tmpdir(), 'radar-pair-'));
  ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
      // `route` does not see what the worker itself asks for: with every name pointing here, that reaches nobody.
      '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost',
    ],
  });
  await ctx.addCookies(await sessionCookies(RADAR, BUILD));
  await ctx.addInitScript(`if (location.origin === '${RADAR}') (${standInClerk})()`);
  await ctx.route(/^https?:/, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== RADAR) {
      if (route.request().resourceType() !== 'document') return route.abort();
      return route.fulfill({ contentType: 'text/html', body: FORM });
    }
    if (url.pathname.startsWith('/api/')) return api(route, url.pathname);
    // RADAR's pages and scripts come from the build this suite started.
    const response = await route.fetch({ url: BUILD + url.pathname + url.search }).catch(() => null);
    return response ? route.fulfill({ response }) : route.abort();
  });
  worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
});
test.afterEach(async () => {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});

/** RADAR's dashboard, with its cards drawn. */
async function radar() {
  const page = await ctx.newPage();
  await page.goto(RADAR + '/dashboard');
  await expect(page.getByText(CARD).first()).toBeVisible();
  return page;
}
/** A click on the extension's icon in this tab. Playwright cannot press it, so the worker gets what a click gives it. */
const icon = (page: Page) =>
  worker.evaluate(
    async (url) => adopt((await chrome.tabs.query({})).find((tab: { url: string }) => tab.url === url)),
    page.url(),
  );
/**
 * The tab the extension opens while `act` runs, and the address the extension gave it. Such a tab starts to load
 * before Playwright can answer for it (extension-power.spec.ts has the same note) and nothing else answers here, so it
 * is loaded once more.
 */
async function opensTab(act: () => Promise<unknown>) {
  const opening = ctx.waitForEvent('page');
  await act();
  const page = await opening;
  const url: string = await worker.evaluate(async () => {
    const tabs: { id: number; url: string; pendingUrl?: string }[] = await chrome.tabs.query({});
    const newest = tabs.sort((a, b) => b.id - a.id)[0];
    return newest.pendingUrl || newest.url;
  });
  await page.goto(url);
  return { page, url };
}
/** The form holds your facts, and the answer to the one question only its page knows of. */
async function filled(form: Page) {
  const slow = { timeout: 20_000 };
  await expect(form.locator('#name')).toHaveValue('Asha Rao', slow);
  await expect(form.locator('#email')).toHaveValue('asha@example.com', slow);
  await expect(form.locator('#city')).toHaveValue('Pune', slow);
}

test('↯ HACK on a card opens its form in a new tab and fills it', async () => {
  const page = await radar();
  const hack = { name: '↯ HACK', exact: true } as const;
  const card = page
    .locator('article, li, section > div')
    .filter({ has: page.getByRole('button', hack), hasText: CARD });
  const form = await opensTab(() => card.last().getByRole('button', hack).click());
  expect(new URL(form.url).host).toBe('boards.greenhouse.io');
  await filled(form.page);
});

test('the icon on a posting you opened yourself fills that page', async () => {
  await radar();
  const form = await ctx.newPage();
  await form.goto(OWN_FIND);
  await icon(form);
  await filled(form);
  expect(sent.find((s) => s.path === '/api/apply/adopt')?.body).toMatchObject({
    url: OWN_FIND,
    heading: 'Backend Engineer',
  });
});

test('the icon fills the page when RADAR is not open: the extension opens the dashboard itself', async () => {
  const form = await ctx.newPage();
  await form.goto(OWN_FIND);
  const dashboard = await opensTab(() => icon(form));
  expect(dashboard.url).toBe(RADAR + '/dashboard');
  await filled(form);
});
