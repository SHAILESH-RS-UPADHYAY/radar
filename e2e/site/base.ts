// What every page test starts from: someone signed in, for the server (a cookie) and in the page (a Clerk that is only
// an object), no request to any other host, and RADAR's own API answered from the test's `api`.
import { test as base } from '@playwright/test';
import { BACKEND_PORT } from './env.mjs';

export { expect } from '@playwright/test';

/** The cookies that make RADAR's server see someone signed in, for each of these addresses. */
export async function sessionCookies(...urls: string[]) {
  const { token } = await (await fetch(`http://127.0.0.1:${BACKEND_PORT}/session`)).json();
  const since = String(Math.floor(Date.now() / 1000) - 120);
  return urls.flatMap((url) => [
    { name: '__session', value: token as string, url },
    { name: '__client_uat', value: since, url },
  ]);
}

/**
 * Someone signed in, in the page: runs there before its own scripts. Clerk's scripts never load: with a window.Clerk
 * in place, its React part uses that one.
 */
export function standInClerk() {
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
  // Who waits for Clerk to be ready: until it says so, a session token takes its full 6 s to give up.
  const waiting = new Set<(status: unknown) => void>();
  const clerk: Record<string, unknown> = {
    ...now,
    // What Clerk's hooks read once it is loaded. Without it they stay unloaded: no name, no tour.
    __internal_lastEmittedResources: now,
    loaded: false,
    status: 'loading',
    // The real one takes a while. Ready before React has taken over the page, it would put its account button into a
    // page the server drew without one.
    load: async () => {
      await new Promise((r) => setTimeout(r, 150));
      await new Promise((r) => requestIdleCallback(r));
      Object.assign(clerk, { loaded: true, status: 'ready' });
      waiting.forEach((tell) => tell('ready'));
    },
    addListener: (tell: (state: typeof now) => void) => (tell(now), () => {}),
    on: (event: string, tell: (status: unknown) => void, how?: { notify?: boolean }) => {
      if (event !== 'status') return;
      waiting.add(tell);
      if (how?.notify) tell(clerk.status);
    },
    off: (_: string, tell: (status: unknown) => void) => waiting.delete(tell),
    // The account button, as a box of the size the real one takes: a top bar has to hold it.
    mountUserButton: (node: HTMLElement) => {
      node.innerHTML = '<button aria-label="Open user menu" style="display:block;width:32px;height:32px"></button>';
    },
  };
  Object.assign(window, {
    // Every other call (unmountUserButton, openSignIn) does nothing.
    Clerk: new Proxy(clerk, {
      get: (t, k) => (k in t ? t[k as string] : /^(mount|unmount|open|close)/.test(String(k)) ? () => {} : undefined),
    }),
    // Clerk's second script, its components: Clerk does not start before this exists.
    __internal_ClerkUICtor: class {},
  });
}

export const test = base.extend<{ api: Record<string, unknown> }>({
  /** What an API route answers, by path. The others answer 404: there is no database behind them. */
  api: [{}, { option: true }],
  page: async ({ page, baseURL, api }, run) => {
    await page.context().addCookies(await sessionCookies(baseURL!));
    await page.route(
      (url) => url.origin !== baseURL && /^https?:$/.test(url.protocol),
      (route) => route.abort(),
    );
    await page.route('**/api/**', (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname in api) return route.fulfill({ json: api[pathname] });
      return route.fulfill({ status: 404, json: { error: 'Not in this test' } });
    });
    await page.addInitScript(standInClerk);
    await run(page);
  },
});
