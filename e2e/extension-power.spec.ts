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
declare const handlers: Record<'power' | 'launch', (msg: object, sender: object) => Promise<{ ok: boolean }>>;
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
const colour = (id?: number) => worker.evaluate((t) => chrome.action.getBadgeBackgroundColor({ tabId: t }), id);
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

interface Said {
  type: string;
  on?: boolean;
  ok?: boolean;
}
/** Keep what the extension says to a RADAR page, and ask for its state. */
const listen = async (page: Page) => {
  await page.evaluate(() => {
    const w = window as unknown as { said: Said[] };
    w.said = [];
    window.addEventListener('message', (e) => e.data?.radar === 'ext' && w.said.push(e.data));
  });
  await tell(page, { type: 'ping' });
};
const tell = (page: Page, message: object) =>
  page.evaluate((m) => window.postMessage({ radar: 'app', ...m }, location.origin), message);
const said = (page: Page, type: string) =>
  page.evaluate((t) => (window as unknown as { said: Said[] }).said.filter((e) => e.type === t), type);
const saysOn = async (page: Page) => (await said(page, 'pong')).at(-1)?.on;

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
  await expect.poll(() => saysOn(radar)).toBe(true);

  const elsewhere = (type: 'power' | 'launch', msg: object) =>
    worker.evaluate(
      async ([t, m, urls]) => {
        const answers = [];
        for (const url of urls) answers.push((await handlers[t](m, { url, tab: { id: 1 } })).ok);
        return answers;
      },
      [type, msg, [JOB, 'https://radar-jobs.tech.evil.example/', 'http://radar-jobs.tech/']] as const,
    );
  expect(await elsewhere('launch', { matchId: 'm1', url: JOB + 'apply' })).toEqual([false, false, false]);
  // A tab can move on to another site just before the worker's bridge lands in it: there it must not run.
  const runs = await worker.evaluate(
    async (id) => {
      const target = { tabId: id };
      await chrome.scripting.executeScript({ target, files: ['radar-bridge.js'] }).catch(() => {});
      return (await chrome.scripting.executeScript({ target, func: () => '__radarBridge' in globalThis }))[0].result;
    },
    await tabId(await visit(JOB)),
  );
  expect(runs).toBe(false);

  await power(false);
  await expect.poll(() => saysOn(radar)).toBe(false);
  expect(await elsewhere('power', { on: true })).toEqual([false, false, false]);
  await tell(radar, { type: 'power', on: false });
  expect(await badge()).toBe('OFF');

  await tell(radar, { type: 'power', on: true });
  await expect.poll(() => saysOn(radar)).toBe(true);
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

for (const how of ['reloaded', 'disabled and enabled'])
  test(`${how} in chrome://extensions: still off, and a RADAR page open since before works`, async () => {
    const radar = await visit(RADAR);
    const job = await visit(JOB);
    await power(false);
    await listen(radar);
    await expect.poll(() => said(radar, 'pong')).toHaveLength(1);

    const admin = await visit('chrome://extensions');
    const started = ctx.waitForEvent('serviceworker');
    await admin.evaluate(
      async ([id, reload]) => {
        // Without developer mode Chrome disables an unpacked extension when it is reloaded.
        await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
        if (reload) return chrome.developerPrivate.reload(id, { failQuietly: true });
        await chrome.management.setEnabled(id, false);
        await chrome.management.setEnabled(id, true);
      },
      [new URL(worker.url()).host, how === 'reloaded'] as const,
    );
    worker = await started;
    await expect.poll(() => badge()).toBe('OFF');
    expect(await click(job)).toBe('opens the panel');

    await expect.poll(() => said(radar, 'pong')).toHaveLength(2); // from a live bridge, put there without a page load
    await tell(radar, { type: 'power', on: true });
    await expect.poll(() => saysOn(radar)).toBe(true);
    await expect.poll(() => badge()).toBe('');
    // One answer: the bridge that was cut off does not add its own.
    await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url: JOB + 'apply' });
    await expect.poll(() => said(radar, 'launched')).toMatchObject([{ ok: true }]);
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
  expect(await colour(id)).toEqual(await colour());
});
