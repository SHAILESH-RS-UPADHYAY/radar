// The dashboard's sections as pills: five at the bottom of a phone, one row from a tablet up, and MORE for what a
// phone's bar has no room for. Under the top bar, the status readouts: one line on a phone, one strip on a laptop.
import type { Page } from '@playwright/test';
import { expect, test } from './base';
import { pages, world } from './world';

test.use({ api: world });

const { ready } = pages.find((p) => p.name === 'dashboard')!;
const open = async (page: Page, width: number, height: number, path = '/dashboard') => {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await expect(page.getByText(ready).first()).toBeVisible();
};
// The sections are drawn three times, for a laptop, a tablet and a phone. This is the one on screen.
const nav = (page: Page) => page.locator('nav[data-tour="tabs"]:visible');
/** Each pill's name and box, left to right. */
const pills = (page: Page) =>
  nav(page)
    .locator('a, button')
    .evaluateAll((all) =>
      all.map((pill) => {
        const box = pill.getBoundingClientRect();
        const name = pill.lastElementChild!;
        return {
          name: name.textContent,
          top: Math.round(box.top),
          left: box.left,
          right: box.right,
          width: box.width,
          height: box.height,
          label: name.getBoundingClientRect().width,
        };
      }),
    );
const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const [width, height] of [
  [320, 640],
  [360, 748],
  [412, 915],
] as const)
  test(`a ${width} px phone has five pills at the bottom, each one a thumb can hit`, async ({ page }) => {
    await open(page, width, height);
    const bar = await pills(page);
    expect(bar.map((pill) => pill.name)).toEqual(['DISCOVER', 'RECON', 'VAULT', 'BOOST', 'OPS']);
    for (const [i, pill] of bar.entries()) {
      expect(pill.width, pill.name + ' is wide enough').toBeGreaterThanOrEqual(44);
      expect(pill.height, pill.name + ' is tall enough').toBeGreaterThanOrEqual(44);
      // Two pixels a side is the border and a hair of room: less and the name sits on the pill's edge.
      expect(pill.label, pill.name + ' fits its pill').toBeLessThanOrEqual(pill.width - 4);
      if (i) expect(pill.left - bar[i - 1].right, pill.name + ' stands apart').toBeGreaterThanOrEqual(2);
    }
    expect(bar[0].left).toBeGreaterThanOrEqual(0);
    expect(bar[4].right).toBeLessThanOrEqual(width);
    const box = (await nav(page).boundingBox())!;
    expect(box.y + box.height).toBe(height);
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
    expect(await pageWidth(page)).toBe(width);
  });

test('a long count widens its pill and never leaves it', async ({ page }) => {
  await open(page, 360, 748);
  // The test account has small lists. A real one can have hundreds of jobs in a section.
  const inside = await nav(page)
    .locator('button', { hasText: 'OPS' })
    .evaluate((pill) => {
      const chip = pill.querySelector('span span')!;
      chip.textContent = '2140';
      const outer = pill.getBoundingClientRect();
      const count = chip.getBoundingClientRect();
      return count.left >= outer.left && count.right <= outer.right && count.top >= outer.top;
    });
  expect(inside).toBe(true);
  const bar = await pills(page);
  for (const pill of bar) expect(pill.label, pill.name + ' fits its pill').toBeLessThanOrEqual(pill.width - 4);
  expect(bar[4].right).toBeLessThanOrEqual(360);
  expect(await pageWidth(page)).toBe(360);
});

test('on a phone a pill opens its section, and MORE holds what has no pill', async ({ page }) => {
  await open(page, 360, 748);
  await nav(page).getByRole('button', { name: /OPS/ }).click();
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText(/OPS/);

  const more = page.getByRole('button', { name: 'More' });
  const sheet = page.getByRole('dialog');
  await more.click();
  await expect(sheet.getByRole('link', { name: /ZERO-DAY/ })).toHaveAttribute('href', '/zero-day');
  await expect(sheet.getByRole('link', { name: /PREFERENCES/ })).toHaveAttribute('href', '/settings');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await sheet.getByRole('button', { name: /LEVEL UP/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Close the gaps, get found' })).toBeVisible();
  // LEVEL UP has no pill while RECON holds one, so no pill is filled.
  await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(0);
});

test.describe('an account with Recon off', () => {
  test.use({ api: { ...world, '/api/dashboard': { ...(world['/api/dashboard'] as object), recon: null } } });

  test('gets LEVEL UP as the fifth pill', async ({ page }) => {
    await open(page, 360, 748);
    expect((await pills(page)).map((pill) => pill.name)).toEqual(['DISCOVER', 'VAULT', 'BOOST', 'OPS', 'LEVEL UP']);
    await page.getByRole('button', { name: 'More' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('link', { name: /ZERO-DAY/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /LEVEL UP/ })).toHaveCount(0);
  });
});

for (const [width, height] of [
  [768, 1024],
  [1366, 768],
] as const)
  test(`at ${width} px the sections are one row of pills`, async ({ page }) => {
    await open(page, width, height);
    const row = await pills(page);
    expect(row.map((pill) => pill.name)).toEqual([
      'DISCOVERY',
      'THE VAULT',
      'OVERCLOCK',
      'C2 · OPS',
      'LEVEL UP',
      'RECON',
      'ZERO-DAY',
    ]);
    expect(new Set(row.map((pill) => pill.top)).size, 'on one line').toBe(1);
    for (const [i, pill] of row.entries()) {
      expect(pill.height, pill.name + ' is tall enough').toBeGreaterThanOrEqual(44);
      expect(pill.label, pill.name + ' fits its pill').toBeLessThanOrEqual(pill.width - 4);
      if (i) expect(pill.left - row[i - 1].right, pill.name + ' stands apart').toBeGreaterThanOrEqual(2);
    }
    await expect(nav(page).getByRole('link', { name: /RECON/ })).toHaveAttribute('href', '/recon');
    await expect(nav(page).getByRole('link', { name: /ZERO-DAY/ })).toHaveAttribute('href', '/zero-day');
    // The keyboard opens a section too.
    await nav(page)
      .getByRole('button', { name: /OVERCLOCK/ })
      .focus();
    await page.keyboard.press('Enter');
    await expect(nav(page).locator('[aria-current="page"]')).toHaveText(/OVERCLOCK/);
    expect(await pageWidth(page)).toBe(width);
  });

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
  expect(rows.map((row) => row.name)).toEqual(['LAST SCAN', 'AUTO-VAULT', 'SIGNALS', 'JOBS REFRESHED', 'OPERATOR']);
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

test("on a phone the tour's card for the bar sits over it, and the tour counts the stops this screen has", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 748 });
  await page.goto('/dashboard?tour=1');
  const tour = page.getByRole('dialog');
  await expect(tour).toHaveAccessibleName('Tour: Your four rooms');
  await expect(tour.getByText('TOUR 1/3')).toBeVisible();
  const card = (await tour.locator('.hud-panel').boundingBox())!;
  const bar = (await nav(page).boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(bar.y);

  await tour.getByRole('button', { name: /NEXT/ }).click();
  await expect(tour).toHaveAccessibleName('Tour: Scan now');
  await tour.getByRole('button', { name: /NEXT/ }).click();
  await expect(tour).toHaveAccessibleName('Tour: More');
  await expect(tour.getByText('TOUR 3/3')).toBeVisible();
  await tour.getByRole('button', { name: 'DONE' }).click();
  await expect(tour).toHaveCount(0);
});

test('on a laptop the tour has four stops and never the phone one', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/dashboard?tour=1');
  const tour = page.getByRole('dialog');
  await expect(tour.getByText('TOUR 1/4')).toBeVisible();
  for (const name of ['Scan now', 'Zero-Day', 'Preferences']) {
    await tour.getByRole('button', { name: /NEXT/ }).click();
    await expect(tour).toHaveAccessibleName('Tour: ' + name);
  }
  await tour.getByRole('button', { name: 'DONE' }).click();
  await expect(tour).toHaveCount(0);
});
