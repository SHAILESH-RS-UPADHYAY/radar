import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import {
  applyLink,
  DEFAULT_PLACES,
  DEFAULT_TERMS,
  jsearchSettings,
  pickQuery,
  queriesFor,
  readSettings,
  runJsearch,
  searchWith,
  toJob,
} from './jsearch';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const item = (over: object = {}) => ({
  job_id: 'abc==',
  job_title: 'AI Engineer',
  employer_name: 'Acme',
  job_description: '<p>Build agents with Python.</p>',
  job_city: 'Pune',
  job_country: 'IN',
  job_apply_link: 'https://www.linkedin.com/jobs/view/1',
  job_posted_at_timestamp: 1798000000,
  ...over,
});

describe('settings', () => {
  it('fall back to the default terms and places, and to a week', () => {
    expect(readSettings(null)).toEqual({ terms: DEFAULT_TERMS, places: DEFAULT_PLACES, posted: 'week' });
    expect(readSettings({ terms: 'not a list' }).terms).toEqual(DEFAULT_TERMS);
  });

  it('trim, drop repeats, and refuse a list that is too long or a date filter the API does not have', () => {
    expect(jsearchSettings.parse({ terms: [' AI engineer ', 'ai engineer', 'Backend'] }).terms).toEqual([
      'ai engineer',
      'Backend',
    ]);
    expect(jsearchSettings.safeParse({ terms: Array(41).fill('x') }).success).toBe(false);
    expect(jsearchSettings.safeParse({ posted: 'year' }).success).toBe(false);
  });
});

describe('queriesFor and pickQuery', () => {
  const s = readSettings({ terms: ['AI engineer', 'backend'], places: ['India', 'Remote', 'Worldwide', 'Berlin'] });

  it('builds one search per term and place: India by country, remote as remote, abroad by the words', () => {
    expect(queriesFor(s).slice(0, 4)).toEqual([
      { query: 'AI engineer jobs in India', country: 'in' },
      { query: 'AI engineer remote jobs in India', country: 'in', remote: true },
      { query: 'AI engineer remote jobs', remote: true },
      { query: 'AI engineer jobs in Berlin' },
    ]);
    expect(queriesFor(s)).toHaveLength(8);
  });

  it('carries on the next day where the day before stopped', () => {
    const q = queriesFor(s);
    const day1 = [0, 1, 2].map((used) => pickQuery(q, '2026-12-21', used, 3));
    const day2 = [0, 1, 2].map((used) => pickQuery(q, '2026-12-22', used, 3));
    expect(new Set([...day1, ...day2]).size).toBe(6);
    expect(q.indexOf(day2[0])).toBe((q.indexOf(day1[2]) + 1) % q.length);
  });
});

describe('applyLink and toJob', () => {
  it("prefers the employer's ATS page, then the employer's own page, then an aggregator", () => {
    const options = (...links: string[]) => ({ apply_options: links.map((apply_link) => ({ apply_link })) });
    expect(
      applyLink(item(options('https://in.indeed.com/viewjob?jk=1', 'https://boards.greenhouse.io/acme/jobs/4012345'))),
    ).toBe('https://boards.greenhouse.io/acme/jobs/4012345');
    expect(applyLink(item(options('https://www.glassdoor.co.in/job/1', 'https://acme.com/careers/ai-engineer')))).toBe(
      'https://acme.com/careers/ai-engineer',
    );
    expect(applyLink(item())).toBe('https://www.linkedin.com/jobs/view/1');
    expect(applyLink(item({ job_apply_link: 'javascript:alert(1)' }))).toBe('javascript:alert(1)');
  });

  it('turns a posting into a job: yearly pay, the end date, and the real employer', () => {
    const job = toJob(
      item({
        job_min_salary: 100000,
        job_max_salary: 150000,
        job_salary_currency: 'INR',
        job_salary_period: 'MONTH',
        job_offer_expiration_datetime_utc: '2027-01-15T00:00:00.000Z',
      }),
      NOW,
    )!;
    expect(job).toMatchObject({
      external_id: 'jsearch:abc==',
      title: 'AI Engineer',
      employer: 'Acme',
      location: 'Pune, IN',
      salary_min: 1200000,
      salary_max: 1800000,
      salary_period: 'month',
      expires_at: '2027-01-15T00:00:00.000Z',
    });
    expect(job.description).toContain('Build agents with Python.');
  });

  it('skips a posting that has ended, one with no title or id, and one that is not a role RADAR lists', () => {
    expect(toJob(item({ job_offer_expiration_datetime_utc: '2026-12-01T00:00:00Z' }), NOW)).toBeNull();
    expect(toJob(item({ job_id: '' }), NOW)).toBeNull();
    expect(toJob(item({ job_title: 'Delivery Driver' }), NOW)).toBeNull();
    expect(toJob(item({ job_apply_link: '' }), NOW)).toBeNull();
  });
});

describe('runJsearch', () => {
  /** user_sources rows, and a meter that counts like take_usage does. */
  const setup = (accounts: string[], caps: { user: number; total: number }) => {
    const used: Record<string, number> = {};
    const db = fakeDb((q) => {
      if (q.table === 'user_sources')
        return { data: accounts.map((user_id) => ({ user_id, settings: { terms: ['AI engineer', 'backend'] } })) };
      if (q.rpc === 'take_usage') {
        const { uid } = q.calls[0][1] as { uid: string };
        if ((used[uid] || 0) >= caps.user || (used['*'] || 0) >= caps.total) return { data: false };
        used[uid] = (used[uid] || 0) + 1;
        used['*'] = (used['*'] || 0) + 1;
        return { data: true };
      }
    });
    return { ...db, used };
  };

  it('shares a small daily total fairly and stops cleanly when it is spent', async () => {
    const caps = { user: 2, total: 3 };
    const { db, used } = setup(['u1', 'u2'], caps);
    const asked: string[] = [];
    const run = await runJsearch(db, async (q) => (asked.push(q.query), []), caps, NOW);
    expect(run).toMatchObject({ requests: 3, accounts: 2, stopped: 'daily total spent' });
    expect(used).toEqual({ u1: 2, u2: 1, '*': 3 });
    expect(asked).toHaveLength(3);
  });

  it('stops each account at its own share, and never asks the API without a unit from the meter', async () => {
    const caps = { user: 1, total: 50 };
    const { db } = setup(['u1', 'u2', 'u3'], caps);
    let calls = 0;
    const run = await runJsearch(db, async () => (calls++, []), caps, NOW);
    expect(run).toMatchObject({ requests: 3, stopped: 'accounts done' });
    expect(calls).toBe(3);
  });

  it('keeps one copy of a posting found by two searches: same id, same link, or same employer and title', async () => {
    const caps = { user: 2, total: 10 };
    const { db } = setup(['u1'], caps);
    const pages = [
      [item(), item({ job_id: 'other', job_title: 'AI Engineer' })],
      [item({ job_id: 'third', job_title: 'Backend Engineer', job_apply_link: 'https://acme.com/jobs/9?utm=x' })],
    ];
    const run = await runJsearch(db, async () => pages.shift() || [], caps, NOW);
    expect(run.jobs.map((j) => j.external_id)).toEqual(['jsearch:abc==', 'jsearch:third']);
  });

  it('says so when nobody has it on, when the tables are missing, and survives a failed search', async () => {
    const none = setup([], { user: 6, total: 6 });
    expect((await runJsearch(none.db, async () => [], { user: 6, total: 6 }, NOW)).stopped).toBe('nobody has it on');
    const missing = fakeDb(() => ({ error: { code: 'PGRST205', message: 'not in the schema cache' } }));
    expect((await runJsearch(missing.db, async () => [], { user: 6, total: 6 }, NOW)).stopped).toBe('not set up');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db } = setup(['u1'], { user: 1, total: 6 });
    const run = await runJsearch(db, async () => Promise.reject(new Error('HTTP 429')), { user: 1, total: 6 }, NOW);
    expect(run).toMatchObject({ requests: 1, jobs: [] });
    warn.mockRestore();
  });
});

describe('searchWith', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the key only in the header, asks once, and reads both answer shapes', async () => {
    const KEY = 'secret-key-123';
    const fetched: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string> }) => {
      fetched.push({ url, headers: init.headers });
      return new Response(JSON.stringify({ data: { jobs: [item()] } }), { status: 200 });
    });
    const found = await searchWith(KEY)({ query: 'AI engineer jobs in India', country: 'in', remote: true }, 'week');
    expect(found).toHaveLength(1);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].url).not.toContain(KEY);
    expect(fetched[0].url).toContain('date_posted=week');
    expect(fetched[0].url).toContain('country=in');
    expect(fetched[0].url).toContain('work_from_home=true');
    expect(fetched[0].headers['x-rapidapi-key']).toBe(KEY);
  });

  it('does not retry a failed request, and the error never carries the key', async () => {
    const KEY = 'secret-key-123';
    let calls = 0;
    vi.stubGlobal('fetch', async () => (calls++, new Response('quota', { status: 429 })));
    const err = await searchWith(KEY)({ query: 'x' }, 'week').catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(calls).toBe(1);
    expect(String((err as Error).message)).not.toContain(KEY);
  });
});
