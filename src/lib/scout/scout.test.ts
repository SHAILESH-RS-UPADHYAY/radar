import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { coverage, fits, GHOST_DAYS, reconBadge, runScout, warnings, type Candidate } from './scout';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const DAY = 86_400_000;
const job = (over: Partial<Candidate['jobs']> = {}): Candidate['jobs'] => ({
  title: 'AI Engineer',
  location: 'Bengaluru, India',
  work_type: 'onsite',
  posted_at: new Date(NOW - 2 * DAY).toISOString(),
  created_at: null,
  employer: 'Acme',
  companies: null,
  ...over,
});
const cand = (
  id: string,
  over: Partial<Candidate> & { status?: string; created_at?: string } = {},
  j: Partial<Candidate['jobs']> = {},
) => ({
  id,
  job_id: 'j' + id,
  score: 80,
  matching_skills: ['python', 'llm', 'rag'],
  missing_skills: ['go'],
  status: 'new',
  created_at: new Date(NOW - DAY).toISOString(),
  ...over,
  jobs: { ...job(j), is_active: true },
});

beforeEach(() => vi.stubEnv('RADAR_FLAGS', 'scout'));
afterEach(() => vi.unstubAllEnvs());

describe('scout matching', () => {
  const search = { terms: ['ai engineer'], places: ['bengaluru', 'remote'], min_score: 70 };
  it('needs a title word, a place and the score', () => {
    expect(fits(search, cand('1'))).toBe(true);
    expect(fits(search, cand('2', { score: 60 }))).toBe(false);
    expect(fits(search, cand('3', {}, { title: 'Sales Lead' }))).toBe(false);
    expect(fits(search, cand('4', {}, { location: 'Berlin' }))).toBe(false);
    expect(fits(search, cand('5', {}, { location: 'Berlin', work_type: 'remote' }))).toBe(true);
    expect(fits({ terms: [], places: [], min_score: 0 }, cand('6'))).toBe(true);
  });
  it('covers the share of asks your resume has', () => {
    expect(coverage(cand('1'))).toBe(75);
    expect(coverage({ matching_skills: null, missing_skills: null })).toBe(0);
  });
  it('flags a ghost by the clock and a repost by company and title', () => {
    const old = cand('1', {}, { posted_at: new Date(NOW - (GHOST_DAYS + 1) * DAY).toISOString() });
    expect(warnings(old, new Map(), NOW)).toEqual(['ghost']);
    expect(warnings(old, new Map(), NOW - 5 * DAY)).toEqual([]);
    const seen = new Map([['acme|ai engineer', new Set(['j1', 'jold'])]]);
    expect(warnings(cand('1'), seen, NOW)).toEqual(['repost']);
  });
});

describe('a scout run', () => {
  const run = (opts: { flagged?: boolean; rows?: unknown[]; missing?: boolean } = {}) => {
    const { db, log } = fakeDb((q: Recorded) => {
      if (q.table === 'saved_searches' && q.calls[0][0] === 'select')
        return opts.missing
          ? { error: { code: 'PGRST205', message: 'Could not find the table' } }
          : {
              data: [
                { id: 's1', user_id: 'ua', name: 'AI', terms: ['ai'], places: [], min_score: 70, last_run_at: null },
              ],
            };
      if (q.table === 'user_profiles')
        return { data: { flags: opts.flagged ? ['scout'] : [], plan: 'free', email: null } };
      if (q.table === 'usage_daily') return { data: [] };
      if (q.table === 'match_scores') return { data: opts.rows ?? [cand('m1'), cand('m2', { status: 'applied' })] };
      if (q.table === 'scout_items') return { data: [{ match_id: 'm1' }] };
    });
    return { go: () => runScout(db, NOW), log };
  };

  it('adds what fits, skips what you applied to, and writes one digest', async () => {
    const { go, log } = run();
    expect(await go()).toEqual({ users: 1, found: 1 });
    const upsert = log.find((q) => q.table === 'scout_items')!.calls.find((c) => c[0] === 'upsert')!;
    expect((upsert[1] as { match_id: string }[]).map((r) => r.match_id)).toEqual(['m1']);
    const digests = log.filter((q) => q.table === 'ops_events');
    expect(digests).toHaveLength(1);
    expect(JSON.stringify(digests[0].calls)).toContain('scout:2026-12-21T10:00');
    expect(JSON.stringify(digests[0].calls)).toContain('Recon found 1 new job for your saved searches');
  });

  it('does nothing without the flag, and skips quietly before the migration', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await run().go()).toEqual({ users: 0, found: 0 });
    expect(await run({ flagged: true }).go()).toEqual({ users: 1, found: 1 });
    expect(await run({ missing: true }).go()).toMatchObject({ users: 0, skipped: expect.any(String) });
  });

  it('leaves out a job seen before the last run', async () => {
    const { go } = run({ rows: [cand('m1', { created_at: new Date(NOW - 9 * DAY).toISOString() })] });
    expect((await go()).found).toBe(0);
  });
});

describe('the dashboard Recon link', () => {
  const badge = (opts: { flagged?: boolean; count?: number; error?: { code: string; message: string } }) => {
    const { db, log } = fakeDb((q: Recorded) => {
      if (q.table === 'user_profiles') return { data: { flags: opts.flagged ? ['scout'] : [] } };
      if (q.table === 'scout_items') return opts.error ? { error: opts.error } : { count: opts.count ?? 0 };
    });
    return { get: () => reconBadge(db, 'ua'), log };
  };

  it('is hidden when Recon is off for the account, without counting', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    const { get, log } = badge({ count: 4 });
    expect(await get()).toBeNull();
    expect(log.some((q) => q.table === 'scout_items')).toBe(false);
  });

  it('counts only your new items when it is on', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    const { get, log } = badge({ flagged: true, count: 3 });
    expect(await get()).toEqual({ waiting: 3 });
    const q = log.find((r) => r.table === 'scout_items')!;
    expect(q.calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(q.calls).toContainEqual(['eq', 'status', 'new']);
  });

  it('hides before the migration and keeps the link without a count on other errors', async () => {
    vi.stubEnv('RADAR_FLAGS', 'scout');
    expect(await badge({ error: { code: 'PGRST205', message: 'Could not find the table' } }).get()).toBeNull();
    expect(await badge({ error: { code: '57014', message: 'timeout' } }).get()).toEqual({ waiting: null });
  });
});
