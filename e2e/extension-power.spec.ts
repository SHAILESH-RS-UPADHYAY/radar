import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { buildSmartRecruiters, type SrWindow } from './smartrecruiters';

// The ON/OFF switch, from everywhere it can be reached. Playwright cannot press a toolbar icon, so a click is checked by
// what Chrome does with one: it opens the popup the icon has on that tab, else it fires onClicked.
const EXTENSION = path.resolve('extension');
const RADAR = 'https://radar-jobs.tech/settings';
const RADAR_DASHBOARD = 'https://radar-jobs.tech/dashboard';
const JOB = 'https://jobs.example.com/';

let profile: string;
let ctx: BrowserContext;
let worker: Worker;

// The worker's own functions (extension/background.js), which its scope makes reachable from here.
declare const popupHandlers: { power(msg: { on: boolean }): Promise<{ on: boolean }> };
declare const handlers: Record<'power' | 'launch', (msg: object, sender: object) => Promise<{ ok: boolean }>>;
declare const write: (tabId: number, entry: object) => Promise<void>;
declare const releaseTab: (tabId: number, reason: string) => Promise<void>;
declare const adopt: (tab: object) => Promise<void>;
declare const reattachForms: () => Promise<void>;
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
  id?: number;
  fields?: { name: string; label: string }[];
  question?: string;
  answer?: string;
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
/** Hand the page to RADAR, as a click on the icon does. */
const fillPage = async (page: Page) => {
  const id = await tabId(page);
  await worker.evaluate(async (t) => adopt(await chrome.tabs.get(t)), id);
  return id;
};
const panels = (page: Page) => page.locator('.hud').count();
const entryOf = (id: number) =>
  worker.evaluate(async (t) => (await chrome.storage.local.get('tab:' + t))['tab:' + t], id);
interface Answer {
  name: string;
  label: string;
  value: string;
  ai?: true;
}
/** Open a page holding this form and have RADAR fill it with these answers, as HACK does. */
const hack = async (form: string, answers: Answer[], packet: object = {}, setup?: () => void) => {
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const job = await visit(JOB + 'form');
  await job.evaluate((html) => {
    document.body.innerHTML = `<form>${html}<button>Submit application</button></form>`;
  }, form);
  // The page's own behaviour (a box that formats, a field it rewrites), in place before RADAR arrives.
  if (setup) await job.evaluate(setup);
  const id = await fillPage(job);
  await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url: JOB + 'form', tabId: id });
  const fields = answers.map((a) => ({ type: 'text', required: true, ...a }));
  await tell(radar, { type: 'arm', matchId: 'm1', packet: { radar: 1, job: 'Acme', fields, asked: [], ...packet } });
  return { radar, job, id };
};
/** Reload the extension, as chrome://extensions or an update does. */
const reloadExtension = async () => {
  const admin = await visit('chrome://extensions');
  const started = ctx.waitForEvent('serviceworker');
  await admin.evaluate(async (id) => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    return chrome.developerPrivate.reload(id, { failQuietly: true });
  }, new URL(worker.url()).host);
  worker = await started;
  await expect.poll(() => worker.evaluate(() => typeof popupHandlers)).toBe('object');
};
const PDF = { name: 'resume.pdf', data: Buffer.from('%PDF-1.4').toString('base64') };
const NAME = '<label for="name">Name</label><input id="name" name="name" required>';
const ME = { name: 'name', label: 'Name', value: 'Shailesh Upadhyay' };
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

test('switched off and on again: the icon fills the same page without a reload', async () => {
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const job = await visit(JOB);
  await job.evaluate(() => {
    document.body.innerHTML = `<form><label for="first_name">First name</label><input id="first_name" name="first_name">
      <label for="email">Email</label><input id="email" name="email" type="email">
      <label for="cv">Resume</label><input id="cv" type="file"><button>Submit application</button></form>`;
  });
  await fillPage(job);
  await expect.poll(() => panels(job)).toBe(1);
  await power(false);
  await expect.poll(() => panels(job)).toBe(0);
  await power(true);
  await fillPage(job);
  await expect.poll(() => panels(job)).toBe(1);
  await expect.poll(() => said(radar, 'adopt')).toHaveLength(2);

  await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url: JOB, tabId: await tabId(job) });
  const field = (name: string, label: string, value: string) => ({ name, label, value, type: 'text', required: true });
  const fields = [field('first_name', 'First name', 'Asha'), field('email', 'Email', 'asha@example.com')];
  await tell(radar, { type: 'arm', matchId: 'm1', packet: { radar: 1, job: 'Acme', fields, asked: [] } });
  await expect(job.locator('#first_name')).toHaveValue('Asha', { timeout: 15_000 });
  await expect(job.locator('#email')).toHaveValue('asha@example.com');
});

test('a page RADAR could not take says why, and the icon tries again', async () => {
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const job = await visit(JOB);
  const id = await fillPage(job);
  await expect.poll(() => said(radar, 'adopt')).toHaveLength(1);
  await tell(radar, { type: 'adopt-failed', tabId: id, error: 'sign in first' });
  await expect.poll(async () => (await entryOf(id)).error).toBe('sign in first');
  await fillPage(job);
  await expect.poll(() => said(radar, 'adopt')).toHaveLength(2);
  expect((await entryOf(id)).error).toBe(null);
});

test('a dashboard still loading when the icon is pressed gets the page once it listens', async () => {
  const radar = await visit(RADAR_DASHBOARD); // its bridge answers, but nothing on the page listens yet
  const job = await visit(JOB);
  const id = await fillPage(job);
  await listen(radar);
  await expect.poll(() => said(radar, 'adopt')).toMatchObject([{ tabId: id }]);
  // Taken: a later ping does not hand it over a second time.
  await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url: JOB, tabId: id });
  await expect.poll(async () => (await entryOf(id)).matchId).toBe('m1');
  await tell(radar, { type: 'ping' });
  await expect.poll(async () => (await said(radar, 'pong')).length).toBeGreaterThan(1);
  expect(await said(radar, 'adopt')).toHaveLength(1);
});

test("Ashby's resume box accepts video files and still gets the resume", async () => {
  const { job } = await hack(
    `${NAME}<label for="t">Transcript</label><input id="t" type="file" required><p>Have you built a video player?</p>
      <textarea></textarea><div class="_fieldEntry"><label class="_required" for="r">Resume</label>
      <input id="r" type="file" required accept="application/pdf,.pdf,image/*,video/*,audio/*"></div>`,
    [ME],
    { resume: PDF },
  );
  await expect(job.locator('#name')).toHaveValue('Shailesh Upadhyay', { timeout: 15_000 });
  expect(await job.locator('#r').evaluate((i: HTMLInputElement) => i.files?.[0]?.name)).toBe(
    'Shailesh_Upadhyay_Resume.pdf',
  );
});

test('an upload that asks for a Loom is left alone', async () => {
  const { job } = await hack(
    `${NAME}<div><label for="v">Intro</label><p>Upload a short Loom</p><input id="v" type="file" required></div>`,
    [ME],
  );
  await expect(job.locator('.hud')).toContainText('wants a recorded video', { timeout: 15_000 });
  await expect(job.locator('#name')).toHaveValue('');
});

test('"if yes" details are filled only under a Yes', async () => {
  const ask = (n: number) => `<label for="q${n}">Question ${n}?</label>
    <select id="q${n}" name="q${n}" required><option value="">Select</option><option>Yes</option><option>No</option></select>
    <label for="d${n}">If yes, please provide details ${n}</label><textarea id="d${n}" name="d${n}"></textarea>`;
  const say = (name: string, label: string, value: string) => ({ name, label, value });
  const { job } = await hack(`${NAME}${ask(1)}${ask(2)}<input type="file" id="resume">`, [
    ME,
    say('q1', 'Question 1?', 'No'),
    say('d1', 'If yes, please provide details 1', 'wrong'),
    say('q2', 'Question 2?', 'Yes'),
    say('d2', 'If yes, please provide details 2', 'right'),
  ]);
  await expect(job.locator('#d2')).toHaveValue('right', { timeout: 15_000 });
  await expect(job.locator('#q1')).toHaveValue('No');
  await expect(job.locator('#d1')).toHaveValue('');
});

test('a numbers-only pay box gets the number alone', async () => {
  const { job } = await hack(
    `${NAME}<label for="c">Current CTC</label><input id="c" name="c" inputmode="decimal">
      <label for="e">Expected CTC</label><input id="e" name="e"><input type="file" id="resume">`,
    [
      ME,
      { name: 'c', label: 'Current CTC', value: '3.84 LPA (INR 3,84,000 a year)' },
      { name: 'e', label: 'Expected CTC', value: '15 LPA (INR 15,00,000 a year)' },
    ],
  );
  await expect(job.locator('#e')).toHaveValue('15 LPA (INR 15,00,000 a year)', { timeout: 15_000 });
  await expect(job.locator('#c')).toHaveValue('3.84');
});

test('a form that asks for no AI help: facts in, the writing under NEEDS YOU, the fuse waits', async () => {
  const { job } = await hack(
    `${NAME}<label for="w">Why us? (Please avoid AI-generated responses)</label><textarea id="w" name="w"></textarea>
      <input type="file" id="resume">`,
    [ME, { name: 'w', label: 'Why us? (Please avoid AI-generated responses)', value: 'written', ai: true }],
    { resume: PDF, asked: ['Why us? (Please avoid AI-generated responses)'] },
  );
  await expect(job.locator('#name')).toHaveValue('Shailesh Upadhyay', { timeout: 15_000 });
  await expect(job.locator('.hud .list')).toContainText('Why us?', { timeout: 15_000 });
  await expect(job.locator('.hud')).toContainText('fuse waits', { timeout: 15_000 });
  await expect(job.locator('#w')).toHaveValue('');
});

test('a pay question is never answered like a consent', async () => {
  const label = 'What are your expectations in terms of compensation?';
  const { job } = await hack(
    `${NAME}<label for="p">${label}</label><input id="p" name="p" required><input type="file" id="resume">`,
    [ME],
    { resume: PDF, asked: [label] },
  );
  await expect(job.locator('.hud')).toContainText('fuse waits', { timeout: 15_000 });
  await expect(job.locator('#p')).toHaveValue('');
});

test('a reload of the extension keeps the panel and the answers on every open form', async () => {
  const { job, id } = await hack(
    `${NAME}<label for="why">Why us?</label><textarea id="why" required></textarea>
    <input type="file" id="resume">`,
    [ME],
    { asked: ['Why us?'] },
  );
  await expect(job.locator('#name')).toHaveValue('Shailesh Upadhyay', { timeout: 15_000 });
  const other = await visit(JOB + 'other');
  await worker.evaluate((t) => write(t, { packet: null, version: 0, done: false, matchId: 'm2' }), await tabId(other));
  await reloadExtension();
  // Every open form tab shows the bar, in front or not; the panel that was cut off is gone.
  const bars = [job, other].map((p) => p.getByText('RADAR updated · click to re-attach'));
  for (const bar of bars) await expect(bar).toHaveCount(1);
  await expect.poll(() => panels(job)).toBe(0);
  await job.locator('#why').evaluate((el: HTMLTextAreaElement) => (el.value = 'typed by hand'));

  await job.bringToFront();
  await bars[0].click();
  await expect.poll(() => panels(job)).toBe(1);
  await expect(bars[0]).toHaveCount(0);
  await expect(job.locator('.hud')).toContainText('1 fields filled');
  await expect(job.locator('#why')).toHaveValue('typed by hand'); // the page was not reloaded
  await expect(bars[1]).toHaveCount(1); // the other tab waits for its own click
  expect((await entryOf(id)).packet.fields).toHaveLength(1);

  // The worker going to sleep and waking is no reload: no bar over a live panel.
  await worker.evaluate(() => reattachForms());
  await job.waitForTimeout(500);
  await expect(bars[0]).toHaveCount(0);
});

test('a NEEDS YOU answer is saved on change and on leaving the box, not only on Enter', async () => {
  const { radar, job } = await hack(
    `${NAME}<label for="a">Favourite tool?</label><input id="a" required>
     <label for="b">Favourite editor?</label><input id="b" required>
     <label for="c">Favourite shell?</label><input id="c" required><input type="file" id="resume">`,
    [ME],
    { asked: ['Favourite tool?', 'Favourite editor?', 'Favourite shell?'] },
  );
  const box = (label: string) => job.locator('.list > div', { hasText: label }).locator('input');
  const learned = async () => (await said(radar, 'learn')).map(({ question, answer }) => [question, answer]);

  await box('Favourite tool?').pressSequentially('Docker');
  await job.locator('#b').focus(); // left the box, no Enter
  await expect(job.locator('#a')).toHaveValue('Docker');
  await expect.poll(learned).toEqual([['Favourite tool?', 'Docker']]);

  // A tool that answers for you sets the value and fires change.
  await box('Favourite editor?').evaluate((el: HTMLInputElement) => {
    el.value = 'VS Code';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(job.locator('#b')).toHaveValue('VS Code');
  await expect.poll(async () => (await learned()).length).toBe(2); // each answer once

  // With every RADAR tab closed the answer waits, and goes to the next one that opens.
  await radar.close();
  await box('Favourite shell?').pressSequentially('bash');
  await job.locator('#b').focus();
  await expect(job.locator('.hud')).toContainText('RADAR learns it when you next open RADAR');
  const next = await visit(RADAR_DASHBOARD);
  await listen(next);
  await tell(next, { type: 'pending-adopt' });
  await expect.poll(async () => (await said(next, 'learn')).map((e) => e.answer)).toEqual(['bash']);
});

test('closing a form tab tells RADAR it was filled, also after more questions and with the job page still open', async () => {
  const { radar, job, id } = await hack(
    `${NAME}<label for="a">Favourite tool?</label><input id="a" required><input type="file" id="resume">`,
    [ME],
  );
  await expect.poll(async () => (await said(radar, 'questions')).length, { timeout: 20_000 }).toBeGreaterThan(0);
  const [asked] = await said(radar, 'questions');
  const more = { id: asked.id, packet: { radar: 1, job: 'Acme', fields: [{ ...asked.fields![0], value: 'Docker' }] } };
  await tell(radar, { type: 'arm', matchId: 'm1', more });
  // The report after the questions has no lines of its own.
  await expect.poll(async () => (await entryOf(id)).report?.lines?.length, { timeout: 20_000 }).toBe(0);
  const page = await visit(JOB + 'posting');
  await worker.evaluate(
    async ([t, from]) => {
      const entry = (await chrome.storage.local.get('tab:' + from))['tab:' + from];
      await write(t, { ...entry, report: null, filled: false });
    },
    [await tabId(page), id],
  );
  await job.close();
  await expect
    .poll(() =>
      worker.evaluate(async () => {
        const all = Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('tab:'));
        return all.map(([, v]) => (v as { filled?: boolean }).filled);
      }),
    )
    .toEqual([true]);
  expect(await said(radar, 'closed')).toEqual([]);
  await page.close();
  await expect.poll(() => said(radar, 'closed')).toMatchObject([{ matchId: 'm1', filled: 1 }]);
});

test('a form tab closed with no form opened is told to Recon when no dashboard is open, and one RADAR closes is not', async () => {
  const { radar, job, id } = await hack('<p>About the job</p>', [ME]);
  await expect.poll(async () => (await entryOf(id)).packet?.fields?.length).toBe(1);
  await radar.close(); // the dashboard that started it is gone
  const recon = await visit('https://radar-jobs.tech/recon');
  await listen(recon);
  await job.close();
  await expect.poll(() => said(recon, 'closed')).toMatchObject([{ matchId: 'm1', filled: 0 }]);

  const second = await hack('<p>About the job</p>', [ME]);
  await expect.poll(async () => (await entryOf(second.id)).packet?.fields?.length).toBe(1);
  const closed = second.job.waitForEvent('close');
  await tell(second.radar, { type: 'close', matchId: 'm1' });
  await closed;
  await second.radar.waitForTimeout(500);
  expect(await said(second.radar, 'closed')).toEqual([]);
});

test("SmartRecruiters' city list closes on a pick, and +91 is not typed twice", async () => {
  const { job } = await hack(
    `${NAME}<div id="city"></div><div id="phone"></div>
     <div><label for="alt">Mobile</label><span>+91</span><input id="alt" name="alt" type="tel"></div>
     <input type="file" id="resume">`,
    [ME],
    { asked: ['City', 'Phone number', 'Mobile'] },
  );
  // Built as SmartRecruiters does: the list in its own shadow root, the picking heard on the component around it.
  await job.evaluate(() => {
    const part = (at: Element, tag: string, html: string) => {
      const host = at.appendChild(document.createElement(tag));
      host.attachShadow({ mode: 'open' }).innerHTML = html;
      return host;
    };
    const city = part(document.querySelector('#city')!, 'spl-autocomplete', '<input id="c"><div id="list"></div>');
    city.setAttribute('label', 'City');
    const input = city.shadowRoot!.querySelector('input')!;
    const list = city.shadowRoot!.querySelector('#list')!;
    let picked = '';
    input.addEventListener('input', () => {
      const typed = input.value.toLowerCase();
      list.innerHTML = '';
      for (const name of ['Chandigarh, Chandigarh, India', 'Mohali, Punjab, India'])
        if (typed && name.toLowerCase().startsWith(typed.split(',')[0]))
          part(list, 'spl-option', `<div role="option">${name}</div>`);
    });
    city.addEventListener('click', (e) => {
      const option = e.composedPath().find((n) => (n as Element).getAttribute?.('role') === 'option') as Element;
      if (!option) return;
      picked = input.value = option.textContent!;
      list.innerHTML = '';
    });
    input.addEventListener('blur', () => setTimeout(() => (input.value = picked), 100));
    const phone = part(
      document.querySelector('#phone')!,
      'spl-phone',
      '<button type="button" class="picker"></button><input type="tel" aria-label="Phone number">',
    );
    part(phone.shadowRoot!.querySelector('button')!, 'spl-flag', '<span>+91</span>');
  });
  const radar = ctx.pages().find((p) => p.url() === RADAR_DASHBOARD)!;
  const fields = [
    { name: 'x1', label: 'City', type: 'text', required: true, value: 'Kharar' },
    { name: 'x2', label: 'Phone number', type: 'tel', required: true, value: '+919792263924' },
    { name: 'alt', label: 'Mobile', type: 'tel', required: true, value: '+919792263924' },
  ];
  await tell(radar, { type: 'arm', matchId: 'm1', packet: { radar: 1, job: 'Acme', fields } });
  await expect(job.locator('#phone input')).toHaveValue('9792263924', { timeout: 40_000 });
  await expect(job.locator('#alt')).toHaveValue('9792263924', { timeout: 20_000 });
  await expect(job.locator('#city input')).toHaveValue('Chandigarh, Chandigarh, India', { timeout: 20_000 });
  await expect(job.locator('#city [role="option"]')).toHaveCount(0);
});

test('education dates are asked as education, and a month and a year go into their own boxes', async () => {
  const month = (id: string) =>
    `<select id="${id}" name="${id}"><option value="">Select</option><option>May</option><option>August</option></select>`;
  const { radar, job } = await hack(
    `${NAME}<label for="t">Job title</label><input id="t" value="Engineer">
     <label for="j">Start date year</label><input id="j" type="number">
     <label for="s">School</label><input id="s" value="Chandigarh University">
     <label for="sm">Start date month</label>${month('sm')}<label for="sy">Start date year</label><input id="sy" type="number">
     <label for="em">End date month</label>${month('em')}<label for="ey">End date year</label><input id="ey" type="number">
     <input type="file" id="resume">`,
    [ME],
  );
  await expect.poll(async () => (await said(radar, 'questions')).length, { timeout: 20_000 }).toBeGreaterThan(0);
  const [asked] = await said(radar, 'questions');
  expect(asked.fields!.map((f) => f.label)).toEqual([
    'Employment: Start date year',
    'Education: Start date month',
    'Education: Start date year',
    'Education: End date month',
    'Education: End date year',
  ]);
  const values = ['', 'August', '2022', 'May', '2026'];
  const fields = asked.fields!.map((f, i) => ({ ...f, value: values[i] }));
  await tell(radar, { type: 'arm', matchId: 'm1', more: { id: asked.id, packet: { radar: 1, job: 'Acme', fields } } });
  await expect(job.locator('#ey')).toHaveValue('2026', { timeout: 20_000 });
  await expect(job.locator('#sm')).toHaveValue('August');
  await expect(job.locator('#sy')).toHaveValue('2022');
  await expect(job.locator('#em')).toHaveValue('May');
  await expect(job.locator('#j')).toHaveValue('');
});

test('twelve HACK tabs each show their panel, also after the page re-renders', async () => {
  test.setTimeout(180_000);
  await ctx.route(/\/f\d+$/, (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<main><form>${NAME}<input type="file" id="resume"><button>Submit application</button></form></main>`,
    }),
  );
  // The panel was dragged on this site before: every tab puts it back there.
  const seed = await visit(JOB + 'seed');
  await seed.evaluate(() => localStorage.setItem('radar-hud-pos', JSON.stringify({ x: 700, y: 300 })));
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const fields = [{ type: 'text', required: true, ...ME }];
  // A tab the extension opens loads before Playwright can route it (no network here), so each is loaded once more.
  for (let i = 1; i <= 12; i++) {
    const opened = ctx.waitForEvent('page');
    await tell(radar, {
      type: 'launch',
      matchId: 'm' + i,
      tailoredId: null,
      url: JOB + 'f' + i,
      packet: { radar: 1, job: 'Job ' + i, fields, asked: [] },
    });
    await (await opened).goto(JOB + 'f' + i);
  }
  const forms = ctx.pages().filter((p) => /\/f\d+$/.test(p.url()));
  const shown = (p: Page) =>
    p.evaluate(() => {
      const host = document.querySelector('[data-radar-hud]');
      if (!host) return 'none';
      const r = host.shadowRoot!.querySelector('.hud')!.getBoundingClientRect();
      if (!r.width || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < 0 || r.top < 0)
        return 'off screen ' + JSON.stringify([r.left, r.top, innerWidth, innerHeight]);
      return document.elementFromPoint(r.left + r.width / 2, r.top + 10) === host ? 'ok' : 'covered';
    });
  for (const p of forms) {
    await p.bringToFront();
    await expect.poll(() => shown(p), { timeout: 30_000 }).toBe('ok');
  }
  // A framework that renders the whole page again (SmartRecruiters' Angular, Greenhouse's Remix).
  for (const p of forms.slice(0, 3)) {
    await p.bringToFront();
    await p.evaluate(() =>
      document.documentElement.replaceChildren(document.createElement('head'), document.createElement('body')),
    );
    await expect.poll(() => shown(p), { timeout: 5_000 }).toBe('ok');
    // Hidden by the page, covered by its own modal dialog, or a second panel left by a dead copy.
    await p.evaluate(() => {
      const host = document.querySelector<HTMLElement>('[data-radar-hud]')!;
      host.style.display = 'none';
      host.hidden = true;
      const dialog = document.body.appendChild(document.createElement('div'));
      dialog.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff';
    });
    await expect.poll(() => shown(p), { timeout: 5_000 }).toBe('ok');
    expect(await p.locator('[data-radar-hud]').count()).toBe(1);
  }
});

const SR_FORM = 'https://jobs.smartrecruiters.com/oneclick-ui/company/CERN/publication/60f3dd10';
/** HACK on SmartRecruiters' one-click form (the copy in ./smartrecruiters.ts), with these extras in the packet. */
test('a panel left in its corner stays there when the window is resized or its tab is shown again', async () => {
  const { job } = await hack(`${NAME}<input type="file" id="resume">`, [ME]);
  const gaps = () =>
    job.evaluate(() => {
      const r = document.querySelector('[data-radar-hud]')?.getBoundingClientRect();
      return (
        r && { right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), fits: r.top >= 0 }
      );
    });
  const corner = { right: 16, bottom: 16, fits: true };
  await expect.poll(gaps, { timeout: 15_000 }).toEqual(corner);
  await job.setViewportSize({ width: 1100, height: 430 });
  await job.waitForTimeout(300);
  expect(await gaps()).toEqual(corner);
  await job.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await job.waitForTimeout(300);
  expect(await gaps()).toEqual(corner);
});

test('on a phone-width window the panel is a sheet across the bottom', async () => {
  const { job } = await hack(`${NAME}<input type="file" id="resume">`, [ME]);
  await job.setViewportSize({ width: 390, height: 780 });
  const sheet = () =>
    job.evaluate(() => {
      const hud = document.querySelector('[data-radar-hud]')?.shadowRoot?.querySelector('.hud');
      if (!hud) return null;
      const r = hud.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        width: Math.round(r.width),
        low: r.bottom > innerHeight - 40,
        short: r.height <= innerHeight * 0.6 + 1,
      };
    });
  await expect.poll(sheet, { timeout: 15_000 }).toEqual({ left: 0, width: 390, low: true, short: true });
});

const hackSr = async (opts: { history?: boolean; parsed?: boolean }, packet: object = {}) => {
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const job = await visit(SR_FORM);
  await job.evaluate(buildSmartRecruiters, opts);
  const id = await fillPage(job);
  await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url: SR_FORM, tabId: id });
  const answers = { 'First name': 'Shailesh', 'Last name': 'Upadhyay', Email: 'me@example.com', City: 'Kharar' };
  const fields = [
    ...Object.entries(answers).map(([label, value]) => ({ name: label, label, type: 'text', required: true, value })),
    { name: 'tel', label: 'Phone number', type: 'tel', required: true, value: '+919792263924' },
  ];
  const asked = fields.map((f) => f.label);
  await tell(radar, { type: 'arm', matchId: 'm1', packet: { radar: 1, job: 'CERN', fields, asked, ...packet } });
  const sr = () => job.evaluate(() => (window as unknown as SrWindow).sr);
  return { radar, job, sr };
};

test('SmartRecruiters page 1: the city is picked, India +91 is set once, and Next is reachable', async () => {
  test.setTimeout(120_000);
  const { job, sr } = await hackSr({});
  await expect(job.locator('spl-phone-field input[type=tel]')).toHaveValue('9792263924', { timeout: 60_000 });
  await expect(job.locator('spl-select')).toHaveAttribute('value', 'IN');
  // Kharar is not in the list: Chandigarh is picked from it, never left as typed text.
  await expect(job.locator('spl-autocomplete[label="City"] input')).toHaveValue('Chandigarh, India', {
    timeout: 60_000,
  });
  await expect(job.locator('spl-autocomplete[label="City"] [role="option"]')).toHaveCount(0);
  // The dial-code list was opened once and is left alone from then on, whatever is clicked on the page.
  await job.locator('main').click({ position: { x: 5, y: 5 } });
  await job.waitForTimeout(5000);
  expect((await sr()).codeOpens).toBe(1);
  await expect(job.locator('spl-select button')).toHaveAttribute('aria-expanded', 'false');
  // The panel stands clear of the form's own Next.
  const over = await job.evaluate(() => {
    const next = document.querySelector('oc-nav-first-page spl-button')!.getBoundingClientRect();
    const hud = document.querySelector('[data-radar-hud]')!.shadowRoot!.querySelector('.hud')!.getBoundingClientRect();
    return next.right > hud.left && next.left < hud.right && next.bottom > hud.top && next.top < hud.bottom;
  });
  expect(over).toBe(false);
  // The panel's SUBMIT presses that Next; page 2's privacy declaration is left unticked.
  await job.locator('[data-act="submit"]').click();
  await expect.poll(() => job.evaluate(() => location.pathname)).toMatch(/\/screening$/);
  expect((await sr()).error).toBe('');
  await job.waitForTimeout(8000);
  await expect(job.locator('spl-checkbox input')).not.toBeChecked();
  await expect.poll(() => panels(job)).toBe(1);
});

test('SmartRecruiters Experience and Education: missing entries are added in the page form, none is deleted', async () => {
  test.setTimeout(180_000);
  const work = (title: string, company: string, city: string, from: string, to: string) => ({
    ...{ title, company, city, from, to, current: !to },
    description: `Worked as ${title} at ${company}.`,
  });
  const history = {
    experience: [
      work('AI Engineer', 'WebVory', 'Mohali', '2026-06', ''),
      work('AI Full-Stack Developer', 'Devine Child Development Centre', 'Gurugram', '2026-01', '2026-05'),
      work('NLP Engineer', 'IOTA', '', '2024-02', '2024-04'),
    ],
    education: [
      {
        ...{ school: 'Chandigarh University', degree: 'B.E.', major: 'Computer Science Engineering (AI/ML)' },
        ...{ city: 'Mohali', from: '2022-08', to: '2026-05', description: '' },
      },
    ],
  };
  const { job, sr } = await hackSr({ history: true, parsed: true }, { history });
  await expect.poll(async () => (await sr()).saved.length, { timeout: 120_000 }).toBe(4);
  const { saved, trashed } = await sr();
  // IOTA was already on the page: it is kept, and not added a second time.
  expect(saved.map((s) => s.values.Company || s.values.Institution)).toEqual([
    'IOTA',
    'WebVory',
    'Devine Child Development Centre',
    'Chandigarh University',
  ]);
  expect(saved[1].values).toEqual({
    Title: 'AI Engineer',
    Company: 'WebVory',
    'Office location': 'Mohali, Punjab, India',
    Description: 'Worked as AI Engineer at WebVory.',
    From: 'Jun 2026',
    To: 'Present',
  });
  expect(saved[2].values).toMatchObject({
    Title: 'AI Full-Stack Developer',
    'Office location': 'Gurugram, Haryana, India',
    From: 'Jan 2026',
    To: 'May 2026',
  });
  expect(saved[3].values).toEqual({
    Institution: 'Chandigarh University',
    Major: 'Computer Science Engineering (AI/ML)',
    Degree: 'B.E.',
    'School location': 'Mohali, Punjab, India',
    Description: '',
    From: 'Aug 2022',
    To: 'May 2026',
  });
  expect(trashed).toBe(0);
  await expect(job.locator('oc-experience-edit-form, oc-education-edit-form')).toHaveCount(0);
  await expect(job.locator('.hud')).toContainText('education added: B.E., Chandigarh University');
  // With its entries in, page 1 goes through.
  await expect(job.locator('spl-phone-field input[type=tel]')).toHaveValue('9792263924', { timeout: 60_000 });
  await expect(job.locator('spl-autocomplete[label="City"] input')).toHaveValue('Chandigarh, India', {
    timeout: 60_000,
  });
  await job.locator('[data-act="submit"]').click();
  await expect.poll(() => job.evaluate(() => location.pathname)).toMatch(/\/screening$/);
  expect((await sr()).saved).toHaveLength(4);
});

test('an expired SmartRecruiters posting is reported, though its words sit in a web component and come late', async () => {
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const job = await visit(SR_FORM);
  const id = await fillPage(job);
  await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url: SR_FORM, tabId: id });
  await tell(radar, { type: 'arm', matchId: 'm1', packet: { radar: 1, job: 'Nielsen', fields: [], asked: [] } });
  await expect(job.locator('.hud')).toContainText('no form here yet', { timeout: 20_000 });
  await job.evaluate(() => {
    document.body.innerHTML = '';
    const title = document.body.appendChild(document.createElement('spl-typography-title'));
    title.attachShadow({ mode: 'open' }).innerHTML = '<h3><slot></slot></h3>';
    title.textContent = 'Sorry, this job has expired';
  });
  await expect.poll(async () => (await said(radar, 'gone')).length, { timeout: 20_000 }).toBe(1);
  await expect(job.locator('.hud')).toContainText('POSTING GONE');
});

test('an answer taught in the panel is filled again after the page reloads', async () => {
  const url = JOB + 'taught';
  const form = `<form>${NAME}<label for="c">City</label><input id="c" required>
    <input type="file" id="resume"><button>Submit application</button></form>`;
  await ctx.route(url, (r) => r.fulfill({ contentType: 'text/html', body: form }));
  const radar = await visit(RADAR_DASHBOARD);
  await listen(radar);
  const job = await visit(url);
  const id = await fillPage(job);
  await tell(radar, { type: 'launch', matchId: 'm1', tailoredId: null, url, tabId: id });
  const fields = [{ type: 'text', required: true, ...ME }];
  await tell(radar, { type: 'arm', matchId: 'm1', packet: { radar: 1, job: 'Acme', fields, asked: ['Name', 'City'] } });
  const box = job.locator('.list > div', { hasText: 'City' }).locator('input');
  await box.pressSequentially('Chandigarh, India');
  await box.press('Enter');
  await expect(job.locator('#c')).toHaveValue('Chandigarh, India');
  await expect.poll(async () => (await said(radar, 'learn')).length).toBe(1);
  await job.reload();
  await expect(job.locator('#c')).toHaveValue('Chandigarh, India', { timeout: 20_000 });
  await expect(job.locator('#name')).toHaveValue('Shailesh Upadhyay');
});

test('NEEDS YOU shows every open question, and a box is never on screen without its own label', async () => {
  const ask = (id: string, text: string) => `<label for="${id}">${text}</label><input id="${id}" required>`;
  const questions = [
    'Describe a time you chose containers over virtual machines, and what you would do differently today',
    'Describe your experience with scripting languages such as Python or Bash in production systems',
    'Which monitoring stack have you run?',
    'Favourite shell?',
    'Favourite editor?',
  ];
  const { job } = await hack(
    `${NAME}${questions.map((q, i) => ask('q' + i, q)).join('')}<input type="file" id="resume">`,
    [ME],
    { asked: questions },
  );
  await expect(job.locator('.list > div')).toHaveCount(5, { timeout: 20_000 });
  // Each box names its question, so a tool that types for you cannot take one for another.
  await expect(job.locator('.list input').nth(1)).toHaveAttribute('aria-label', 'Answer to: ' + questions[1]);
  // On a roomy screen all five show at once.
  // A box counts when you can click it; its label must then be whole, inside the list.
  const whole = () =>
    job.evaluate(() => {
      const root = document.querySelector('[data-radar-hud]')!.shadowRoot!;
      const list = root.querySelector('.list')!.getBoundingClientRect();
      const seen = (el: Element) => {
        const r = el.getBoundingClientRect();
        const y = (r.top + r.bottom) / 2;
        return y > list.top && y < list.bottom && root.elementFromPoint((r.left + r.right) / 2, y) === el;
      };
      const inside = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.top >= list.top - 1 && r.bottom <= list.bottom + 1;
      };
      const items = [...root.querySelectorAll('.list > div')];
      return {
        boxes: items.filter((i) => seen(i.querySelector('input')!)).length,
        orphans: items.filter((i) => seen(i.querySelector('input')!) && !inside(i.querySelector('.jump')!)).length,
      };
    });
  await job.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(whole).toEqual({ boxes: 5, orphans: 0 });
  // On a short one the list scrolls, and wherever it stops, a box in view has its label in view.
  await job.setViewportSize({ width: 1280, height: 430 });
  // The panel still fits the window, with its SUBMIT in reach, and the list is what scrolls.
  await expect
    .poll(() =>
      job.evaluate(() => {
        const root = document.querySelector('[data-radar-hud]')!.shadowRoot!;
        const list = root.querySelector('.list')!;
        const go = root.querySelector('[data-act="submit"]')!.getBoundingClientRect();
        return go.bottom <= innerHeight && go.top >= 0 && list.scrollHeight > list.clientHeight;
      }),
    )
    .toBe(true);
  for (const top of [0, 37, 70, 95, 130, 160, 400]) {
    await job.locator('.list').evaluate((el, y) => el.scrollTo({ top: y, behavior: 'instant' }), top);
    await job.waitForTimeout(150);
    const seen = await whole();
    expect(seen.boxes).toBeGreaterThan(0);
    expect(seen.orphans).toBe(0);
  }
});

test('an answer RADAR filled that you correct in the form is learned when you leave the field', async () => {
  const { radar, job } = await hack(
    `${NAME}<label for="ctc">Current CTC (LPA)</label><input id="ctc" required>
     <label for="city">City</label><input id="city" required><input type="file" id="resume">`,
    [ME, { name: 'ctc', label: 'Current CTC (LPA)', value: '4.5' }, { name: 'city', label: 'City', value: 'Kharar' }],
  );
  await expect(job.locator('#ctc')).toHaveValue('4.5', { timeout: 15_000 });
  const learned = async () => (await said(radar, 'learn')).map(({ question, answer }) => [question, answer]);
  // Looking at a field, or leaving it as RADAR filled it, teaches nothing.
  await job.locator('#city').focus();
  await job.locator('#ctc').focus();
  await job.locator('#ctc').fill('3.84');
  await job.locator('#city').focus();
  await expect.poll(learned).toEqual([['Current CTC (LPA)', '3.84']]);
  await expect(job.locator('.hud')).toContainText('learned your fix for "Current CTC (LPA)"');
  await job.locator('#name').focus();
  await job.waitForTimeout(500);
  expect(await learned()).toHaveLength(1);
});

test('a number box is emptied before the figure goes in, so a box that adds commas takes it once', async () => {
  const { job } = await hack(
    `${NAME}<label for="ctc">Expected CTC (INR)</label><input id="ctc" inputmode="numeric" value="12" required>
     <input type="file" id="resume">`,
    [ME, { name: 'ctc', label: 'Expected CTC (INR)', value: 'INR 15,00,000 a year' }],
    {},
    () => {
      // Like a box that formats at the caret: a value set over an old one is read as typed after it (ProArch).
      const el = document.querySelector<HTMLInputElement>('#ctc')!;
      let last = '12';
      el.addEventListener('input', () => {
        const raw = el.value.replace(/\D/g, '');
        last = raw && last && !raw.startsWith(last) ? last + raw : raw;
        el.value = last.replace(/\B(?=(\d{3})+$)/g, ',');
      });
    },
  );
  await expect(job.locator('#name')).toHaveValue('Shailesh Upadhyay', { timeout: 15_000 });
  await expect(job.locator('#ctc')).toHaveValue('1,500,000');
});

test('consent words go only into a control that offers them, never into a text box or another dropdown', async () => {
  const { job } = await hack(
    `${NAME}
     <label for="res">Name one resource you use to understand new attacks</label><input id="res" required>
     <label for="ds">Please confirm which distributed system you have run in production</label>
     <select id="ds" required><option value="">Select</option><option>Kafka</option><option>Cassandra</option></select>
     <label for="ack">I agree to the terms of this application</label>
     <select id="ack" required><option value="">Select</option><option>Yes</option><option>No</option></select>
     <input type="file" id="resume">`,
    [ME],
    {
      asked: [
        'Name one resource you use to understand new attacks',
        'Please confirm which distributed system you have run in production',
        'I agree to the terms of this application',
      ],
    },
  );
  // A dropdown that offers "Yes" to an acknowledgement is still answered, as before.
  await expect(job.locator('#ack')).toHaveValue('Yes', { timeout: 20_000 });
  await job.waitForTimeout(2500);
  await expect(job.locator('#res')).toHaveValue('');
  await expect(job.locator('#ds')).toHaveValue('');
});

test('a link RADAR filled that the page then alters is put back exactly as saved', async () => {
  const url = 'https://www.linkedin.com/in/shailesh-upadhyay';
  const { job } = await hack(
    `${NAME}<label for="li">LinkedIn URL</label><input id="li" type="url" required><input type="file" id="resume">`,
    [ME, { name: 'li', label: 'LinkedIn URL', value: url }],
    {},
    () => {
      // The page rewrites the box a moment after it is filled, as a resume parser does (Conduct: ".../ia").
      const el = document.querySelector<HTMLInputElement>('#li')!;
      el.addEventListener('change', () => {
        if (document.body.dataset.altered || !/upadhyay$/.test(el.value)) return;
        document.body.dataset.altered = '1';
        setTimeout(() => (el.value += '/ia'), 300);
      });
    },
  );
  await expect(job.locator('body')).toHaveAttribute('data-altered', '1', { timeout: 15_000 });
  await job.waitForTimeout(500);
  await expect(job.locator('#li')).toHaveValue(url, { timeout: 15_000 });
});

test("a Workable form starts clean on its job board too: the site's saved draft goes, nothing else does", async () => {
  for (const url of [
    'https://apply.workable.com/acme/j/0123456789/apply/',
    'https://jobs.workable.com/view/abc/ai-engineer',
  ]) {
    const page = await visit(url);
    await page.evaluate(() => {
      localStorage.setItem('evergreen-persistence-0123456789', '{"CA_1":"3300"}');
      localStorage.setItem('theme', 'dark');
    });
    await page.reload();
    expect(await page.evaluate(() => Object.keys(localStorage)), url).toEqual(['theme']);
  }
});
