import { defineConfig } from '@playwright/test';
import { PORT, SITE_ENV } from './e2e/site/env.mjs';

// RADAR's own pages on a production build with invented settings. `npm run test:site` builds it first.
// localhost and not 127.0.0.1: Clerk's proxy step rewrites to localhost, and another host counts as another site.
const url = `http://localhost:${PORT}`;
export default defineConfig({
  testDir: 'e2e/site',
  outputDir: 'node_modules/.cache/e2e-site',
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  use: { baseURL: url },
  webServer: { command: `npx next start -H localhost -p ${PORT}`, url: url + '/manifest.webmanifest', env: SITE_ENV },
});
