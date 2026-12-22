// What every page test starts from: someone signed in, for the server (a cookie) and in the page (a Clerk that is only
// an object), no request to any other host, and RADAR's own API answered from the test's `api`.
import { test as base } from '@playwright/test';
import { BACKEND_PORT } from './env.mjs';

export { expect } from '@playwright/test';

export const test = base.extend<{ api: Record<string, unknown> }>({
  /** What an API route answers, by path. The others answer 404: there is no database behind them. */
  api: [{}, { option: true }],
  page: async ({ page, baseURL, api }, run) => {
    const { token } = await (await fetch(`http://127.0.0.1:${BACKEND_PORT}/session`)).json();
    const since = String(Math.floor(Date.now() / 1000) - 120);
    await page.context().addCookies([
      { name: '__session', value: token, url: baseURL },
      { name: '__client_uat', value: since, url: baseURL },
    ]);
    await page.route(
      (url) => url.origin !== baseURL && /^https?:$/.test(url.protocol),
      (route) => route.abort(),
    );
    await page.route('**/api/**', (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname in api) return route.fulfill({ json: api[pathname] });
      return route.fulfill({ status: 404, json: { error: 'Not in this test' } });
    });
    // Clerk's own script never loads: with a loaded window.Clerk in place, its React part uses that one.
    await page.addInitScript(() => {
      // The first-visit tour would cover the dashboard.
      localStorage.setItem('radar:tour-seen:user_e2e', '1');
      const user = { id: 'user_e2e', firstName: 'Asha', fullName: 'Asha Rao', imageUrl: '', emailAddresses: [] };
      const session = {
        id: 'sess_e2e',
        status: 'active',
        user,
        getToken: async () => 'e2e',
        lastActiveToken: { jwt: { claims: {} } },
      };
      const now = { client: { sessions: [session] }, session, user, organization: null };
      const clerk: Record<string, unknown> = {
        ...now,
        loaded: false,
        status: 'loading',
        // The real one arrives as a script, after React has taken over the page.
        load: async () => {
          await new Promise((r) => setTimeout(r, 150));
          Object.assign(clerk, { loaded: true, status: 'ready' });
        },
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
