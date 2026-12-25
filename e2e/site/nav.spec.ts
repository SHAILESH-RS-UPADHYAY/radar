// The dashboard's navigation. A laptop or a tablet gets the deck, in five looks that take turns: a patch bay, a
// honeycomb, a row of counters, hanging signs and a rail of scopes. A phone gets five sections at the bottom, in four
// looks, and MORE for what that bar has no room for. A look changes when a section is opened, and by itself once
// nobody has touched the page for four minutes. Under the top bar, the status readouts: one line on a phone, one
// strip on a laptop.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { pages, world } from './world';

test.use({ api: world });

const DECKS = ['patch', 'hive', 'odo', 'tags', 'rail'] as const;
const BARS = ['horizon', 'tags', 'scope', 'dossier'] as const;
/** The bar's look after each change of section, from a fresh page: twelve turns, then round again. */
const BAR_TURNS = [
  ...['tags', 'horizon', 'tags', 'horizon', 'scope', 'horizon'],
  ...['tags', 'horizon', 'tags', 'horizon', 'dossier', 'horizon'],
];
/** Every section and page of the deck: the name it is read out by, and the names a look may print. */
const DECK_ITEMS: [spoken: string, ...printed: string[]][] = [
  ['DISCOVERY, 8', 'DISCOVERY', 'DISCOVER'],
  ['THE VAULT, 4', 'THE VAULT', 'VAULT'],
  ['OVERCLOCK (BOOST), 3', 'OVERCLOCK', 'BOOST'],
  ['C2 · OPS, 4', 'C2 · OPS', 'OPS'],
  ['LEVEL UP', 'LEVEL UP'],
  ['OUTREACH', 'OUTREACH'],
  ['RECON, 3', 'RECON'],
  ['ZERO-DAY', 'ZERO-DAY'],
];

const { ready } = pages.find((p) => p.name === 'dashboard')!;
const open = async (page: Page, width: number, height: number, path = '/dashboard') => {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await expect(page.getByText(ready).first()).toBeVisible();
};
// The sections are in the page twice, as the deck and as the bar. This is the one on screen.
const nav = (page: Page) => page.locator('nav[data-tour="tabs"]:visible');
/** The page's root, which carries the names of the two looks in turn. */
const root = (page: Page) => page.locator('.nav-root');
/** Puts the navigation in a look, as a turn does: a look is one attribute on the page's root. */
const wear = async (page: Page, kind: 'deck' | 'bar', look: string) => {
  await root(page).evaluate((el, [name, value]) => el.setAttribute(name, value), ['data-' + kind, look]);
  await settled(page);
};
/** A look's opening and its transitions have played. A loop that only runs under a pointer is not waited for. */
const settled = (page: Page) =>
  nav(page).evaluate(async (el) => {
    const once = el
      .getAnimations({ subtree: true })
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(once.map((a) => a.finished.catch(() => null)));
  });
// The body is asked too: it clips what sticks out sideways (globals.css), and still measures it.
const pageWidth = (page: Page) =>
  page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
/** Every section on screen, left to right in the page's order: the name it prints, its own box, and the boxes of its
 *  name, its number and its icon. `cut`: a name that does not fit its own box. */
const sections = (page: Page) =>
  nav(page)
    .locator('.dk-it, .sec-item')
    .evaluateAll((all) =>
      all.map((item) => {
        const box = (el: Element): Box => {
          const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
          return { left, top, right, bottom, width, height };
        };
        // A look shows its own parts: the others are in the page and take no room.
        const shown = (find: string) =>
          [...item.querySelectorAll<HTMLElement>(find)].find(
            (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
          );
        const name = shown('.dk-name, .dk-short, .sec-name')!;
        const count = shown('.dk-ct, .sec-ct, .dk-reel');
        return {
          spoken: item.getAttribute('aria-label') ?? item.textContent,
          name: name.textContent,
          cut: name.scrollWidth > name.clientWidth + 1,
          box: box(item),
          text: [box(name), ...(count ? [box(count)] : [])],
          icon: box(shown('svg')!),
        };
      }),
    );
const overlap = (a: Box, b: Box) =>
  a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/** Every section is one a thumb or a pointer can hit, nothing of it is off the screen or cut, and no name or number
 *  lies over another. */
const fits = async (page: Page, width: number, height: number) => {
  const all = await sections(page);
  for (const { spoken, box, text, icon, cut } of all) {
    expect(box.width, spoken + ' is wide enough').toBeGreaterThanOrEqual(44);
    expect(box.height, spoken + ' is tall enough').toBeGreaterThanOrEqual(44);
    expect(cut, spoken + ': its name is whole').toBe(false);
    for (const part of [...text, icon]) {
      expect(part.left, spoken).toBeGreaterThanOrEqual(0);
      expect(part.right, spoken).toBeLessThanOrEqual(width);
      expect(part.top, spoken).toBeGreaterThanOrEqual(0);
      expect(part.bottom, spoken).toBeLessThanOrEqual(height);
    }
  }
  const texts = all.flatMap(({ spoken, text }) => text.map((box) => ({ spoken, box })));
  for (const [i, a] of texts.entries())
    for (const b of texts.slice(i + 1))
      expect(overlap(a.box, b.box), `${a.spoken} and ${b.spoken} are apart`).toBe(false);
  expect(await pageWidth(page)).toBe(width);
  return all;
};

/** Nothing of the page lies under the navigation. A band under the top bar, a rail and the honeycomb are asked at the
 *  top of the page. A band at the bottom of the screen is asked at the page's end: there the page has to end over it.
 *  A side column that sticks is asked once more with the page scrolled: it stays under a band and over one. */
const clear = async (page: Page) => {
  const under = await page.evaluate(() => {
    const visible = (el: Element) => el.getClientRects().length > 0;
    const bar = [...document.querySelectorAll('nav[data-tour="tabs"]')].find(visible)!;
    const main = document.querySelector('main')!;
    const edge = bar.getBoundingClientRect();
    const low = getComputedStyle(bar).position === 'fixed' && edge.top > innerHeight / 2;
    const found: string[] = [];
    if (low) {
      scrollTo(0, document.documentElement.scrollHeight);
      const end = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom);
      if (end > bar.getBoundingClientRect().top + 0.5) found.push('the end of the page');
    } else
      for (const panel of [...main.querySelectorAll('.hud-panel')].filter(visible)) {
        const box = panel.getBoundingClientRect();
        if (
          box.left < edge.right - 0.5 &&
          edge.left < box.right - 0.5 &&
          box.top < edge.bottom - 0.5 &&
          edge.top < box.bottom - 0.5
        )
          found.push((panel.textContent ?? '').slice(0, 40));
      }
    const side = [...document.querySelectorAll('.nav-side')].find(
      (column) => visible(column) && getComputedStyle(column).position === 'sticky',
    );
    // A band: as wide as the screen. The honeycomb as a flower becomes one only after the page has scrolled.
    if (side && edge.width > innerWidth * 0.9) {
      scrollTo(0, 600);
      const [column, band] = [side.getBoundingClientRect(), bar.getBoundingClientRect()];
      if (low ? column.bottom > band.top + 0.5 : column.top < band.bottom - 0.5)
        found.push('the side column, scrolled');
    }
    scrollTo(0, 0);
    return found;
  });
  expect(under, 'under the navigation').toEqual([]);
};

// ---- A phone: five sections at the bottom ----

for (const [width, height] of [
  [320, 640],
  [360, 748],
  [412, 915],
] as const)
  test(`a ${width} px phone has five sections at the bottom in all four looks, each one a thumb can hit`, async ({
    page,
  }) => {
    await open(page, width, height);
    await expect(root(page)).toHaveAttribute('data-bar', 'horizon');
    // The top bar holds its controls inside its own padding, the account button included.
    const [left, right] = await page
      .locator('header > div')
      .first()
      .evaluate((row) => {
        const edge = row.getBoundingClientRect();
        const style = getComputedStyle(row);
        return [edge.left + parseFloat(style.paddingLeft), edge.right - parseFloat(style.paddingRight)];
      });
    for (const name of ['RADAR home', 'More', 'Scan now', 'Open user menu']) {
      const control = (await page.locator('header').getByLabel(name, { exact: true }).boundingBox())!;
      expect(control.x, name).toBeGreaterThanOrEqual(left - 0.5);
      expect(control.x + control.width, name).toBeLessThanOrEqual(right + 0.5);
    }
    // PREFERENCES is behind MORE here.
    await expect(page.locator('header').getByRole('link', { name: 'PREFERENCES' })).toBeHidden();

    for (const look of BARS) {
      await wear(page, 'bar', look);
      const all = await fits(page, width, height);
      expect(
        all.map((section) => section.name),
        look,
      ).toEqual(['DISCOVER', 'RECON', 'VAULT', 'BOOST', 'OPS']);
      expect(
        all.map((section) => section.spoken),
        look,
      ).toEqual(['DISCOVER, 8', 'RECON, 3', 'VAULT, 4', 'BOOST, 3', 'OPS, 4']);
      // The bar stands on the screen's bottom edge, and the page keeps as much room for it as it is tall.
      const box = (await nav(page).boundingBox())!;
      expect(box.y + box.height, look).toBe(height);
      const kept = await page.locator('main').evaluate((main) => parseFloat(getComputedStyle(main).paddingBottom) - 32);
      expect(box.height - kept, look + ': room kept under the page').toBeLessThanOrEqual(1);
      await clear(page);
    }
  });

test('each change of section hands the bar to its next look: the horizon every other time, the signs most of the rest', async ({
  page,
}) => {
  await open(page, 360, 748);
  const lit = nav(page).locator('[aria-current="page"]');
  await expect(root(page)).toHaveAttribute('data-bar', 'horizon');
  await expect(lit).toHaveText(/DISCOVER/);

  for (const [i, look] of BAR_TURNS.entries()) {
    const name = i % 2 ? /OPS/ : /VAULT/;
    await nav(page).getByRole('button', { name }).click();
    await expect(root(page), `change ${i + 1}`).toHaveAttribute('data-bar', look);
    await expect(lit).toHaveText(name);
    // The bar never leaves the bottom edge, whatever its height.
    const box = (await nav(page).boundingBox())!;
    expect(box.y + box.height).toBe(748);
  }
  // The section already in view is no change.
  await nav(page).getByRole('button', { name: /OPS/ }).click();
  await expect(root(page)).toHaveAttribute('data-bar', 'horizon');

  // A page of its own is a change too, and the turns go on when the dashboard is opened again.
  await nav(page).getByRole('link', { name: /RECON/ }).click();
  await expect(page).toHaveURL(/\/recon$/);
  await page.goBack();
  await expect(root(page)).toHaveAttribute('data-bar', 'tags');
});

// The sections are the same elements in every look. A navigation that is built anew for each look drops the focus of
// a keyboard and of a screen reader on every change of section.
for (const [width, height, kind, name, next] of [
  [360, 748, 'bar', /VAULT/, 'tags'],
  [1366, 768, 'deck', /THE VAULT/, 'hive'],
] as const)
  test(`at ${width} px the section that was opened keeps the focus while the ${kind} changes look`, async ({
    page,
  }) => {
    await open(page, width, height);
    const vault = nav(page).getByRole('button', { name });
    await vault.focus();
    await page.keyboard.press('Enter');
    await expect(root(page)).toHaveAttribute('data-' + kind, next);
    await expect(nav(page).locator('[aria-current="page"]')).toHaveAccessibleName(name);
    await expect(vault).toBeFocused();
  });

for (const [width, height, kind, name, next] of [
  [360, 748, 'bar', /OPS/, 'tags'],
  [1366, 768, 'deck', /C2 · OPS/, 'hive'],
] as const)
  test(`with motion reduced the ${kind} still changes look when a section is opened, and nothing in it moves`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, height);
    const moving = () =>
      nav(page).evaluate((bar) =>
        [bar, ...bar.querySelectorAll('*')].flatMap((part) =>
          [part, '::before', '::after'].map((at) =>
            typeof at === 'string' ? getComputedStyle(part, at).animationName : getComputedStyle(part).animationName,
          ),
        ),
      );
    expect(new Set(await moving())).toEqual(new Set(['none']));
    await nav(page).getByRole('button', { name }).click();
    await expect(root(page)).toHaveAttribute('data-' + kind, next);
    // A pointer that rests on a section moves nothing either.
    await nav(page).getByRole('button', { name }).hover();
    expect(new Set(await moving())).toEqual(new Set(['none']));
  });

test('four-digit counts on the narrowest phone still fit, in all four looks', async ({ page }) => {
  await open(page, 320, 640);
  // The test account has small lists. A real one can have thousands of jobs in a section.
  await nav(page)
    .locator('.sec-ct')
    .evaluateAll((counts) => counts.forEach((count) => (count.textContent = '2140')));
  for (const look of BARS) {
    await wear(page, 'bar', look);
    await fits(page, 320, 640);
  }
});

// A phone sizes its layout viewport to the page. A page wider than the screen, even for the length of one animation,
// takes everything fixed to the bottom of the screen down with it.
test.describe('on a phone, in a look whose cards tilt or swell as they come', () => {
  test.use({ viewport: { width: 360, height: 748 }, isMobile: true, hasTouch: true });

  for (const id of ['sticker', 'moodboard', 'cottage', 'manga'])
    test(`${id}: a change of section never widens the page or moves the bar off the bottom edge`, async ({ page }) => {
      await page.addInitScript((look) => localStorage.setItem('radar:look', look), id);
      await page.goto('/dashboard');
      await expect(page.getByText(ready).first()).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-look', id);
      // The widest the page gets and the lowest the bar's bottom edge gets, on every frame.
      await page.evaluate(() => {
        const bar = [...document.querySelectorAll('nav[data-tour="tabs"]')].find(
          (nav) => getComputedStyle(nav).position === 'fixed' && nav.getClientRects().length > 0,
        )!;
        const seen = ((window as unknown as { seen: number[] }).seen = [0, 0]);
        const watch = () => {
          seen[0] = Math.max(seen[0], document.documentElement.scrollWidth);
          seen[1] = Math.max(seen[1], Math.round(bar.getBoundingClientRect().bottom));
          requestAnimationFrame(watch);
        };
        watch();
      });
      for (const name of [/VAULT/, /OPS/, /VAULT/]) {
        await nav(page).getByRole('button', { name }).click();
        await expect(nav(page).locator('[aria-current="page"]')).toHaveText(name);
        // Long enough for the loader to go and the cards of the new section to have come in.
        await page.waitForTimeout(1600);
      }
      expect(await page.evaluate(() => (window as unknown as { seen: number[] }).seen)).toEqual([360, 748]);
    });
});

test('on a phone the bar opens a section, and MORE holds what the bar has no room for', async ({ page }) => {
  await open(page, 360, 748);
  await nav(page).getByRole('button', { name: /OPS/ }).click();
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText(/OPS/);
  await expect(root(page)).toHaveAttribute('data-bar', 'tags');

  const more = page.getByRole('button', { name: 'More', exact: true });
  const sheet = page.getByRole('dialog');
  await more.click();
  await expect(sheet.getByRole('link', { name: /ZERO-DAY/ })).toHaveAttribute('href', '/zero-day');
  await expect(sheet.getByRole('link', { name: /OUTREACH/ })).toHaveAttribute('href', '/outreach');
  await expect(sheet.getByRole('link', { name: /PREFERENCES/ })).toHaveAttribute('href', '/settings');
  // Opening the sheet is no change of section.
  await expect(root(page)).toHaveAttribute('data-bar', 'tags');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await sheet.getByRole('button', { name: /LEVEL UP/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Close the gaps, get found' })).toBeVisible();
  // LEVEL UP has no place in the bar while RECON holds one: nothing in the bar is lit, and the horizon's beam is off.
  await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(0);
  await expect(root(page)).toHaveAttribute('data-bar', 'horizon');
  await expect(nav(page).locator('.sec-beam')).toHaveCSS('opacity', '0');
});

test.describe('an account with Recon off', () => {
  test.use({ api: { ...world, '/api/dashboard': { ...(world['/api/dashboard'] as object), recon: null } } });

  test('gets LEVEL UP as the fifth section of the bar', async ({ page }) => {
    await open(page, 360, 748);
    expect((await sections(page)).map((section) => section.name)).toEqual([
      'DISCOVER',
      'VAULT',
      'BOOST',
      'OPS',
      'LEVEL UP',
    ]);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('link', { name: /ZERO-DAY/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /LEVEL UP/ })).toHaveCount(0);
  });

  test('has no RECON in the deck, in any look', async ({ page }) => {
    await open(page, 1366, 768);
    for (const look of DECKS) {
      await wear(page, 'deck', look);
      const all = await fits(page, 1366, 768);
      expect(
        all.map((section) => section.spoken),
        look,
      ).toEqual(DECK_ITEMS.map(([spoken]) => spoken).filter((spoken) => !spoken.startsWith('RECON')));
    }
  });
});

// ---- A tablet and a laptop: the deck ----

for (const [width, height] of [
  [768, 1024],
  [1024, 768],
  [1366, 768],
  [1920, 1080],
] as const)
  test(`at ${width} px every section and page is in the deck, whole and apart, in all five looks`, async ({ page }) => {
    await open(page, width, height);
    await expect(root(page)).toHaveAttribute('data-deck', 'patch');
    // MORE is the phone's: here PREFERENCES has its own place in the top bar.
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeHidden();
    await expect(page.locator('header').getByRole('link', { name: 'PREFERENCES' })).toBeVisible();

    for (const look of DECKS) {
      await wear(page, 'deck', look);
      const all = await fits(page, width, height);
      expect(
        all.map((section) => section.spoken),
        look,
      ).toEqual(DECK_ITEMS.map(([spoken]) => spoken));
      for (const [i, section] of all.entries()) expect(DECK_ITEMS[i].slice(1), look).toContain(section.name);
      await clear(page);
    }
    await expect(nav(page).getByRole('link', { name: /RECON/ })).toHaveAttribute('href', '/recon');
    await expect(nav(page).getByRole('link', { name: /ZERO-DAY/ })).toHaveAttribute('href', '/zero-day');
  });

test("the patch bay's plug sits on the open section's socket, and its box stays inside the cable's run", async ({
  page,
}) => {
  await open(page, 1366, 768);
  await expect(root(page)).toHaveAttribute('data-deck', 'patch');
  await settled(page);
  const at = await nav(page).evaluate((deck) => {
    const box = (sel: string) => deck.querySelector(sel)!.getBoundingClientRect();
    const [plug, wire, socket] = [box('.dk-plug'), box('.dk-wire'), box('[aria-current="page"] .dk-sock')];
    return {
      // The plug's knob is drawn round the right end of its box.
      offSocket: Math.abs(plug.right - (socket.left + socket.width / 2)),
      pastRun: plug.right - wire.right,
      pastScreen: plug.right - innerWidth,
    };
  });
  expect(at.offSocket).toBeLessThan(3);
  // A box that reaches past the run reaches past the screen while a section is added: the page then read as 8 px too
  // wide for a third of a second, which failed the header test two runs in five.
  expect(at.pastRun).toBeLessThanOrEqual(0.5);
  expect(at.pastScreen).toBeLessThanOrEqual(0);
});

test('on a laptop each change of section hands the deck to its next look, and the fifth brings the first one back', async ({
  page,
}) => {
  await open(page, 1366, 768);
  const lit = nav(page).locator('[aria-current="page"]');
  await expect(root(page)).toHaveAttribute('data-deck', 'patch');
  await expect(lit).toHaveAccessibleName(/DISCOVERY/);

  for (const [name, look] of [
    [/THE VAULT/, 'hive'],
    [/OVERCLOCK/, 'odo'],
    [/C2 · OPS/, 'tags'],
    [/LEVEL UP/, 'rail'],
    [/DISCOVERY/, 'patch'],
  ] as const) {
    await nav(page).getByRole('button', { name }).click();
    await expect(root(page)).toHaveAttribute('data-deck', look);
    await expect(lit).toHaveAccessibleName(name);
  }
  // The section already in view is no change.
  await nav(page)
    .getByRole('button', { name: /DISCOVERY/ })
    .click();
  await expect(root(page)).toHaveAttribute('data-deck', 'patch');
  // A page of its own is a change too, and the turns go on when the dashboard is opened again.
  await nav(page)
    .getByRole('link', { name: /ZERO-DAY/ })
    .click();
  await expect(page).toHaveURL(/\/zero-day$/);
  await page.goBack();
  await expect(root(page)).toHaveAttribute('data-deck', 'hive');
});

test('a short wide screen gets the bar, however wide it is', async ({ page }) => {
  await open(page, 800, 400);
  await expect(nav(page)).toHaveClass(/sec-nav/);
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
  for (const look of BARS) {
    await wear(page, 'bar', look);
    await fits(page, 800, 400);
  }
});

// Four minutes: REST_MS in SectionNav.tsx. The page asks every half minute whether it has been left alone that long.
// A toast comes up from the bottom of the screen, where a phone has its bar and a laptop may have its counters.
for (const [kind, width, height, looks] of [
  ['bar', 360, 748, BARS],
  ['deck', 1366, 768, ['odo']],
] as const)
  test(`at ${width} px a toast stands over the ${kind}, in every look that is at the bottom`, async ({ page }) => {
    await open(page, width, height);
    // A save that fails: its toast stays until somebody closes it.
    await page.route('**/api/vault', (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
    );
    await page.getByRole('button', { name: '+ TO VAULT' }).first().click();
    const toast = page.getByRole('alert').filter({ hasText: 'Could not save that change' });
    await expect(toast).toBeVisible();
    for (const look of looks) {
      await wear(page, kind, look);
      const [note, bar] = [(await toast.boundingBox())!, (await nav(page).boundingBox())!];
      expect(bar.y + bar.height, look + ': the navigation is at the bottom').toBeCloseTo(height, 0);
      expect(note.y + note.height, look + ': the toast ends over it').toBeLessThanOrEqual(bar.y);
      expect(note.y, look).toBeGreaterThan(0);
    }
  });

test('a deck nobody touches for four minutes takes its next look by itself, and never under a hand', async ({
  page,
}) => {
  await page.clock.install();
  await open(page, 1366, 768);
  await expect(root(page)).toHaveAttribute('data-deck', 'patch');
  await page.clock.fastForward('03:30');
  await page.waitForTimeout(200);
  await expect(root(page)).toHaveAttribute('data-deck', 'patch');
  await page.clock.fastForward('01:00');
  await expect(root(page)).toHaveAttribute('data-deck', 'hive');

  // Four and a half minutes after that turn the look is due again. A pointer moved a minute ago: it stays.
  await page.clock.fastForward('03:30');
  await page.mouse.move(700, 500);
  await page.mouse.move(720, 520);
  await page.clock.fastForward('01:00');
  await page.waitForTimeout(200);
  await expect(root(page)).toHaveAttribute('data-deck', 'hive');
  // Left alone for four minutes more, it goes on to the next look and to no other.
  await page.clock.fastForward('03:30');
  await expect(root(page)).toHaveAttribute('data-deck', 'odo');
});

test('a bar takes its next look by itself too, but not behind an open sheet and never with motion reduced', async ({
  page,
}) => {
  await page.clock.install();
  await open(page, 360, 748);
  await expect(root(page)).toHaveAttribute('data-bar', 'horizon');
  await page.clock.fastForward('04:30');
  await expect(root(page)).toHaveAttribute('data-bar', 'tags');

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.clock.fastForward('05:00');
  await page.waitForTimeout(200);
  await expect(root(page)).toHaveAttribute('data-bar', 'tags');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.getByText(ready).first()).toBeVisible();
  await expect(root(page)).toHaveAttribute('data-bar', 'horizon');
  await page.clock.fastForward('10:00');
  await page.waitForTimeout(200);
  await expect(root(page)).toHaveAttribute('data-bar', 'horizon');
});

// The honeycomb is a flower at the top of the side column. It gives way to what needs an answer: with a job parked
// above the list it is a row under the top bar, and it becomes that row once the page has scrolled past it.
test.describe('the honeycomb', () => {
  const cells = (page: Page) =>
    nav(page)
      .locator('.dk-it')
      .evaluateAll((all) => all.map((cell) => Math.round(cell.getBoundingClientRect().top)));

  test('is a row while a job is parked above the list', async ({ page }) => {
    await open(page, 1366, 768);
    await expect(page.getByText('NEEDS://YOU')).toBeVisible();
    await wear(page, 'deck', 'hive');
    expect(new Set(await cells(page)).size, 'every cell on one line').toBe(1);
    expect((await nav(page).boundingBox())!.width).toBe(1366);
  });

  test.describe('with nothing parked', () => {
    test.use({ api: { ...world, '/api/autopilot': { ...(world['/api/autopilot'] as object), parked: [] } } });

    test('is a flower beside the list, and a row under the top bar once the page has scrolled', async ({ page }) => {
      await open(page, 1366, 768);
      await expect(page.getByText('NEEDS://YOU')).toBeHidden();
      await wear(page, 'deck', 'hive');
      // Three rows of cells and a narrow box: a flower.
      expect(new Set(await cells(page)).size).toBeGreaterThanOrEqual(3);
      const flower = (await nav(page).boundingBox())!;
      expect(flower.width).toBeLessThan(400);
      // It starts under the status strip, clear of it.
      const strip = (await page.getByText('LAST SCAN').locator('visible=true').locator('xpath=..').boundingBox())!;
      expect(flower.y).toBeGreaterThanOrEqual(strip.y + strip.height);
      await fits(page, 1366, 768);
      await clear(page);
      // DISCOVERY, where a day starts, is the middle of the ring. OUTREACH hangs under it.
      const all = await sections(page);
      const cell = (spoken: string) => all.find((c) => c.spoken === spoken)!.box;
      const [middle, top, low] = [cell('DISCOVERY, 8'), cell('THE VAULT, 4'), cell('LEVEL UP')];
      expect(Math.abs(middle.left + middle.width / 2 - (flower.x + flower.width / 2))).toBeLessThanOrEqual(2);
      expect(Math.abs(middle.top - (top.top + low.top) / 2)).toBeLessThanOrEqual(2);

      await page.mouse.wheel(0, 700);
      await expect(nav(page)).toHaveAttribute('data-stuck', 'true');
      await settled(page);
      expect(new Set(await cells(page)).size, 'every cell on one line').toBe(1);
      const row = (await nav(page).boundingBox())!;
      expect(row.width).toBe(1366);
      // Right under the top bar and its line.
      expect(row.y).toBe((await page.locator('header').first().boundingBox())!.height);

      await page.mouse.wheel(0, -700);
      await expect(nav(page)).not.toHaveAttribute('data-stuck', 'true');
      await settled(page);
      expect(new Set(await cells(page)).size).toBeGreaterThanOrEqual(3);
    });

    // OPS has no side column to stand in.
    test('is a row in a section that has no side column', async ({ page }) => {
      await open(page, 1366, 768);
      await nav(page)
        .getByRole('button', { name: /C2 · OPS/ })
        .click();
      // The section before it has gone, and its side column with it.
      await expect(page.locator('.nav-side')).toHaveCount(0);
      await wear(page, 'deck', 'hive');
      expect(new Set(await cells(page)).size, 'every cell on one line').toBe(1);
      expect((await nav(page).boundingBox())!.width).toBe(1366);
      await clear(page);
    });
  });
});

test('on the rail a pointer or the keyboard brings out the full name and what is inside', async ({ page }) => {
  await open(page, 1366, 768);
  await wear(page, 'deck', 'rail');
  const vault = nav(page).getByRole('button', { name: /THE VAULT/ });
  const card = vault.locator('.dk-fly');
  await expect(card).toHaveCSS('opacity', '0');
  await vault.hover();
  await expect(card).toHaveCSS('opacity', '1');
  await expect(card).toHaveText(/THE VAULT.*Saved jobs you can apply to\./);
  // The card stands on the page, beside the rail.
  const [rail, box] = [(await nav(page).boundingBox())!, (await card.boundingBox())!];
  expect(box.x).toBeGreaterThanOrEqual(rail.x + rail.width);
  expect(box.x + box.width).toBeLessThanOrEqual(1366);

  await page.mouse.move(700, 500);
  await expect(card).toHaveCSS('opacity', '0');
  // Reached with the keyboard: away from the section and back to it.
  await vault.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(vault).toBeFocused();
  await expect(card).toHaveCSS('opacity', '1');
});

// The rail can arrive under a pointer that was on another look's section. That section is the same element, now in
// the rail, and for a moment the browser still takes it for hovered.
test('the rail arrives after a click without its card showing for a moment', async ({ page }) => {
  await open(page, 1366, 768);
  await page.evaluate(() => {
    const seen = { most: 0 };
    Object.assign(window, { seen });
    const watch = () => {
      const card = document.querySelector<HTMLElement>('.nav-root[data-deck="rail"] [data-k="VAULT"] .dk-fly');
      if (card) seen.most = Math.max(seen.most, +getComputedStyle(card).opacity);
      requestAnimationFrame(watch);
    };
    watch();
  });
  // Three changes of section in, the deck is the signs. The next change brings the rail.
  for (const name of [/OVERCLOCK/, /C2 · OPS/, /LEVEL UP/]) await nav(page).getByRole('button', { name }).click();
  await expect(root(page)).toHaveAttribute('data-deck', 'tags');
  await nav(page)
    .getByRole('button', { name: /THE VAULT/ })
    .click();
  await expect(root(page)).toHaveAttribute('data-deck', 'rail');
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as unknown as { seen: { most: number } }).seen.most)).toBeLessThan(0.05);
});

// A look dresses every button of the page: a lift under the pointer, a shadow, round corners. The navigation's
// sections take the look's colours and none of that: each is an object of its own, and a lifted one leaves its place.
for (const id of ['arcade', 'moodboard', 'cottage'])
  test(`${id}: a section of the navigation takes none of the look's lift, shadow or corners`, async ({ page }) => {
    await page.addInitScript((look) => localStorage.setItem('radar:look', look), id);
    const dressed = (name: RegExp) =>
      nav(page)
        .getByRole('button', { name })
        .evaluate((item) => {
          const { translate, scale, rotate, transform, boxShadow, borderTopWidth, borderRadius } =
            getComputedStyle(item);
          return { translate, scale, rotate, transform, boxShadow, borderTopWidth, borderRadius };
        });
    const plain = {
      translate: 'none',
      scale: 'none',
      rotate: 'none',
      transform: 'none',
      boxShadow: 'none',
      borderTopWidth: '0px',
      borderRadius: '0px',
    };
    for (const [width, height, kind, looks, name] of [
      [1366, 768, 'deck', DECKS, /THE VAULT/],
      [360, 748, 'bar', BARS, /VAULT/],
    ] as const) {
      await open(page, width, height);
      await expect(page.locator('html')).toHaveAttribute('data-look', id);
      for (const look of looks) {
        await wear(page, kind, look);
        expect(await dressed(name), `${look} at rest`).toEqual(plain);
        await nav(page).getByRole('button', { name }).hover();
        expect(await dressed(name), `${look} under the pointer`).toEqual(plain);
        await page.mouse.down();
        expect(await dressed(name), `${look} pressed`).toEqual(plain);
        // Let go somewhere else, so nothing opens.
        await page.mouse.move(width / 2, height / 2);
        await page.mouse.up();
      }
    }
  });

// ---- The status readouts ----

test('on a phone the status is one line, and it opens into a list with one edge for names and one for values', async ({
  page,
}) => {
  await open(page, 360, 748);
  const status = page.locator('details', { hasText: 'LINK ACTIVE' });
  const line = status.locator('summary');
  await expect(line).toContainText('LAST SCAN');
  expect((await line.boundingBox())!.height).toBeLessThanOrEqual(48);
  await expect(status.locator('dl')).toBeHidden();

  // A summary opens with the keyboard as well as with a tap.
  await line.focus();
  await page.keyboard.press('Enter');
  const rows = await status.locator('dl').evaluate((list) => {
    const edge = (el: Element) => el.getBoundingClientRect();
    const values = [...list.querySelectorAll('dd')];
    return [...list.querySelectorAll('dt')].map((name, i) => ({
      name: name.textContent,
      nameAt: Math.round(edge(name).left),
      valueAt: Math.round(edge(values[i]).left),
      valueEnd: edge(values[i]).right,
      oneLine: Math.round(edge(name).top) === Math.round(edge(values[i]).top),
    }));
  });
  expect(rows.map((row) => row.name)).toEqual([
    'LAST SCAN',
    'AUTO-VAULT',
    'SIGNALS',
    'NEW 24 H',
    'JOBS REFRESHED',
    'OPERATOR',
  ]);
  expect(new Set(rows.map((row) => row.nameAt)).size, 'names start on one edge').toBe(1);
  expect(new Set(rows.map((row) => row.valueAt)).size, 'values start on one edge').toBe(1);
  for (const row of rows) {
    expect(row.oneLine, row.name + ' and its value share a line').toBe(true);
    expect(row.valueEnd, row.name).toBeLessThanOrEqual(360);
  }
  expect(await pageWidth(page)).toBe(360);
  await page.keyboard.press('Enter');
  await expect(status.locator('dl')).toBeHidden();
});

test('on a laptop the status is one strip on one line', async ({ page }) => {
  await open(page, 1366, 768);
  await expect(page.locator('details', { hasText: 'LINK ACTIVE' })).toBeHidden();
  const tops = await page
    .getByText('LAST SCAN')
    .locator('visible=true')
    .locator('xpath=..')
    .locator('> span')
    .evaluateAll((all) => all.map((readout) => Math.round(readout.getBoundingClientRect().top)));
  expect(tops.length).toBeGreaterThanOrEqual(5);
  expect(new Set(tops).size, 'every readout on one line').toBe(1);
});

// ---- The tour ----

/** The tour's card is on the screen, whole, and not over the control it points at. */
const cardClear = async (page: Page, width: number, height: number, look: string) => {
  // The tour reads its control's place again when the window changes.
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  const card = page.getByRole('dialog').locator('.hud-panel');
  // The card slides to its place.
  await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => null))));
  const [box, bar] = [(await card.boundingBox())!, (await nav(page).boundingBox())!];
  expect(box.x, look).toBeGreaterThanOrEqual(0);
  expect(box.y, look).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, look).toBeLessThanOrEqual(width);
  expect(box.y + box.height, look).toBeLessThanOrEqual(height);
  const apart =
    box.x >= bar.x + bar.width ||
    bar.x >= box.x + box.width ||
    box.y >= bar.y + bar.height ||
    bar.y >= box.y + box.height;
  expect(apart, look + ': the card is beside the navigation, not over it').toBe(true);
};

test("on a phone the tour's card for the bar sits over it in every look, and the tour counts the stops this screen has", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 748 });
  await page.goto('/dashboard?tour=1');
  const tour = page.getByRole('dialog');
  await expect(tour).toHaveAccessibleName('Tour: Your four rooms');
  await expect(tour.getByText('TOUR 1/3')).toBeVisible();
  for (const look of BARS) {
    await wear(page, 'bar', look);
    await cardClear(page, 360, 748, look);
  }

  await tour.getByRole('button', { name: /NEXT/ }).click();
  await expect(tour).toHaveAccessibleName('Tour: Scan now');
  await tour.getByRole('button', { name: /NEXT/ }).click();
  await expect(tour).toHaveAccessibleName('Tour: More');
  await expect(tour.getByText('TOUR 3/3')).toBeVisible();
  await tour.getByRole('button', { name: 'DONE' }).click();
  await expect(tour).toHaveCount(0);
});

test("on a laptop the tour's card stands clear of the deck in every look, and the tour has four stops", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/dashboard?tour=1');
  const tour = page.getByRole('dialog');
  await expect(tour.getByText('TOUR 1/4')).toBeVisible();
  for (const look of DECKS) {
    await wear(page, 'deck', look);
    await cardClear(page, 1366, 768, look);
  }
  for (const name of ['Scan now', 'Zero-Day', 'Preferences']) {
    await tour.getByRole('button', { name: /NEXT/ }).click();
    await expect(tour).toHaveAccessibleName('Tour: ' + name);
  }
  await tour.getByRole('button', { name: 'DONE' }).click();
  await expect(tour).toHaveCount(0);
});
