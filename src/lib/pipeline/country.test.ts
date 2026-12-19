import { beforeEach, expect, it, vi } from 'vitest';
import { fakeDb, type Row } from '@/test/fake-db';
import { restoreCountryLimited } from './country';

const tables: Record<string, Row[]> = {};
const DAY = 86_400_000;
const at = (d: number) => new Date(Date.parse('2026-12-01T00:00:00Z') + d * DAY).toISOString();
const row = (id: string, notes: string | null, dismissedAfterDays: number): Row => ({
  id,
  user_id: 'user_1',
  status: 'dismissed',
  notes,
  first_seen_at: at(0),
  status_changed_at: at(dismissedAfterDays),
});

beforeEach(() => {
  vi.restoreAllMocks();
  tables.match_scores = [
    row('a', 'Hidden: needs the right to work in the United States', 0.2),
    row('b', 'Hidden: needs the right to work in Canada', 9), // brought back with UNDO, then dismissed by hand
    row('c', null, 0.1), // dismissed by hand
    { ...row('d', 'Hidden: needs the right to work in Canada', 0.5), user_id: 'user_2' },
  ];
});

it('brings the country check’s own dismissals back into MAYBE, keeping the old reason, and leaves yours alone', async () => {
  expect(await restoreCountryLimited(fakeDb(tables), 'user_1')).toBe(1);
  const [a, b, c, d] = tables.match_scores;
  expect(a).toMatchObject({ status: 'new', notes: 'Maybe: Hidden: needs the right to work in the United States' });
  expect(b.status).toBe('dismissed');
  expect(c.status).toBe('dismissed');
  expect(d.status).toBe('dismissed');
  expect(await restoreCountryLimited(fakeDb(tables), 'user_1')).toBe(0);
});
