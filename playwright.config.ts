import { defineConfig } from '@playwright/test';

// The unpacked extension in Playwright's own Chromium: branded Chrome no longer loads one from the command line.
export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'site/**',
  outputDir: 'node_modules/.cache/e2e',
  workers: 1,
  reporter: 'list',
});
