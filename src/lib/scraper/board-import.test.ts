import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '@/test/mock-fetch';
import { fakeDb, methods } from '@/lib/supabase/fake';
import { importBoards, JBA_SHA, shareReads } from './board-import';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lists = () =>
  mockFetch({
    [`job-board-aggregator/${JBA_SHA}/data/ashby_companies.json`]: ['sarvam', 'newco'],
    [`job-board-aggregator/${JBA_SHA}/data/greenhouse_companies.json`]: ['anthropic', 'retired-co'],
    [`job-board-aggregator/${JBA_SHA}/data/lever_companies.json`]: ['acme-labs'],
  });

describe('the public board list', () => {
  it('does nothing with the flag off', async () => {
    const fetch = lists();
    const { db, log } = fakeDb(() => ({}));
    expect(await importBoards(db, new Set())).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(log).toHaveLength(0);
  });

  it('adds only boards RADAR has never had, a few per run, and stops for good at the end', async () => {
    vi.stubEnv('RADAR_FLAGS', 'board_import');
    vi.stubEnv('RADAR_IMPORT_PER_RUN', '2');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    lists();
    const have = new Set(['ashby:sarvam', 'greenhouse:anthropic', 'greenhouse:retired-co']);
    const { db, log } = fakeDb(() => ({ data: null }));
    expect(await importBoards(db, have)).toBe(2);
    const rows = log
      .filter((q) => methods(q).includes('insert'))
      .map((q) => q.calls.find((c) => c[0] === 'insert')![1] as Record<string, string>);
    expect(rows).toMatchObject([
      { name: 'Newco', ats_provider: 'ashby', ats_identifier: 'newco', source: 'jba' },
      { name: 'Acme Labs', ats_provider: 'lever', careers_url: 'https://jobs.lever.co/acme-labs', source: 'jba' },
    ]);
    // Two were left and two went in: the list is done and is never fetched again.
    expect(log.some((q) => q.table === 'source_state' && methods(q).includes('upsert'))).toBe(true);
    const done = fakeDb(() => ({ data: { notes: { done: true } } }));
    const fetch = lists();
    expect(await importBoards(done.db, new Set())).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('gives imported boards a share of the reads, and none with the share at zero', () => {
    const b = (id: string, source: string | null = null) => ({ id, source });
    const list = [b('a'), b('j1', 'jba'), b('b'), b('c'), b('j2', 'jba'), b('d'), b('j3', 'jba'), b('e'), b('f')];
    expect(shareReads(list, 0.25).map((x) => x.id)).toEqual(['a', 'b', 'c', 'j1', 'd', 'e', 'f', 'j2', 'j3']);
    expect(shareReads(list, 0).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(shareReads([b('a')], 0.25)).toEqual([b('a')]);
  });
});
