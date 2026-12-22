// `npm run test:site`: builds RADAR with the invented settings of e2e/site/env.mjs and runs the page tests on it.
// `npm run test:site -- --no-build icons` uses the build that is there; the rest goes to Playwright.
import { spawnSync } from 'node:child_process';
import { SITE_ENV } from '../e2e/site/env.mjs';

const args = process.argv.slice(2);
const run = (command) => {
  const { status } = spawnSync(command, { shell: true, stdio: 'inherit', env: { ...process.env, ...SITE_ENV } });
  if (status) process.exit(status);
};
if (!args.includes('--no-build')) run('npm run build');
run(['npx playwright test -c playwright.site.config.ts', ...args.filter((a) => a !== '--no-build')].join(' '));
