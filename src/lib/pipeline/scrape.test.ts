import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { called, fakeDb } from '@/lib/supabase/fake';
import {
  closeExpired,
  closeLongGone,
  closurePolicy,
  dueForScrape,
  failedReadAt,
  keepStoredIds,
  pruneClosedJobs,
  readRank,
  runScrape,
  sitsOut,
  sittingOut,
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

  it('tries a failed read of Jobs by Workable again two hours later, and a quota API after its full interval', () => {
    const due = (provider: string, hoursLater: number) =>
      dueForScrape(
        { ats_provider: provider, last_scraped_at: failedReadAt(provider, now) },
        now + hoursLater * 3600_000,
      );
    expect(due('workablejobs', 1)).toBe(false);
    expect(due('workablejobs', 2)).toBe(true);
    // A failed call to a search API spent its quota all the same.
    expect(failedReadAt('jooble', now)).toBe(new Date(now).toISOString());
    expect(due('jooble', 10)).toBe(false);
    expect(failedReadAt('greenhouse', now)).toBe(new Date(now).toISOString());
  });
});

describe('keepStoredIds', () => {
  const job = (external_id: string, description: string, more: object = {}) =>
    ({
      external_id,
      title: 'FBS Scrum Master III',
      employer: 'Capgemini',
      work_type: 'in-office',
      description,
      ...more,
    }) as Parameters<typeof keepStoredIds>[2][number];
  // What the board's table holds: one open job per line, with its text.
  const table = (rows: (ReturnType<typeof job> & { is_active?: boolean })[]) =>
    fakeDb((q) =>
      called(q, 'select', 'external_id, description')
        ? { data: rows.map((r) => ({ external_id: r.external_id, description: r.description })) }
        : { data: rows },
    );
  const known = (...ids: string[]) => new Map(ids.map((id) => [id, {}]));

  it('keeps a role under the id it is stored with when the board lists it under a later one', async () => {
    // The first listing (old-1) is older than a month now: the read holds the re-post only.
    const { db, log } = table([
      job('old-1', 'Run the  sprints.\nIn Pune.'),
      job('here-1', 'Run the sprints. In Pune.'),
    ]);
    const arrived = [job('new-1', 'Run the sprints. In Pune.'), job('here-1', 'Run the sprints. In Pune.')];
    expect(await keepStoredIds(db, 'board', arrived, known('old-1', 'here-1'))).toBe(1);
    expect(arrived.map((j) => j.external_id)).toEqual(['old-1', 'here-1']);
    expect(called(log[0], 'eq', 'is_active', true)).toBe(true);
    expect(called(log[1], 'in', 'external_id', ['old-1'])).toBe(true);
  });

  it('leaves another role alone: other text, another employer, another way of working', async () => {
    const { db } = table([job('old-1', 'Run the sprints.')]);
    const arrived = [
      job('new-1', 'Run the releases.'),
      job('new-2', 'Run the sprints.', { employer: 'Weekday AI' }),
      job('new-3', 'Run the sprints.', { work_type: 'remote' }),
    ];
    expect(await keepStoredIds(db, 'board', arrived, known('old-1'))).toBe(0);
    expect(arrived.map((j) => j.external_id)).toEqual(['new-1', 'new-2', 'new-3']);
  });

  it('gives one stored job to one arriving job, so no two rows of a write share an id', async () => {
    const { db } = table([job('old-1', 'Run the sprints.')]);
    const arrived = [job('new-1', 'Run the sprints.'), job('new-2', 'Run the sprints.')];
    expect(await keepStoredIds(db, 'board', arrived, known('old-1'))).toBe(1);
    expect(arrived.map((j) => j.external_id)).toEqual(['old-1', 'new-2']);
  });

  it('asks nothing when every job is known or the board is new, and changes nothing when the read fails', async () => {
    const none = fakeDb();
    expect(await keepStoredIds(none.db, 'board', [job('a', 'x')], known('a'))).toBe(0);
    expect(await keepStoredIds(none.db, 'board', [job('a', 'x')], known())).toBe(0);
    expect(none.log).toEqual([]);
    const broken = fakeDb(() => ({ error: { message: 'down' } }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrived = [job('new-1', 'x')];
    expect(await keepStoredIds(broken.db, 'board', arrived, known('old-1'))).toBe(0);
    expect(arrived[0].external_id).toBe('new-1');
    expect(warn).toHaveBeenCalledWith('[SCRAPE] stored ids not checked:', 'down');
    warn.mockRestore();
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

describe('readRank', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
  const board = (over: object) => ({ id: 'a', name: 'A', ats_provider: 'ashby', ats_identifier: 'a', ...over });
  const rank = (over: object, ai = false) =>
    readRank(board(over) as never, { alerts: new Set(['linkedin_email']), ai }, now);

  it('puts a Europe or Gulf board ahead once it is 20 hours unread, or never read', () => {
    expect(rank({ country: 'Germany', last_scraped_at: ago(21) })).toBe(1);
    expect(rank({ country: 'UAE', last_scraped_at: null })).toBe(1);
    expect(rank({ country: ' united kingdom ', last_scraped_at: ago(30) })).toBe(1);
    expect(rank({ country: 'Germany', last_scraped_at: ago(19) })).toBe(0);
  });

  it('leaves other countries and the public list in the queue', () => {
    expect(rank({ country: 'India', last_scraped_at: ago(40) })).toBe(0);
    expect(rank({ country: null, last_scraped_at: null })).toBe(0);
    expect(rank({ country: 'Germany', last_scraped_at: ago(40), source: 'jba' })).toBe(0);
  });

  it('keeps alert mails first and the AI companies with them', () => {
    expect(rank({ ats_provider: 'linkedin_email', country: 'India', last_scraped_at: ago(1) })).toBe(2);
    expect(rank({ country: 'India', last_scraped_at: ago(1) }, true)).toBe(1);
  });
});

describe('sitsOut', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const read = (status: string, h: number) => ({ status, scraped_at: new Date(now - h * 3600_000).toISOString() });
  const failed = (n: number, lastHoursAgo: number) =>
    Array.from({ length: n }, (_, i) => read('failed', lastHoursAgo + i * 3));

  it('lets a source with fewer than three failures in a row take its turn', () => {
    expect(sitsOut([], now)).toBe(false);
    expect(sitsOut(failed(2, 1), now)).toBe(false);
    expect(sitsOut([read('failed', 1), read('failed', 4), read('success', 7), read('failed', 10)], now)).toBe(false);
  });

  it('waits 12 hours after three, 24 after four and 48 after five or more', () => {
    expect(sitsOut(failed(3, 11), now)).toBe(true);
    expect(sitsOut(failed(3, 13), now)).toBe(false);
    expect(sitsOut(failed(4, 23), now)).toBe(true);
    expect(sitsOut(failed(4, 25), now)).toBe(false);
    expect(sitsOut(failed(9, 47), now)).toBe(true);
    expect(sitsOut(failed(9, 49), now)).toBe(false);
  });

  it('counts only the failures since the last read that worked', () => {
    expect(sitsOut([...failed(3, 1), read('partial', 12), ...failed(5, 15)], now)).toBe(true);
    expect(sitsOut([read('success', 1), ...failed(5, 4)], now)).toBe(false);
  });
});

describe('sittingOut', () => {
  it('names the sources whose last three reads failed, from the read log', async () => {
    const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    const rows = [
      ...[1, 4, 7].map((h) => ({ company_id: 'broken', status: 'failed', scraped_at: at(h) })),
      { company_id: 'mended', status: 'success', scraped_at: at(1) },
      ...[4, 7, 10].map((h) => ({ company_id: 'mended', status: 'failed', scraped_at: at(h) })),
      { company_id: 'once', status: 'failed', scraped_at: at(2) },
    ];
    const g = fakeDb((q) => {
      const failedOnly = q.calls.some(([m, col, v]) => m === 'eq' && col === 'status' && v === 'failed');
      return {
        data: failedOnly ? rows.filter((r) => r.status === 'failed') : rows.filter((r) => r.company_id !== 'once'),
      };
    });
    const out = await sittingOut(g.db);
    expect([...out.keys()]).toEqual(['broken']);
    // Three failures in a row: read again 12 hours after the last of them.
    expect(out.get('broken')?.failed).toBe(3);
    expect(Date.parse(out.get('broken')!.until)).toBeGreaterThan(Date.now());
    expect(Date.parse(out.get('broken')!.until)).toBeLessThanOrEqual(Date.now() + 12 * 3600_000);
    expect(called(g.log[1], 'in', 'company_id', ['broken', 'mended'])).toBe(true);
  });

  it('asks the log once when nothing failed three times', async () => {
    const g = fakeDb(() => ({ data: [{ company_id: 'once' }] }));
    expect((await sittingOut(g.db)).size).toBe(0);
    expect(g.log).toHaveLength(1);
  });
});
