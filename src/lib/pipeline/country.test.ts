import { beforeEach, expect, it, vi } from 'vitest';
import { homeOf } from '@/lib/geo/city-companies';
import { fakeDb, type Row } from '@/test/fake-db';
import { freeCountryLimited, hideCountryLimited, movedHome, restoreCountryLimited } from './country';

const { later } = vi.hoisted(() => ({ later: [] as (() => Promise<unknown>)[] }));
vi.mock('next/server', async (real) => ({
  ...(await real<typeof import('next/server')>()),
  after: (work: () => Promise<unknown>) => later.push(work),
}));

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

const jd = {
  us: 'You must be authorized to work in the United States.',
  india: 'You must be authorized to work in India.',
  open: 'Join us from wherever you are.',
};
const seed = (country: string) => {
  tables.user_profiles = [{ id: 'user_1', country }];
  tables.jobs = Object.entries(jd).map(([id, description]) => ({ id, description }));
  tables.match_scores = Object.keys(jd).map((id, i) => ({
    id: 'm-' + id,
    user_id: 'user_1',
    job_id: id,
    status: 'new',
    auto_saved: false,
    notes: null,
    score: 90 - i,
    first_seen_at: at(1),
    'jobs.is_active': true,
    jobs: { title: id, external_id: id, location: 'Remote', apply_url: '', companies: { name: 'Acme' } },
  }));
};

it('reads the limit against the country the account lives in', async () => {
  const moved = async (country: string) => {
    seed(country);
    return (await hideCountryLimited(fakeDb(tables), 'user_1', { since: at(0), pages: 1 })).map((m) => m.id);
  };
  expect(await moved('India')).toEqual(['m-us']);
  expect(await moved('USA')).toEqual(['m-india']);
  expect(await moved('France')).toEqual(['m-us', 'm-india']);
  expect(tables.match_scores.map((m) => m.notes)).toEqual([
    'Maybe: remote, needs the right to work in the United States',
    'Maybe: remote, needs the right to work in India',
    null,
  ]);
});

it('moving there and back leaves no job limited to the other country in the lists', async () => {
  seed('India');
  const notes = () => tables.match_scores.map((m) => m.notes);
  await hideCountryLimited(fakeDb(tables), 'user_1', { since: at(0), pages: 1 });
  const before = notes();
  const move = async (country: string) => {
    tables.user_profiles[0].country = country;
    await movedHome(fakeDb(tables), 'user_1', homeOf(country));
    for (const work of later.splice(0)) await work();
  };
  await move('USA');
  expect(notes()).toEqual([null, 'Maybe: remote, needs the right to work in India', null]);
  // Saved to the Vault meanwhile, by the match and not by hand, and first seen long ago.
  tables.match_scores[0] = { ...tables.match_scores[0], status: 'saved', auto_saved: true, first_seen_at: at(-90) };
  await move('India');
  expect(notes()).toEqual(before);
  expect(tables.match_scores[0]).toMatchObject({ status: 'new', auto_saved: false });
});

it('gives back the jobs of the country you have moved to, and no others', async () => {
  const [us, old, eu, canada] = [
    'Maybe: remote, needs the right to work in the United States',
    'Maybe: Hidden: needs the right to work in the United States',
    'Maybe: remote, needs the right to work in the EU',
    'Maybe: remote, needs the right to work in Canada',
  ];
  const left = async (home: string) => {
    const mine = [us, old, eu, canada, 'call them on Monday'].map((notes, i) => ({
      ...{ id: 'm' + i, user_id: 'user_1', status: 'new', notes },
    }));
    tables.match_scores = [...mine, { id: 'theirs', user_id: 'user_2', status: 'new', notes: us }];
    await freeCountryLimited(fakeDb(tables), 'user_1', home);
    return tables.match_scores.map((m) => m.notes);
  };
  expect(await left('usa')).toEqual([null, null, eu, canada, 'call them on Monday', us]);
  expect(await left('germany')).toEqual([us, old, null, canada, 'call them on Monday', us]);
  expect(await left('kenya')).toEqual([us, old, eu, canada, 'call them on Monday', us]);
});
