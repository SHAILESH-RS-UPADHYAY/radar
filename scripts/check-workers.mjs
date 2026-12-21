// Checks every pm2 app in ecosystem.config.js the way pm2 would start it: the script exists, and the same interpreter
// with the same flags loads it and exits 0 with --dry-run (no database, no network). CI runs this after npm ci and the
// deploy runs it before any restart, so a worker that cannot start fails the run instead of failing later in pm2.
//   node scripts/check-workers.mjs
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { apps } = createRequire(import.meta.url)('../ecosystem.config.js');
const words = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/\s+/)).filter(Boolean);
let failed = 0;

for (const app of apps) {
  const cwd = app.cwd ?? process.cwd();
  const script = path.resolve(cwd, app.script);
  if (!existsSync(script)) {
    console.error(`::error::${app.name}: script not found: ${script}`);
    failed++;
    continue;
  }
  // CI has no .env.production; the server always does, so there the flag stays exactly as pm2 passes it.
  const flags = words(app.interpreter_args).filter((f) => {
    const file = /^--env-file=(.+)$/.exec(f)?.[1];
    if (!file || existsSync(path.resolve(cwd, file))) return true;
    console.log(`${app.name}: ${file} not here, dry run without it`);
    return false;
  });
  const bin = !app.interpreter || app.interpreter === 'node' ? process.execPath : app.interpreter;
  const run = spawnSync(bin, [...flags, script, ...words(app.args), '--dry-run'], {
    cwd,
    env: { ...process.env, ...app.env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const out = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
  if (run.status === 0) console.log(`${app.name}: ok\n${out}`);
  else {
    console.error(`::error::${app.name}: dry run exited ${run.status ?? run.error?.message}\n${out}`);
    failed++;
  }
}
process.exit(failed ? 1 : 0);
