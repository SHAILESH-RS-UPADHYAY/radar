// Every icon RADAR names, in the page head and in the manifest, is there with the right type and size.
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from './base';

// The still icons: with motion allowed, the tab's link shows the turning dial (favicon.spec.ts).
test.use({ contextOptions: { reducedMotion: 'reduce' } });

/** Width and height from a PNG's own header. */
const size = (png: Buffer) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;

async function picture(request: APIRequestContext, href: string, type: string, sizes: string) {
  const res = await request.get(href);
  expect(res.status(), href).toBe(200);
  expect(res.headers()['content-type'], href).toBe(type);
  const body = await res.body();
  if (type === 'image/png') expect(size(body), href).toBe(sizes);
  else expect(String(body), href).toContain('viewBox="0 0 24 24"');
}

test('the page head links the dial for the tab and for an iPhone', async ({ page, request }) => {
  await page.goto('/install');
  const links = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((all) =>
      (all as HTMLLinkElement[]).map((l) => ({ rel: l.rel, href: l.href, type: l.type, sizes: String(l.sizes) })),
    );
  expect(links.map((l) => `${l.rel} ${l.type} ${l.sizes}`)).toEqual([
    'icon image/svg+xml any',
    'icon image/png 16x16',
    'icon image/png 32x32',
    'icon image/png 48x48',
    'apple-touch-icon image/png 180x180',
  ]);
  for (const l of links) await picture(request, l.href, l.type, l.sizes);
});

test('the manifest names RADAR and its icons', async ({ page, request }) => {
  await page.goto('/install');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const m = await (await request.get(href!)).json();
  expect([m.name, m.short_name]).toEqual(['RADAR', 'RADAR']);
  const colour = await page.locator('meta[name="theme-color"]').getAttribute('content');
  expect([m.theme_color, m.background_color]).toEqual([colour, colour]);
  expect(m.icons.map((i: { sizes: string; purpose: string }) => i.sizes + ' ' + i.purpose)).toEqual([
    '192x192 any',
    '512x512 any',
    '512x512 maskable',
  ]);
  for (const i of m.icons) await picture(request, i.src, i.type, i.sizes);
});

test('a phone can cut the maskable and Apple icons to any shape', async ({ page }) => {
  await page.goto('/install');
  // Outside the safe circle (80 % of the width) there is only the background colour.
  const stray = await page.evaluate(async () => {
    const out: string[] = [];
    for (const [src, safe] of [
      ['/icon-maskable-512.png', 0.8],
      ['/apple-icon.png', 0.82],
    ] as const) {
      const img = await createImageBitmap(await (await fetch(src)).blob());
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      const c = img.width / 2;
      for (let i = 0; i < data.length; i += 4) {
        const x = (i / 4) % img.width;
        const y = Math.floor(i / 4 / img.width);
        if (Math.hypot(x + 0.5 - c, y + 0.5 - c) > c * safe && String(data.slice(i, i + 4)) !== '0,4,1,255')
          out.push(`${src} ${x},${y}`);
      }
    }
    return out.slice(0, 3);
  });
  expect(stray).toEqual([]);
});

test('/favicon.ico holds the 16, 32 and 48 px dial', async ({ request }) => {
  const res = await request.get('/favicon.ico');
  expect(res.status()).toBe(200);
  const ico = await res.body();
  const pictures = Array.from({ length: ico.readUInt16LE(4) }, (_, i) =>
    size(ico.subarray(ico.readUInt32LE(18 + 16 * i))),
  );
  expect(pictures).toEqual(['16x16', '32x32', '48x48']);
});
