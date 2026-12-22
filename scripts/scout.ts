// Recon worker (internal name: scout): runs every saved search on its own, every RADAR_SCOUT_EVERY_H hours
// (default 6), one digest per account per run. pm2 starts it from ecosystem.config.js as app "radar-scout" and logs
// what it prints; SIGINT / SIGTERM stop it once the current step ends.
//   node --env-file=.env.local --import tsx scripts/scout.ts             (loop)
//   node --env-file=.env.local --import tsx scripts/scout.ts --once      (one run, then exit)
//   node --import tsx scripts/scout.ts --dry-run                         (loads the code, touches nothing, exits 0)
// No top-level await: pm2 loads this file with require(), where it is not allowed.
import { createServerClient } from '../src/lib/supabase/client';
import { runLine, runScout } from '../src/lib/scout/scout';

// A typo or 0 in RADAR_SCOUT_EVERY_H falls back to 6 h; NaN here used to start the next run straight away, forever.
const hours = Math.max(1, Number(process.env.RADAR_SCOUT_EVERY_H) || 6);
let stop = false;
let wake = () => {};
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    console.log(`[SCOUT] ${sig}: stopping`);
    stop = true;
    wake();
  });
// Sleeps until the next run, or until a stop signal (pm2 kills after kill_timeout, 10 s). Capped at setTimeout's limit.
const nap = (ms: number) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, Math.min(ms, 2 ** 31 - 1));
    wake = () => {
      clearTimeout(timer);
      done();
    };
  });

async function once() {
  const started = Date.now();
  try {
    const supabase = createServerClient();
    const r = await runScout(supabase);
    // Heartbeat for /api/health: when the worker last finished a run. None when every account failed, so health calls
    // it stale after two missed runs.
    if (r.users || !r.failed)
      await supabase.from('source_state').upsert({
        source: 'scout_worker',
        synced_at: new Date().toISOString(),
        notes: { users: r.users, found: r.found, failed: r.failed },
      });
    for (const run of r.searches) console.log('[SCOUT] ' + runLine(run));
    console.log(
      `[SCOUT] ${new Date().toISOString()} accounts ${r.users}, failed ${r.failed}, new jobs ${r.found} (${Date.now() - started} ms)`,
    );
  } catch (e) {
    console.error('[SCOUT] run failed:', (e as Error).message);
  }
}

async function main() {
  if (process.argv.includes('--dry-run')) {
    console.log(`[SCOUT] dry run ok: code loaded, runs every ${hours} h`);
    return;
  }
  console.log(`[SCOUT] started, runs every ${hours} h`);
  await once();
  if (process.argv.includes('--once')) return;
  while (!stop) {
    await nap(hours * 3_600_000);
    if (!stop) await once();
  }
  console.log('[SCOUT] stopped');
}

main().catch((e) => {
  console.error('[SCOUT] crashed:', (e as Error).message);
  process.exitCode = 1;
});
