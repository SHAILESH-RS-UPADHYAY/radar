// The RADAR extension, as far as a page can tell: it answers a ping, takes a launch, keeps what a form tab is armed
// with, and says what `tell` is given.
import type { Page } from '@playwright/test';

type Kept = { launched: { matchId: string; url: string }[]; armed: { matchId: string; error?: string }[] };

export async function mockExtension(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Kept;
    w.launched = [];
    w.armed = [];
    addEventListener('message', (e) => {
      if (e.data?.radar !== 'app') return;
      const say = (m: object) => postMessage({ radar: 'ext', ...m }, location.origin);
      if (e.data.type === 'ping') say({ type: 'pong', version: '9.9', on: true });
      if (e.data.type === 'launch') {
        w.launched.push({ matchId: e.data.matchId, url: e.data.url });
        say({ type: 'launched', matchId: e.data.matchId, ok: true });
      }
      if (e.data.type === 'arm') w.armed.push({ matchId: e.data.matchId, error: e.data.error });
    });
  });
  return {
    /** The forms HACK opened. */
    launched: () => page.evaluate(() => (window as unknown as Kept).launched),
    /** What each form tab was given: its answers, or why there are none. */
    armed: () => page.evaluate(() => (window as unknown as Kept).armed),
    /** What the extension reports from a form's tab. */
    tell: (event: Record<string, unknown>) =>
      page.evaluate((m) => postMessage({ radar: 'ext', ...m }, location.origin), event),
  };
}
