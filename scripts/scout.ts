// Scout worker: runs every saved search on its own, every RADAR_SCOUT_EVERY_H hours (default 6), one digest per
// account per run. Started by pm2 (ecosystem.config.js, app "radar-scout"); stops cleanly on SIGINT / SIGTERM.
//   npx tsx --env-file=.env.local scripts/scout.ts          (loop)
//   npx tsx --env-file=.env.local scripts/scout.ts --once   (one run, then exit)
import { createServerClient } from '../src/lib/supabase/client';
import { runScout } from '../src/lib/scout/scout';

const every = Math.max(1, Number(process.env.RADAR_SCOUT_EVERY_H || 6)) * 3_600_000;
let stop = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stop = true));

async function once() {
  const started = Date.now();
  try {
    const supabase = createServerClient();
    const r = await runScout(supabase);
    // Heartbeat for /api/health: when the worker last finished a run.
    await supabase.from('source_state').upsert({
      source: 'scout_worker',
      synced_at: new Date().toISOString(),
      notes: { users: r.users, found: r.found },
    });
    console.log(
      `[SCOUT] ${new Date().toISOString()} accounts ${r.users}, new jobs ${r.found} (${Date.now() - started} ms)`,
    );
  } catch (e) {
    console.error('[SCOUT] run failed:', (e as Error).message);
  }
}

await once();
if (!process.argv.includes('--once'))
  while (!stop) {
    for (let waited = 0; waited < every && !stop; waited += 5_000) await new Promise((r) => setTimeout(r, 5_000));
    if (!stop) await once();
  }
