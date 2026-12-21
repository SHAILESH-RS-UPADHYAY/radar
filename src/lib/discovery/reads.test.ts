import { describe, expect, it } from 'vitest';
import { called, fakeDb, methods } from '@/lib/supabase/fake';
import { DISCOVERY_PAGE, every, newPage } from './reads';

const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: 'id' + (from + i) }));

describe('every', () => {
  it('reads page after page from the last id read, never by offset, and returns every row', async () => {
    const pages = [ids(0, 1000), ids(1000, 1000), ids(2000, 3)];
    const { db, log } = fakeDb(() => ({ data: pages.shift() }));
    const read = await every(db, 'u1', 'id', 'saved');
    expect(read.error).toBeNull();
    expect(read.data).toHaveLength(2003);
    expect(log).toHaveLength(3);
    expect(called(log[0], 'eq', 'user_id', 'u1') && called(log[0], 'eq', 'status', 'saved')).toBe(true);
    expect(methods(log[0])).not.toContain('gt');
    expect(called(log[1], 'gt', 'id', 'id999')).toBe(true);
    expect(called(log[2], 'gt', 'id', 'id1999')).toBe(true);
    for (const q of log) expect(methods(q)).not.toContain('range');
  });

  it('stops at an exact page boundary with one empty read, and hands back an error', async () => {
    const pages = [ids(0, 1000), []];
    const full = fakeDb(() => ({ data: pages.shift() }));
    expect((await every(full.db, 'u1', 'id', 'applied')).data).toHaveLength(1000);
    expect(full.log).toHaveLength(2);
    const broken = fakeDb(() => ({ error: { message: 'statement timeout' } }));
    expect(await every(broken.db, 'u1', 'id', 'saved')).toEqual({
      data: null,
      error: { message: 'statement timeout' },
    });
  });
});

describe('newPage', () => {
  const page = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, score: 90 - (i % 5) }));

  it('reads only new matches on open jobs of this account, best first, and gives the cursor of a full page', async () => {
    const { db, log } = fakeDb(() => ({ data: page(DISCOVERY_PAGE) }));
    const read = await newPage(db, 'u1', 'id, score', false, null);
    expect(read.next).toBe('86_m' + (DISCOVERY_PAGE - 1));
    const q = log[0];
    expect(called(q, 'eq', 'user_id', 'u1') && called(q, 'eq', 'status', 'new')).toBe(true);
    expect(called(q, 'eq', 'jobs.is_active', true)).toBe(true);
    expect(called(q, 'limit', DISCOVERY_PAGE)).toBe(true);
    expect(methods(q)).not.toContain('lte');
  });

  it('starts the next page at the cursor and ends the list on a short page', async () => {
    const { db, log } = fakeDb(() => ({ data: page(7) }));
    const read = await newPage(db, 'u1', 'id, score', false, { score: 80, id: 'abc' });
    expect(read.next).toBeNull();
    expect(called(log[0], 'lte', 'score', 80)).toBe(true);
    expect(called(log[0], 'or', 'score.lt.80,id.lt.abc')).toBe(true);
  });
});
