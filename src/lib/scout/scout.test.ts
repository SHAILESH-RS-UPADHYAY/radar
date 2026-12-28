import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { cardDrop, coverage, GHOST_DAYS, jdDrop, reconBadge, runLine, runScout, waiting, warnings } from './scout';
import type { Candidate } from './scout';
import type { SavedSearch } from './search';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const DAY = 86_400_000;
const job = (over: Partial<Candidate['jobs']> = {}): Candidate['jobs'] => ({
  title: 'AI Engineer',
  location: 'Bengaluru, India',
  work_type: 'in-office',
  posted_at: new Date(NOW - 2 * DAY).toISOString(),
  employer: 'Acme',
  companies: null,
  external_id: '7',
  apply_url: '',
  experience_required: null,
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  salary_period: null,
  ...over,
});
const cand = (id: string, over: Partial<Candidate> & { status?: string } = {}, j: Partial<Candidate['jobs']> = {}) => ({
  id,
  job_id: 'j' + id,
  score: 80,
  matching_skills: ['python', 'llm', 'rag'],
  missing_skills: ['go'],
  status: 'new',
  first_seen_at: new Date(NOW - DAY).toISOString(),
  ...over,
  jobs: { ...job(j), is_active: true },
});

beforeEach(() => vi.stubEnv('RADAR_FLAGS', 'scout'));
afterEach(() => vi.unstubAllEnvs());

const search = (over: Partial<SavedSearch> = {}): SavedSearch => ({
  id: 's1',
  user_id: 'ua',
  name: 'AI',
  terms: [],
  places: [],
  min_score: 0,
  ...over,
});

describe('what a card alone rules out', () => {
  const drop = (over: Partial<SavedSearch>, j: Partial<Candidate['jobs']> = {}, c: Partial<Candidate> = {}) =>
    cardDrop(search(over), cand('1', c, j), { USD: 1, INR: 90, EUR: 0.9 });

  it('needs a title word, a place and the score', () => {
    const s = { terms: ['ai engineer'], places: ['bengaluru', 'remote'], min_score: 70 };
    expect(drop(s)).toBeNull();
    expect(drop(s, {}, { score: 60 })).toBe('score');
    expect(drop(s, { title: 'Sales Associate' })).toBe('title');
    expect(drop(s, { location: 'Berlin' })).toBe('place');
    expect(drop(s, { location: 'Remote', work_type: 'remote' })).toBeNull();
    expect(drop({ max_years: null })).toBeNull();
  });

  it('reads title words whole: "ai" is not in Retail or Maintenance', () => {
    expect(drop({ terms: ['ai'] }, { title: 'AI/ML Developer' })).toBeNull();
    expect(drop({ terms: ['ai'] }, { title: 'Retail Trainee' })).toBe('title');
    expect(drop({ terms: ['ai'] }, { title: 'Maintenance Engineer' })).toBe('title');
    expect(drop({ terms: ['c++'] }, { title: 'C++ Developer' })).toBeNull();
    expect(drop({ terms: ['engineer'] }, { title: 'Platform Engineers' })).toBeNull();
  });

  it('finds a job title written another way', () => {
    expect(drop({ terms: ['AI engineer'] }, { title: 'AI/ML Engineer' })).toBeNull();
    expect(drop({ terms: ['AI engineer'] }, { title: 'Software Engineer, AI' })).toBeNull();
    expect(drop({ terms: ['ML engineer'] }, { title: 'Machine Learning Developer' })).toBeNull();
    expect(drop({ terms: ['AI engineer'] }, { title: 'AI Researcher' })).toBe('title');
    expect(drop({ terms: ['AI / ML Engineer'] }, { title: 'ML Engineer' })).toBeNull();
    // A level you wrote is a word like any other.
    expect(drop({ terms: ['junior'] }, { title: 'Junior Data Analyst' })).toBeNull();
    expect(drop({ terms: ['Junior Developer'] }, { title: 'Junior Software Engineer' })).toBeNull();
    expect(drop({ terms: ['Junior Developer'] }, { title: 'Mechanical Engineer' })).toBe('title');
  });

  it('knows a city by its other names, and India by its cities', () => {
    expect(drop({ places: ['Bangalore'] }, { location: 'Bengaluru, Karnataka' })).toBeNull();
    expect(drop({ places: ['India'] }, { location: 'Pune' })).toBeNull();
    expect(drop({ places: ['India'] }, { location: 'Berlin, Germany' })).toBe('place');
    expect(drop({ places: ['India', 'Worldwide'] }, { location: 'Berlin, Germany' })).toBeNull();
  });

  it('drops senior titles under the 2-year default, also before migration 045', () => {
    expect(drop({}, { title: 'Senior AI Engineer' })).toBe('senior');
    expect(drop({ max_years: 2 }, { title: 'Staff Engineer' })).toBe('senior');
    expect(drop({ max_years: 2 }, { title: 'Founding Engineer' })).toBeNull();
    expect(drop({ max_years: 2 }, { title: 'Member of Technical Staff' })).toBeNull();
    expect(drop({ max_years: null }, { title: 'Senior AI Engineer' })).toBeNull();
  });

  it('takes a senior word you wrote in the job titles, and no other', () => {
    expect(drop({ terms: ['Product Manager'] }, { title: 'Product Manager, Payments' })).toBeNull();
    expect(drop({ terms: ['Product Manager'] }, { title: 'Senior Product Manager' })).toBe('senior');
    expect(drop({ terms: ['Engineering Manager'] }, { title: 'Manager, Engineering' })).toBeNull();
    expect(drop({ terms: ['AI engineer', 'Product Manager'] }, { title: 'AI Engineer Manager' })).toBe('senior');
    expect(drop({ terms: ['technical'] }, { title: 'Member of Technical Staff' })).toBeNull();
  });

  it('takes remote only, or remote from anywhere', () => {
    expect(drop({ remote: 'remote' })).toBe('notRemote');
    expect(drop({ remote: 'remote' }, { location: 'Remote - US', work_type: null })).toBeNull();
    expect(drop({ remote: 'anywhere' })).toBe('notRemote');
    expect(drop({ remote: 'anywhere' }, { location: 'Remote (United States)', work_type: 'remote' })).toBe(
      'remoteLimited',
    );
    expect(drop({ remote: 'anywhere' }, { location: 'Remote', work_type: 'remote' })).toBeNull();
    expect(drop({ remote: 'anywhere' }, { location: 'Worldwide', work_type: null })).toBeNull();
    expect(drop({ remote: 'anywhere' }, { location: 'Remote, India', work_type: 'remote' })).toBeNull();
  });

  it('lets the remote filter bring in open remote jobs beside your cities', () => {
    const open = { location: 'Remote', work_type: 'remote' };
    expect(drop({ places: ['Pune'] }, open)).toBe('place');
    expect(drop({ places: ['Pune'], remote: 'remote' }, open)).toBeNull();
    expect(drop({ places: ['Pune'], remote: 'anywhere' }, open)).toBeNull();
    expect(drop({ places: ['Pune'], remote: 'remote' }, { location: 'Remote (Germany)', work_type: 'remote' })).toBe(
      'place',
    );
  });

  it('keeps AI companies only, by their board or their name', () => {
    expect(drop({ ai_only: true })).toBe('notAi');
    expect(drop({ ai_only: true }, { employer: 'Anthropic' })).toBeNull();
    expect(drop({ ai_only: true }, { employer: null, companies: { name: 'Anthropic' } })).toBeNull();
  });

  it('holds a yearly pay floor in its own currency, and keeps a job that states no pay', () => {
    const inr = { pay_floor: 1_000_000, pay_currency: 'INR' };
    const pay = (min: number | null, max: number | null, currency: string, period: string | null = 'year') => ({
      salary_min: min,
      salary_max: max,
      salary_currency: currency,
      salary_period: period,
    });
    expect(drop(inr)).toBeNull();
    expect(drop(inr, pay(600_000, 900_000, 'INR'))).toBe('pay');
    expect(drop(inr, pay(800_000, 1_200_000, 'INR'))).toBeNull();
    // Exactly the floor: 8.2 lakh times 100,000 is 819,999.9999999999.
    expect(drop({ pay_floor: 820_000, pay_currency: 'INR' }, pay(820_000, null, 'INR'))).toBeNull();
    // $20,000 a year is 18 lakh at 90; $10,000 is 9 lakh; $8 an hour is about 15 lakh a year.
    expect(drop(inr, pay(20_000, null, 'USD'))).toBeNull();
    expect(drop(inr, pay(10_000, null, 'USD'))).toBe('pay');
    expect(drop(inr, pay(8, null, 'USD', 'hour'))).toBeNull();
    expect(drop(inr, pay(4, null, 'USD', 'hour'))).toBe('pay');
    // A currency with no rate cannot be compared: the job stays.
    expect(drop(inr, pay(10, 20_000, 'AED'))).toBeNull();
    expect(cardDrop(search(inr), cand('1', {}, pay(10_000, null, 'USD')), null)).toBeNull();
  });
});

describe('what the JD rules out', () => {
  const drop = (over: Partial<SavedSearch>, jd: string | null, j: Partial<Candidate['jobs']> = {}) =>
    jdDrop(search(over), cand('1', {}, j), jd);

  it('drops a 5+ years job and keeps a 0-2 years one', () => {
    expect(drop({ max_years: 2 }, '5+ years of experience in Python')).toBe('years');
    expect(drop({ max_years: 2 }, '0-2 years of experience in Python')).toBeNull();
    expect(drop({ max_years: 2 }, '5+ years preferred but not required')).toBeNull();
    expect(drop({ max_years: null }, '5+ years of experience in Python')).toBeNull();
    // Exact, where the stored bucket "3-5" cannot tell 3 from 5.
    expect(drop({ max_years: 4 }, '5 years of Python')).toBe('years');
    expect(drop({ max_years: 4 }, '4 years of Python')).toBeNull();
  });

  it('falls back to the stored bucket when the JD says nothing or was not read', () => {
    expect(drop({}, 'Great team', { experience_required: '3-5' })).toBe('years');
    expect(drop({}, null, { experience_required: '5+' })).toBe('years');
    expect(drop({}, null, { experience_required: '0-1' })).toBeNull();
    expect(drop({}, null)).toBeNull();
  });

  it('asks a job abroad for a visa or relocation, and leaves India and open remote alone', () => {
    const berlin = { location: 'Berlin, Germany', work_type: 'in-office' };
    expect(drop({ visa: true }, 'We build robots.', berlin)).toBe('visa');
    expect(drop({ visa: true }, 'Visa sponsorship is available.', berlin)).toBeNull();
    expect(drop({ visa: true }, 'We offer relocation support.', berlin)).toBeNull();
    expect(drop({ visa: true }, 'We build robots.')).toBeNull();
    expect(drop({ visa: true }, 'We build robots.', { location: 'Remote', work_type: 'remote' })).toBeNull();
    expect(drop({ visa: false }, 'We build robots.', berlin)).toBeNull();
    // Not read: nothing is said against it.
    expect(drop({ visa: true }, null, berlin)).toBeNull();
  });

  it('drops a remote job whose JD ties it to one country, for remote from anywhere', () => {
    const remote = { location: 'Remote', work_type: 'remote' };
    const jd = 'You must be authorized to work in the United States.';
    expect(drop({ remote: 'anywhere' }, jd, remote)).toBe('remoteLimited');
    expect(drop({ remote: 'remote' }, jd, remote)).toBeNull();
  });
});

it('reads "abroad" against the country the account lives in', () => {
  const us = cand('1', {}, { location: 'Remote (US)', work_type: 'remote' });
  const open = cand('2', {}, { location: 'Remote', work_type: 'remote' });
  const berlin = cand('3', {}, { location: 'Berlin, Germany' });
  const wide = search({ remote: 'anywhere' });
  expect(cardDrop(wide, us, null)).toBe('remoteLimited');
  expect(cardDrop(wide, us, null, 'usa')).toBeNull();
  const jd = 'You must be authorized to work in the United States.';
  expect(jdDrop(wide, open, jd)).toBe('remoteLimited');
  expect(jdDrop(wide, open, jd, 'usa')).toBeNull();
  const visa = search({ visa: true });
  expect(jdDrop(visa, berlin, 'We build robots.')).toBe('visa');
  expect(jdDrop(visa, berlin, 'We build robots.', 'germany')).toBeNull();
  expect(jdDrop(visa, cand('4'), 'We build robots.', 'germany')).toBe('visa');
});

describe('scout matching', () => {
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
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());
  const run = (
    opts: {
      flagged?: boolean;
      rows?: { id: string; status: string; first_seen_at: string }[];
      missing?: boolean;
      jds?: Record<string, string>;
      searches?: Partial<SavedSearch>[];
      fail?: string;
      max?: number;
      country?: string;
    } = {},
  ) => {
    const { db, log } = fakeDb((q: Recorded) => {
      if (opts.fail && q.table === opts.fail && q.calls[0][0] !== 'update')
        return { error: { code: '57014', message: 'statement timeout' } };
      if (q.table === 'saved_searches' && q.calls[0][0] === 'select')
        return opts.missing
          ? { error: { code: 'PGRST205', message: 'Could not find the table' } }
          : { data: (opts.searches ?? [{ terms: ['ai'], min_score: 70 }]).map((o) => search(o)) };
      if (q.table === 'user_profiles')
        return {
          data: {
            flags: opts.flagged ? ['scout'] : [],
            plan: 'free',
            email: null,
            max_exp_years: opts.max ?? null,
            country: opts.country ?? null,
          },
        };
      if (q.table === 'usage_daily') return { data: [] };
      if (q.table === 'match_scores') {
        // As PostgREST: this status only, first seen since, after the cursor, at most 1,000 rows a read.
        const arg = (m: string, col: string) => q.calls.find((c) => c[0] === m && c[1] === col)?.[2] as string;
        const after = arg('gt', 'id');
        return {
          data: (opts.rows ?? [cand('m1'), cand('m2', { status: 'applied' }, { title: 'AI Tester' })])
            .filter((r) => r.status === arg('eq', 'status'))
            .filter((r) => r.first_seen_at >= (arg('gte', 'first_seen_at') ?? ''))
            .filter((r) => !after || r.id > after)
            .sort((a, b) => (a.id < b.id ? -1 : 1))
            .slice(0, 1000),
        };
      }
      if (q.table === 'jobs') {
        const ids = q.calls.find((c) => c[0] === 'in')![2] as string[];
        return { data: ids.map((id) => ({ id, description: opts.jds?.[id] ?? '' })) };
      }
      if (q.table === 'scout_items') {
        const rows = q.calls.find((c) => c[0] === 'upsert')![1] as { match_id: string }[];
        return { data: rows.map((r) => ({ match_id: r.match_id })) };
      }
    });
    const added = () =>
      log
        .filter((q) => q.table === 'scout_items')
        .flatMap((q) => q.calls.find((c) => c[0] === 'upsert')![1] as { match_id: string; flags: string[] }[]);
    return { go: () => runScout(db, NOW), log, added };
  };

  it('adds what fits, skips what you applied to, and writes one digest', async () => {
    const { go, log, added } = run();
    expect(await go()).toMatchObject({ users: 1, found: 1 });
    expect(added().map((r) => r.match_id)).toEqual(['m1']);
    const digests = log.filter((q) => q.table === 'ops_events');
    expect(digests).toHaveLength(1);
    expect(JSON.stringify(digests[0].calls)).toContain('scout:2026-12-21T10:00');
    expect(JSON.stringify(digests[0].calls)).toContain('Recon found 1 new job for your saved searches');
  });

  it('finds an account in the USA the remote jobs of the USA', async () => {
    const rows = [cand('m1', {}, { location: 'Remote (US)', work_type: 'remote' })];
    const jds = { jm1: 'You must be authorized to work in the United States.' };
    const opts = { rows, jds, searches: [{ remote: 'anywhere' as const }] };
    const usa = run({ ...opts, country: 'USA' });
    await usa.go();
    expect(usa.added().map((r) => r.match_id)).toEqual(['m1']);
    const india = run(opts);
    await india.go();
    expect(india.added()).toEqual([]);
  });

  it('drops a 5+ years job, keeps a 0-2 years one, and counts what each filter dropped', async () => {
    const { go, added } = run({
      rows: [
        cand('m1'),
        cand('m2', {}, { title: 'AI Developer' }),
        cand('m3', {}, { title: 'AI Researcher' }),
        cand('m4', {}, { title: 'Senior AI Engineer' }),
        cand('m5', {}, { title: 'Data Analyst' }),
        cand('m6', { score: 10 }, { title: 'AI Tester' }),
      ],
      jds: { jm1: '0-2 years of experience with Python', jm2: '5+ years of experience with Python', jm3: 'Great team' },
    });
    const r = await go();
    expect(added().map((i) => [i.match_id, i.flags])).toEqual([
      ['m1', []],
      ['m3', ['exp not stated']],
    ]);
    expect(r.searches).toEqual([{ id: 's1', looked: 6, fit: 2, dropped: { score: 1, title: 1, senior: 1, years: 1 } }]);
    expect(runLine(r.searches![0])).toBe(
      'search s1: looked at 6 matches, 2 fit, left out: match score 1, other job titles 1, senior titles 1, asks more years 1',
    );
  });

  it('counts in its digest what the inbox shows: not what the maximum in Preferences holds back', async () => {
    const senior = cand('m2', {}, { title: 'Senior AI Engineer' });
    const any = [{ max_years: null }];
    const both = run({ max: 2, searches: any, rows: [cand('m1'), senior] });
    expect(await both.go()).toMatchObject({ found: 1 });
    expect(JSON.stringify(both.log.filter((q) => q.table === 'ops_events'))).toContain('Recon found 1 new job for');
    // The search takes any experience, so both are kept: a higher maximum shows the second at once.
    expect(both.added().map((r) => r.match_id)).toEqual(['m1', 'm2']);
    const none = run({ max: 2, searches: any, rows: [senior] });
    expect(await none.go()).toMatchObject({ found: 0 });
    expect(none.log.some((q) => q.table === 'ops_events')).toBe(false);
  });

  it('applies each search’s own filters', async () => {
    const { go, added } = run({
      searches: [
        { id: 's1', remote: 'remote' },
        { id: 's2', max_years: null, ai_only: true },
      ],
      rows: [cand('m1'), cand('m2', {}, { employer: 'Anthropic', title: 'Senior Engineer' })],
      jds: { jm2: '8+ years' },
    });
    const r = await go();
    expect(added().map((i) => i.match_id)).toEqual(['m2']);
    expect(r.searches!.map((s) => [s.id, s.fit, s.dropped])).toEqual([
      ['s1', 0, { senior: 1, notRemote: 1 }],
      ['s2', 1, { notAi: 1 }],
    ]);
  });

  it('judges the last 7 days again on every run, except what is in the inbox already', async () => {
    // A job without its own vector gets an estimated score first, days before the real one.
    const seen = { first_seen_at: new Date(NOW - 6 * DAY).toISOString() };
    const had = { ...cand('m2', seen, { title: 'AI Tester' }), scout_items: [{ id: 'i1' }] };
    const { go, added } = run({ rows: [cand('m1', seen), had] });
    expect((await go()).searches).toMatchObject([{ looked: 1, fit: 1 }]);
    expect(added().map((i) => i.match_id)).toEqual(['m1']);
  });

  it('leaves out a role you applied to through another listing', async () => {
    const { go, added } = run({
      rows: [cand('m1'), cand('m2', { status: 'applied' }), cand('m3', {}, { employer: 'Beta' })],
    });
    await go();
    expect(added().map((i) => i.match_id)).toEqual(['m3']);
  });

  it('looks past the first 1,000 matches', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => cand('m' + String(i).padStart(4, '0')));
    const { go, added } = run({ rows });
    expect(await go()).toMatchObject({ found: 1500 });
    expect(new Set(added().map((r) => r.match_id)).size).toBe(1500);
  });

  it('counts an account whose read or write fails: the next run looks at the same days again', async () => {
    for (const fail of ['match_scores', 'jobs', 'scout_items']) {
      expect(await run({ fail }).go(), fail).toMatchObject({ users: 0, found: 0, failed: 1 });
    }
  });

  it('does nothing without the flag, and skips quietly before the migration', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await run().go()).toMatchObject({ users: 0, found: 0 });
    expect(await run({ flagged: true }).go()).toMatchObject({ users: 1, found: 1 });
    expect(await run({ missing: true }).go()).toMatchObject({ users: 0, skipped: expect.any(String) });
  });

  it('leaves out a job first seen over a week ago, and flags one you had under another id as a repost', async () => {
    const old = { first_seen_at: new Date(NOW - 9 * DAY).toISOString() };
    const { go, added } = run({
      rows: [cand('m1', { ...old, status: 'dismissed' }), cand('m2', old, { title: 'AI Tester' }), cand('m3')],
      jds: { jm3: '1 year of Python' },
    });
    expect((await go()).searches).toMatchObject([{ looked: 1, fit: 1 }]);
    expect(added().map((i) => [i.match_id, i.flags])).toEqual([['m3', ['repost']]]);
  });
});

describe('the inbox', () => {
  const item = (id: string, over: object = {}, j: Partial<Candidate['jobs']> = {}, score = 80) => ({
    id,
    status: 'new',
    created_at: '2026-12-21T10:00:00Z',
    search_id: 's1',
    match_scores: cand(id, { score }, j),
    ...over,
  });
  const read = async (
    rows: unknown[],
    searches = [search()],
    max: number | null = null,
    applied: unknown[] = [],
    country: string | null = null,
  ) => {
    const { db, log } = fakeDb((q) => {
      if (q.table === 'user_profiles') return { data: { max_exp_years: max, country } };
      if (q.table === 'saved_searches') return { data: searches };
      if (q.table === 'match_scores') return { data: applied };
      const [, from, to] = q.calls.find((c) => c[0] === 'range') as [string, number, number];
      return { data: rows.slice(from, to + 1) };
    });
    const { items } = await waiting(db, 'ua');
    // A posting that closed, and a match you dismissed or applied to, is on offer no more.
    const list = log.find((q) => q.table === 'scout_items')!.calls;
    expect(list).toContainEqual(['in', 'match_scores.status', ['new', 'saved']]);
    expect(list).toContainEqual(['eq', 'match_scores.jobs.is_active', true]);
    for (const q of log) expect(q.calls).toContainEqual(['eq', q.table === 'user_profiles' ? 'id' : 'user_id', 'ua']);
    return items!.map((i) => [i.id, i.out]);
  };
  const senior = { title: 'Senior Engineer' };

  it('marks what its search would leave out today, and never an item you put off or whose search is gone', async () => {
    const rows = [
      item('a'),
      item('b', {}, senior),
      item('c', {}, { experience_required: '5+' }),
      item('d', { status: 'later' }, senior),
      item('e', { search_id: null }, senior),
    ];
    expect(await read(rows)).toEqual([
      ['a', null],
      ['b', 'senior'],
      ['c', 'years'],
      ['d', null],
      ['e', null],
    ]);
  });

  it('keeps a remote job of the country the account lives in', async () => {
    const rows = [item('a', {}, { location: 'Remote (US)', work_type: 'remote' })];
    const wide = [search({ remote: 'anywhere' })];
    expect(await read(rows, wide)).toEqual([['a', 'remoteLimited']]);
    expect(await read(rows, wide, null, [], 'USA')).toEqual([['a', null]]);
  });

  it('keeps an item another of your searches still takes', async () => {
    const any = search({ id: 's2', max_years: null });
    expect(await read([item('a', {}, senior)], [search(), any])).toEqual([['a', null]]);
    expect(await read([item('a', {}, senior)], [search(), { ...any, terms: ['data'] }])).toEqual([['a', 'senior']]);
  });

  it('holds every search to the maximum in Preferences too, whichever is lower', async () => {
    const rows = [item('a', {}, { experience_required: '3-5' }), item('b', {}, senior), item('c')];
    const any = [search({ max_years: null })];
    expect(await read(rows, any)).toEqual([
      ['a', null],
      ['b', null],
      ['c', null],
    ]);
    expect(await read(rows, any, 2)).toEqual([
      ['a', 'years'],
      ['b', 'senior'],
      ['c', null],
    ]);
    expect(await read([item('a', {}, { experience_required: '1-3' })], [search({ max_years: 0 })], 2)).toEqual([
      ['a', 'years'],
    ]);
    // A removed search holds nothing any more; Preferences still do. What you put off stays.
    const others = [item('d', { search_id: null }, senior), item('e', { status: 'later' }, senior)];
    expect(await read(others, any, 2)).toEqual([
      ['d', 'senior'],
      ['e', null],
    ]);
  });

  it('drops a role you applied to through another listing', async () => {
    const applied = [cand('x', { status: 'applied' })];
    expect(await read([item('a'), item('b', {}, { employer: 'Beta' })], undefined, null, applied)).toEqual([
      ['b', null],
    ]);
  });

  it('keeps a senior word its search asks for, whatever the maximum in Preferences', async () => {
    const pm = [search({ terms: ['Product Manager'] })];
    const rows = [item('a', {}, { title: 'Product Manager' }), item('b', {}, { title: 'Senior Product Manager' })];
    expect(await read(rows, pm, 2)).toEqual([
      ['a', null],
      ['b', 'senior'],
    ]);
  });

  it('shows the newest run first, and its best match on top', async () => {
    const old = { created_at: '2026-12-20T10:00:00Z' };
    const rows = [item('a', {}, {}, 70), item('b', {}, {}, 90), item('c', old, {}, 99)];
    expect((await read(rows)).map(([id]) => id)).toEqual(['b', 'a', 'c']);
  });

  it('lists more than one read holds', async () => {
    expect(await read(Array.from({ length: 1200 }, (_, i) => item('i' + i)))).toHaveLength(1200);
  });
});

describe('the dashboard Recon link', () => {
  const badge = (opts: { flagged?: boolean; items?: object[]; error?: { code: string; message: string } }) => {
    const { db, log } = fakeDb((q: Recorded) => {
      if (q.table === 'user_profiles') return { data: { flags: opts.flagged ? ['scout'] : [] } };
      if (q.table === 'saved_searches') return { data: [search()] };
      if (q.table === 'scout_items') return opts.error ? { error: opts.error } : { data: opts.items ?? [] };
    });
    return { get: () => reconBadge(db, 'ua'), log };
  };

  it('is hidden when Recon is off for the account, without counting', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    const { get, log } = badge({});
    expect(await get()).toBeNull();
    expect(log.some((q) => q.table === 'scout_items')).toBe(false);
  });

  it('counts your new items its filters keep, when it is on', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    const one = (status: string, title = 'AI Engineer') => ({
      status,
      search_id: 's1',
      match_scores: cand('1', {}, { title }),
    });
    const { get, log } = badge({
      flagged: true,
      items: [one('new'), one('new'), one('later'), one('new', 'Senior AI Engineer')],
    });
    expect(await get()).toEqual({ waiting: 2 });
    expect(log.find((r) => r.table === 'scout_items')!.calls).toContainEqual(['eq', 'user_id', 'ua']);
  });

  it('hides before the migration and keeps the link without a count on other errors', async () => {
    vi.stubEnv('RADAR_FLAGS', 'scout');
    expect(await badge({ error: { code: 'PGRST205', message: 'Could not find the table' } }).get()).toBeNull();
    expect(await badge({ error: { code: '57014', message: 'timeout' } }).get()).toEqual({ waiting: null });
  });
});
