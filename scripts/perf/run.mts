// Times the reads the dashboard and the VERIFY cycle send, against the local copy started by scripts/perf/up.sh.
//   npx tsx scripts/perf/run.mts
// Statements over 100 ms are in the Postgres log with their plans (see up.sh). retireClosedMatches and
// reviveReopenedMatches change rows: start the copy again before a second run.
import { PostgrestClient } from '@supabase/postgrest-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { every, newPage, TIERS } from '../../src/lib/discovery/reads';
import { parseCursor } from '../../src/lib/vault/filters';
import { retireClosedMatches, reviveReopenedMatches, openMatchesToCheck } from '../../src/lib/pipeline/verify';

const db = new PostgrestClient(process.env.PERF_URL || 'http://127.0.0.1:3999') as unknown as SupabaseClient;
const USER = 'user_owner';

async function timed<T>(name: string, run: () => Promise<T>, size: (r: T) => unknown) {
  const t = performance.now();
  const r = await run();
  console.log(`${String(Math.round(performance.now() - t)).padStart(6)} ms  ${name}: ${size(r)}`);
  return r;
}
const rows = (r: { data: unknown[] | null; error: { message: string } | null }) =>
  r.error ? 'ERROR ' + r.error.message : (r.data || []).length + ' rows';

await timed('vault, every saved match', () => every(db, USER, TIERS[0], 'saved'), rows);
await timed('applications', () => every(db, USER, TIERS[0], 'applied'), rows);
let page = await timed('discovery page 1', () => newPage(db, USER, TIERS[0], false, null), rows);
for (let n = 2; n <= 20 && page.next; n++) {
  const next = page.next;
  const run = () => newPage(db, USER, TIERS[0], false, parseCursor(next));
  page = n % 10 ? await run() : await timed('discovery page ' + n, run, rows);
}
await timed('alert jobs page 1', () => newPage(db, USER, TIERS[0], true, null), rows);
await timed(
  'open matches to re-check (all users)',
  () => openMatchesToCheck(db),
  (r) => r.length + ' jobs',
);
await timed(
  'retire matches of closed jobs (all users)',
  () => retireClosedMatches(db),
  (n) => n + ' retired',
);
await timed(
  'revive matches of reopened jobs (all users)',
  () => reviveReopenedMatches(db),
  (n) => n + ' revived',
);
