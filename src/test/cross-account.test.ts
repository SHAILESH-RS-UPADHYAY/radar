// Account A must never read or change account B's rows through any API route. Every route is called as A, with
// B's ids in the body where a route takes ids; each query it sends on a table that holds one account's data must be
// pinned to A (user_id = A, or id = A for user_profiles), and every row it writes must carry A.
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

const A = 'user_a';
const { db, log } = vi.hoisted(() => ({ db: { current: null as unknown }, log: { current: [] as Recorded[] } }));
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'user_a' }),
  currentUser: async () => ({
    id: 'user_a',
    primaryEmailAddressId: 'e',
    emailAddresses: [{ id: 'e', emailAddress: 'a@example.com', verification: { status: 'verified' } }],
    firstName: 'A',
    lastName: 'A',
  }),
  clerkClient: async () => ({ users: { getUser: async () => ({}) } }),
}));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

const OWNED: Record<string, string> = {
  match_scores: 'user_id',
  tailored_resumes: 'user_id',
  ops_events: 'user_id',
  apply_queue: 'user_id',
  coach_notes: 'user_id',
  gmail_links: 'user_id',
  user_ai_keys: 'user_id',
  user_sources: 'user_id',
  usage_daily: 'user_id',
  user_dream_companies: 'user_id',
  resume_versions: 'user_id',
  saved_searches: 'user_id',
  scout_items: 'user_id',
  outreach_log: 'user_id',
  agent_keys: 'user_id',
  user_profiles: 'id',
};
// Routes that are not one account's: the scheduler (CRON_SECRET), Clerk's webhook (signed), the health check, and
// the Shani bot (its own token, scoped to the owner).
const SKIP = /\/(cron|scrape|webhook|health|shani)\//;
const routes = import.meta.glob('../app/api/**/route.ts');

const B_ID = '00000000-0000-4000-8000-00000000000b';
const body = {
  matchId: B_ID,
  jobId: B_ID,
  id: B_ID,
  ids: [B_ID],
  kind: 'prep',
  status: 'applied',
  url: 'https://x.io/j/1',
  name: 'x',
};

// The outreach routes take a row and nothing else, so the body above would stop at their schema.
const entry = { kind: 'linkedin_dm', status: 'sent', company: 'x' };
const bodyFor = (path: string) =>
  !path.includes('/api/outreach/') ? body : path.includes('/import/') ? { entries: [entry] } : entry;

function pinned(q: Recorded): string | null {
  const col = OWNED[q.table];
  if (!col) return null;
  const writes = q.calls.filter((c) => ['insert', 'upsert'].includes(c[0]));
  for (const [, rows] of writes)
    for (const r of ([] as Record<string, unknown>[]).concat(rows as never))
      if (r[col] !== A) return `${q.table}: wrote a row for ${String(r[col])}`;
  if (writes.length && !q.calls.some((c) => c[0] === 'update' || c[0] === 'delete')) return null;
  // Reading which accounts exist (the ids alone, no data) is allowed: alert-owner.ts gives old alert jobs out by it.
  if (
    q.calls.length &&
    q.calls.every((c) => c[0] !== 'select' || c[1] === 'user_id') &&
    q.calls.some((c) => c[0] === 'select')
  )
    if (!q.calls.some((c) => ['update', 'delete', 'insert', 'upsert'].includes(c[0]))) return null;
  const ok = q.calls.some(
    (c) =>
      (c[0] === 'eq' && c[1] === col && c[2] === A) ||
      (c[0] === 'in' && c[1] === col && Array.isArray(c[2]) && (c[2] as string[]).every((v) => v === A || v === '*')),
  );
  return ok ? null : `${q.table}: ${q.calls.map((c) => c[0]).join('.')} is not pinned to the caller`;
}

beforeAll(() => {
  // Every feature on: a route behind a flag that is off answers before it reads anything, which proves nothing.
  vi.stubEnv('RADAR_FLAGS', 'all');
  vi.stubEnv('RADAR_KEY_ENC_KEY', 'test-secret-0123456789abcdef');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 503 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('no route reaches another account’s rows', () => {
  for (const [path, load] of Object.entries(routes)) {
    if (SKIP.test(path)) continue;
    it(
      path.replace('../app', ''),
      async () => {
        const mod = (await load()) as Record<string, (req: NextRequest, ctx: unknown) => Promise<Response>>;
        for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
          const handler = mod[method];
          if (!handler) continue;
          const fake = fakeDb(() => ({ data: null, error: null }));
          db.current = fake.db;
          log.current = fake.log;
          const url = `https://radar.test/api/x?matchId=${B_ID}&id=${B_ID}&company=x&stats=1`;
          const req = new NextRequest(
            url,
            method === 'GET' ? { method } : { method, body: JSON.stringify(bodyFor(path)) },
          );
          await (async () => handler(req, { params: Promise.resolve({ id: B_ID }) }))().catch(() => null);
          const bad = fake.log.map(pinned).filter(Boolean);
          expect(bad, `${method} ${path}`).toEqual([]);
        }
        // Each test loads a whole route: over 5 s on a busy machine, the default limit.
      },
      30_000,
    );
  }
});
