import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { called, fakeDb } from '@/lib/supabase/fake';
import {
  closeExpired,
  closeLongGone,
  closurePolicy,
  dueForScrape,
  pruneClosedJobs,
  runScrape,
  staysClosed,
} from './scrape';

describe('closurePolicy', () => {
  const hours = (p: string) => closurePolicy(p).graceMs / 3600_000;
  it('closes a missing ATS job after two missed runs, windowed reads after a week', () => {
    expect(hours('greenhouse')).toBe(10);
    expect(closurePolicy('greenhouse').liveProofMs).toBeNull();
    expect(hours('workday')).toBe(7 * 24);
  });

  it('gives boards and alert emails days, and lets a recent link check keep them open', () => {
    expect(hours('jooble')).toBe(5 * 24);
    expect(hours('linkedin_email')).toBe(21 * 24);
    expect(closurePolicy('jooble').liveProofMs).toBe(2 * 24 * 3600_000);
    expect(hours('workablejobs')).toBe(5 * 24);
  });
});

describe('dueForScrape', () => {
  const now = Date.parse('2026-10-09T12:00:00Z');
  const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
  it('runs every feed every cycle, and quota-limited search APIs only once their interval has passed', () => {
    expect(dueForScrape({ ats_provider: 'greenhouse', last_scraped_at: ago(1) }, now)).toBe(true);
    expect(dueForScrape({ ats_provider: 'jooble', last_scraped_at: ago(6) }, now)).toBe(false);
    expect(dueForScrape({ ats_provider: 'jooble', last_scraped_at: ago(12) }, now)).toBe(true);
    expect(dueForScrape({ ats_provider: 'jooble', last_scraped_at: null }, now)).toBe(true);
    // Jobs by Workable is about a hundred requests a read: twice a day.
    expect(dueForScrape({ ats_provider: 'workablejobs', last_scraped_at: ago(6) }, now)).toBe(false);
    expect(dueForScrape({ ats_provider: 'workablejobs', last_scraped_at: ago(12) }, now)).toBe(true);
  });
});

describe('staysClosed', () => {
  it('keeps a posting RADAR found closed shut while its source lists the same text', () => {
    expect(staysClosed({ hash: 'a', closedAt: '2026-12-08T10:00:00Z' }, 'a')).toBe(true);
  });
  it('opens a re-post (changed text), and anything RADAR never saw closed', () => {
    expect(staysClosed({ hash: 'a', closedAt: '2026-12-08T10:00:00Z' }, 'b')).toBe(false);
    expect(staysClosed({ hash: 'a', closedAt: null }, 'a')).toBe(false);
    expect(staysClosed(undefined, 'a')).toBe(false);
  });
});

describe('closeExpired', () => {
  it('closes only open jobs whose end date has passed', async () => {
    const { db, log } = fakeDb(() => ({ data: [{ id: 'j1' }, { id: 'j2' }] }));
    expect(await closeExpired(db, Date.parse('2026-12-21T10:00:00Z'))).toBe(2);
    expect(log[0].table).toBe('jobs');
    expect(called(log[0], 'update', { is_active: false, closed_at: '2026-12-21T10:00:00.000Z' })).toBe(true);
    expect(called(log[0], 'eq', 'is_active', true)).toBe(true);
    expect(called(log[0], 'lt', 'expires_at', '2026-12-21T10:00:00.000Z')).toBe(true);
  });
});

describe('closeLongGone', () => {
  it('closes open jobs nobody listed or proved live for a month, and counts them', async () => {
    const { db, log } = fakeDb(() => ({ count: 73 }));
    expect(await closeLongGone(db, Date.parse('2026-12-21T10:00:00Z'))).toBe(73);
    const month = '2026-11-21T10:00:00.000Z';
    expect(called(log[0], 'eq', 'is_active', true)).toBe(true);
    expect(called(log[0], 'lt', 'scraped_at', month)).toBe(true);
    expect(called(log[0], 'or', `verified_at.is.null,verified_at.lt.${month}`)).toBe(true);
  });
});

describe('pruneClosedJobs', () => {
  type Batch = { examined: number; jobs: number; matches: number; last_scraped: string | null; last_id: string | null };
  const full = (n: number): Batch => ({
    examined: 300,
    jobs: n,
    matches: 2 * n,
    last_scraped: 't' + n,
    last_id: 'id' + n,
  });
  const end: Batch = { examined: 10, jobs: 1, matches: 1, last_scraped: 'tz', last_id: 'idz' };
  /** source_state and the prune_closed_jobs RPC; each call takes `tick` ms of the clock. */
  const fake = (batches: Batch[], saved?: object, tick = 0) => {
    const calls: Record<string, unknown>[] = [];
    let notes = saved;
    const db = {
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        calls.push(args);
        vi.setSystemTime(Date.now() + tick);
        const next = batches.shift();
        return next ? { data: next, error: null } : { data: null, error: { message: 'statement timeout' } };
      },
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: notes ? { notes } : null }) }) }),
        upsert: async (row: { notes: object }) => ((notes = row.notes), { error: null }),
      }),
    };
    return { db: db as unknown as SupabaseClient, calls, notes: () => notes };
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('does nothing unless RADAR_PRUNE_CLOSED is dry or on', async () => {
    vi.stubEnv('RADAR_PRUNE_CLOSED', 'yes');
    const f = fake([full(1)]);
    expect(await pruneClosedJobs(f.db, Date.now() + 1000)).toBeNull();
    expect(f.calls).toHaveLength(0);
  });

  it('pages with the last job of each batch, ends on a short batch, rests and then starts over', async () => {
    vi.useFakeTimers();
    vi.stubEnv('RADAR_PRUNE_CLOSED', 'dry');
    const f = fake([full(5), end]);
    expect(await pruneClosedJobs(f.db, Date.now() + 1000)).toEqual({
      mode: 'dry',
      examined: 310,
      jobs: 6,
      matches: 11,
      done: true,
    });
    expect(f.calls.map((c) => [c.mode, c.after_id])).toEqual([
      ['dry', null],
      ['dry', 'id5'],
    ]);
    expect(f.notes()).toMatchObject({ mode: 'dry', examined: 310, jobs: 6, after_id: null });
    vi.setSystemTime(Date.now() + 19 * 3600_000);
    const g = fake([end], f.notes());
    expect(await pruneClosedJobs(g.db, Date.now() + 1000)).toBeNull();
    expect(g.calls).toHaveLength(0);
    vi.setSystemTime(Date.now() + 2 * 3600_000);
    expect(await pruneClosedJobs(g.db, Date.now() + 1000)).toMatchObject({ examined: 10, jobs: 1, done: true });
    expect(g.calls[0]).toMatchObject({ after_id: null });
  });

  it('stops at its time budget or a failed call, and the next run carries on where it stopped', async () => {
    vi.useFakeTimers();
    vi.stubEnv('RADAR_PRUNE_CLOSED', 'on');
    const f = fake([full(1), full(2), end], undefined, 20_000);
    expect(await pruneClosedJobs(f.db, Date.now() + 30_000)).toMatchObject({ examined: 600, jobs: 3, done: false });
    const g = fake([end], f.notes());
    expect(await pruneClosedJobs(g.db, Date.now() + 30_000)).toMatchObject({ examined: 610, jobs: 4, done: true });
    expect(g.calls[0]).toMatchObject({ after_scraped: 't2', after_id: 'id2' });
    const h = fake([full(7)]);
    expect(await pruneClosedJobs(h.db, Date.now() + 30_000)).toMatchObject({ examined: 300, jobs: 7, done: false });
    expect(h.notes()).toMatchObject({ after_id: 'id7' });
  });

  it('starts a fresh sweep at once when the mode changed, even right after a finished one', async () => {
    vi.stubEnv('RADAR_PRUNE_CLOSED', 'on');
    const f = fake([end], { mode: 'dry', examined: 9000, jobs: 8000, matches: 9, after_scraped: 't', after_id: 'id9' });
    expect(await pruneClosedJobs(f.db, Date.now() + 1000)).toMatchObject({ mode: 'on', examined: 10, jobs: 1 });
    expect(f.calls[0]).toMatchObject({ after_id: null });
    const finished = { mode: 'dry', examined: 9, jobs: 8, matches: 7, after_scraped: null, after_id: null };
    const g = fake([end], { ...finished, finished_at: new Date().toISOString() });
    expect(await pruneClosedJobs(g.db, Date.now() + 1000)).toMatchObject({ mode: 'on', examined: 10 });
  });
});

describe('runScrape', () => {
  it('reads nothing for an empty list of sources, and touches no table', async () => {
    const untouchable = new Proxy(
      {},
      {
        get: () => () => {
          throw new Error('database touched');
        },
      },
    );
    expect(await runScrape(untouchable as SupabaseClient, { companyIds: [] })).toMatchObject({ totalCompanies: 0 });
  });
});
