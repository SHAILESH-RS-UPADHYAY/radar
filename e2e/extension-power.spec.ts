import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';

// The ON/OFF switch, from everywhere it can be reached. Playwright cannot press a toolbar icon, so a click is checked by
// what Chrome does with one: it opens the popup the icon has on that tab, else it fires onClicked.
const EXTENSION = path.resolve('extension');
const RADAR = 'https://radar-jobs.tech/settings';
const JOB = 'https://jobs.example.com/';

let profile: string;
let ctx: BrowserContext;
let worker: Worker;

// The worker's own functions (extension/background.js), which its scope makes reachable from here.
declare const popupHandlers: { power(msg: { on: boolean }): Promise<{ on: boolean }> };
declare const handlers: { power(msg: object, sender: object): Promise<{ ok: boolean }> };
declare const write: (tabId: number, entry: object) => Promise<void>;
declare const releaseTab: (tabId: number, reason: string) => Promise<void>;
declare const flash: (tabId: number, text: string, color: string) => void;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the chrome.* API, without adding its types for one file
declare const chrome: any;

async function open() {
  ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  await ctx.route(/^https:/, (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Page</h1>' }));
  worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  await expect.poll(() => worker.evaluate(() => typeof popupHandlers)).toBe('object');
}

const visit = async (url: string) => {
  const page = await ctx.newPage();
  await page.goto(url);
  return page;
};
const tabId = async (page: Page) => {
  await page.bringToFront();
  return worker.evaluate(
    async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id as number,
  );
};
/** What a click on the icon does on this tab. */
const click = async (page: Page) => {
  const id = await tabId(page);
  const popup: string = await worker.evaluate((t) => chrome.action.getPopup({ tabId: t }), id);
  return popup.endsWith('/popup.html') ? 'opens the panel' : 'fills the page';
};
const badge = (id?: number): Promise<string> => worker.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), id);
const power = (on: boolean) => worker.evaluate((v) => popupHandlers.power({ on: v }), on);

/** Run something in the open panel. Playwright lists no page for a toolbar popup, so this goes through the browser. */
async function inPanel(expression: string) {
  const cdp = await ctx.browser()!.newBrowserCDPSession();
  let targetId = '';
  await expect
    .poll(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return (targetId = targetInfos.find((t) => t.url.endsWith('/popup.html'))?.targetId ?? '');
    })
    .not.toBe('');
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  const run = async (code: string): Promise<unknown> => {
    const answer = new Promise<string>((done) => cdp.once('Target.receivedMessageFromTarget', (e) => done(e.message)));
    const params = { expression: code, returnByValue: true };
    await cdp.send('Target.sendMessageToTarget', {
      sessionId,
      message: JSON.stringify({ id: 1, method: 'Runtime.evaluate', params }),
    });
    return JSON.parse(await answer).result.result.value;
  };
  // The version line is empty until the worker has told the panel its state.
  await expect.poll(() => run("document.getElementById('ver').textContent")).not.toBe('');
  const value = await run(expression);
  await cdp.detach();
  return value;
}

/** What the RADAR page hears from the extension about its power. */
const listen = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { heard: unknown[] };
    w.heard = [];
    window.addEventListener(
      'message',
      (e) => e.data?.radar === 'ext' && e.data.type === 'pong' && w.heard.push(e.data.on),
    );
    window.postMessage({ radar: 'app', type: 'ping' }, location.origin);
  });
const lastHeard = (page: Page) => page.evaluate(() => (window as unknown as { heard: unknown[] }).heard.at(-1));

test.beforeEach(async () => {
  profile = mkdtempSync(path.join(tmpdir(), 'radar-ext-'));
  await open();
});
test.afterEach(async () => {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});

test('off: a click opens the switch on every tab, and the switch turns it back on', async () => {
  const held = await visit(JOB + 'held');
  const other = await visit(JOB + 'other');
  const id = await tabId(held);
  await worker.evaluate((t) => write(t, { packet: null, version: 0, done: false }), id);
  expect(await click(held)).toBe('opens the panel');
  expect(await click(other)).toBe('fills the page');

  await power(false);
  expect(await badge()).toBe('OFF');
  expect(await click(held)).toBe('opens the panel');
  expect(await click(other)).toBe('opens the panel');
  expect(await click(await visit(JOB + 'new'))).toBe('opens the panel');
  await other.goto(JOB + 'next');
  expect(await click(other)).toBe('opens the panel');

  await other.bringToFront();
  await worker.evaluate(() => chrome.action.openPopup());
  expect(await inPanel("document.getElementById('state').textContent")).toBe('RADAR IS OFF');
  await inPanel("document.getElementById('power').click()");
  await expect.poll(() => badge()).toBe('');
  for (const page of [held, other, await visit(JOB + 'later')]) expect(await click(page)).toBe('fills the page');
});

test('RADAR Settings shows the power and turns it on, and no other site can', async () => {
  const radar = await visit(RADAR);
  await listen(radar);
  await expect.poll(() => lastHeard(radar)).toBe(true);
  await power(false);
  await expect.poll(() => lastHeard(radar)).toBe(false);

  const refused = await worker.evaluate(
    async (urls) => {
      const answers = [];
      for (const url of urls) answers.push((await handlers.power({ on: true }, { url, tab: { id: 1 } })).ok);
      return answers;
    },
    [JOB, 'https://radar-jobs.tech.evil.example/', 'http://radar-jobs.tech/'],
  );
  expect(refused).toEqual([false, false, false]);
  await radar.evaluate(() => window.postMessage({ radar: 'app', type: 'power', on: false }, location.origin));
  expect(await badge()).toBe('OFF');

  await radar.evaluate(() => window.postMessage({ radar: 'app', type: 'power', on: true }, location.origin));
  await expect.poll(() => lastHeard(radar)).toBe(true);
  await expect.poll(() => badge()).toBe('');
  expect(await click(radar)).toBe('fills the page');
});

test('a restart of the browser keeps the state, the badge and the panel', async () => {
  await power(false);
  await ctx.close();
  await open();
  await expect.poll(() => badge()).toBe('OFF');
  expect(await click(await visit(JOB))).toBe('opens the panel');
  await power(true);
  await ctx.close();
  await open();
  expect(await badge()).toBe('');
  expect(await click(await visit(JOB))).toBe('fills the page');
});

test('on: a tab RADAR holds keeps its panel over page loads, and gives it up when let go', async () => {
  const page = await visit(JOB + 'form');
  const id = await tabId(page);
  await worker.evaluate((t) => write(t, { packet: null, version: 0, done: false }), id);
  await page.goto(JOB + 'form/step-2');
  await expect.poll(() => click(page)).toBe('opens the panel');
  await worker.evaluate((t) => releaseTab(t, 'test'), id);
  expect(await click(page)).toBe('fills the page');
});

test('a message flashed on one tab gives way to the badge every tab shows', async () => {
  const page = await visit(JOB);
  const id = await tabId(page);
  await worker.evaluate((t) => flash(t, 'ERR', '#FF5555'), id);
  expect(await badge(id)).toBe('ERR');
  await power(false);
  await expect.poll(() => badge(id), { timeout: 8000 }).toBe('OFF');
});
