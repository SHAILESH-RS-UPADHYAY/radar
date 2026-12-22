// What every page test starts from: a signed-in Clerk that lives in the page, and no request to any other host.
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

export const test = base.extend({
  page: async ({ page, baseURL }, run) => {
    await page.route(
      (url) => url.origin !== baseURL && /^https?:$/.test(url.protocol),
      (route) => route.abort(),
    );
    // Clerk's own script never loads: with a loaded window.Clerk in place, its React part uses that one.
    await page.addInitScript(() => {
      const user = { id: 'user_e2e', firstName: 'Asha', fullName: 'Asha Rao', imageUrl: '', emailAddresses: [] };
      const session = { id: 'sess_e2e', status: 'active', user, getToken: async () => 'e2e', lastActiveToken: null };
      const now = { client: { sessions: [session] }, session, user, organization: null };
      const clerk: Record<string, unknown> = {
        ...now,
        loaded: true,
        status: 'ready',
        load: async () => {},
        addListener: (tell: (state: typeof now) => void) => (tell(now), () => {}),
      };
      // Every other call (mountUserButton, openSignIn, on, off) does nothing.
      (window as unknown as { Clerk: unknown }).Clerk = new Proxy(clerk, {
        get: (t, k) =>
          k in t ? t[k as string] : /^(mount|unmount|open|close|on$|off$)/.test(String(k)) ? () => {} : undefined,
      });
    });
    await run(page);
  },
});
