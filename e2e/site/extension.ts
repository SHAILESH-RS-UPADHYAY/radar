// The RADAR extension, as far as a page can tell: it answers a ping, takes a launch, and says what `tell` is given.
import type { Page } from '@playwright/test';

export async function mockExtension(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { launched: { matchId: string; url: string }[] };
    w.launched = [];
    addEventListener('message', (e) => {
      if (e.data?.radar !== 'app') return;
      const say = (m: object) => postMessage({ radar: 'ext', ...m }, location.origin);
      if (e.data.type === 'ping') say({ type: 'pong', version: '9.9', on: true });
      if (e.data.type === 'launch') {
        w.launched.push({ matchId: e.data.matchId, url: e.data.url });
        say({ type: 'launched', matchId: e.data.matchId, ok: true });
      }
    });
  });
  return {
    /** The forms HACK opened. */
    launched: () =>
      page.evaluate(() => (window as unknown as { launched: { matchId: string; url: string }[] }).launched),
    /** What the extension reports from a form's tab. */
    tell: (event: Record<string, unknown>) =>
      page.evaluate((m) => postMessage({ radar: 'ext', ...m }, location.origin), event),
  };
}
