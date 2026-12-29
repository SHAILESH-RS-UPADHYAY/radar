import { defineConfig } from '@playwright/test';
import { BACKEND_PORT, PORT, SITE_ENV } from './e2e/site/env.mjs';

// RADAR's own pages on a production build with invented settings. `npm run test:site` builds it first.
// localhost and not 127.0.0.1: Clerk's proxy step rewrites to localhost, and another host counts as another site.
const url = `http://localhost:${PORT}`;
export default defineConfig({
  testDir: 'e2e/site',
  outputDir: 'node_modules/.cache/e2e-site',
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  // The full Chromium, as in the extension's tests: CI installs no other.
  // The page's clock is the test's own: e2e/site/world.ts makes "3 days ago" in this process, and the page counts the
  // days where its reader is. On Windows the browser ignores TZ and would otherwise keep the machine's zone.
  use: { baseURL: url, channel: 'chromium', timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone },
  webServer: [
    { command: 'node e2e/site/backend.mjs', url: `http://127.0.0.1:${BACKEND_PORT}/session` },
    { command: `npx next start -H localhost -p ${PORT}`, url: url + '/manifest.webmanifest', env: SITE_ENV },
  ],
});
