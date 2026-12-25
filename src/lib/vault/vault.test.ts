import { expect, it } from 'vitest';
import { fakeDb, type Row } from '@/test/fake-db';
import { setMatchStatus } from './vault';

const sent = { stage: 'interview', applied_at: '2026-12-01T10:00:00.000Z' };
const move = async (status: 'applied' | 'dismissed' | 'saved') => {
  const rows: Row[] = [
    { id: 'a', user_id: 'ua', status: 'applied', ...sent },
    { id: 'b', user_id: 'ua', status: 'new', stage: null },
  ];
  const { updated } = await setMatchStatus(fakeDb({ match_scores: rows }), 'ua', ['a', 'b'], status);
  return { updated, rows };
};

it('never dismisses an application or starts it over, and undoes it when you ask', async () => {
  for (const status of ['dismissed', 'applied'] as const) {
    const { updated, rows } = await move(status);
    expect([updated, rows[1].status]).toEqual([1, status]);
    expect(rows[0]).toMatchObject({ status: 'applied', ...sent });
  }
  expect((await move('saved')).rows[0]).toMatchObject({ status: 'saved', stage: null, applied_at: null });
});

it('notes who knew of an application, and forgets it when you undo it', async () => {
  const rows: Row[] = [
    { id: 'a', user_id: 'ua', status: 'applied', source: 'gmail', other_sources: [], ...sent },
    { id: 'b', user_id: 'ua', status: 'new', source: null, other_sources: [] },
  ];
  const db = fakeDb({ match_scores: rows });
  await setMatchStatus(db, 'ua', ['a', 'b'], 'applied');
  expect(rows).toMatchObject([
    { source: 'gmail', other_sources: ['radar'], stage: 'interview' },
    { source: 'radar', other_sources: [] },
  ]);
  await setMatchStatus(db, 'ua', ['b'], 'saved');
  expect(rows[1]).toMatchObject({ source: null, other_sources: [] });
  await setMatchStatus(db, 'ua', ['b'], 'applied', null, 'manual');
  expect(rows[1].source).toBe('manual');
});
