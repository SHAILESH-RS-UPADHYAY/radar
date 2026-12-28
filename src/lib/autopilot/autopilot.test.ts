import { describe, expect, it } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import {
  deadQueueRows,
  cleanAutopilot,
  DEFAULT_AUTOPILOT,
  loadOf,
  notEligible,
  pickQueue,
  runDate,
  supplyByCity,
  todaysQueue,
  type PickOptions,
  type QueueCandidate,
  queueFormUrl,
} from './autopilot';

const job = (over: Partial<QueueCandidate>): QueueCandidate => ({
  matchId: over.matchId || 'm' + Math.random(),
  jobId: 'j',
  score: 90,
  status: 'saved',
  title: 'Backend Engineer',
  company: 'Acme',
  location: 'Pune, India',
  workType: null,
  experience: '1-3',
  provider: 'greenhouse',
  postedAt: new Date().toISOString(),
  isActive: true,
  ...over,
});
const opts: PickOptions = {
  settings: DEFAULT_AUTOPILOT,
  cities: ['Pune'],
  bar: 80,
  years: 1,
  maxYears: null,
  applied: [],
  appliedPerCompany: new Map(),
  limits: { vault: 50, overclock: 50 },
};

describe('notEligible', () => {
  it('lets a strong, open, local, account-free match through', () => {
    expect(notEligible(job({}), opts)).toBeNull();
  });
  it('says why everything else stays out', () => {
    expect(notEligible(job({ isActive: false }), opts)).toBe('posting closed');
    expect(notEligible(job({ status: 'applied' }), opts)).toBe('already handled');
    expect(notEligible(job({ location: 'Mumbai' }), opts)).toBe('outside your cities');
    expect(notEligible(job({ location: 'Remote', workType: 'remote' }), opts)).toBe('outside your cities');
    expect(notEligible(job({ provider: 'workday' }), opts)).toBe('needs an account');
    expect(notEligible(job({ experience: '5+' }), opts)).toBe('too senior');
    expect(notEligible(job({ title: 'June 2027 Co-Op - Software Engineer Intern' }), opts)).toBe('an internship');
    expect(notEligible(job({ title: 'Machine Learning Engineer Intern' }), { ...opts, years: 0 })).toBeNull();
    expect(notEligible(job({ title: 'Internal Tools Engineer' }), opts)).toBeNull();
    expect(notEligible(job({ score: 45 }), opts)).toBe('below your bar');
    expect(
      notEligible(job({ title: 'Backend  Engineer!' }), {
        ...opts,
        applied: [{ company: 'acme', title: 'Backend Engineer' }],
      }),
    ).toBe('already applied to this role');
  });
  it('never picks a job over your max experience, which Discovery hides', () => {
    const senior = job({ title: 'Senior Backend Engineer', experience: '1-3' });
    expect(notEligible(senior, opts)).toBeNull();
    expect(notEligible(senior, { ...opts, maxYears: 2 })).toBe('over your max experience');
    expect(notEligible(job({ experience: '3-5' }), { ...opts, years: 5, maxYears: 2 })).toBe(
      'over your max experience',
    );
    expect(notEligible(job({}), { ...opts, maxYears: 2 })).toBeNull();
  });
  it('takes a 50–79 match from the OVERCLOCK pile, unless you take none a day from it', () => {
    expect(notEligible(job({ score: 70 }), opts)).toBeNull();
    const noNear = { ...opts, settings: { ...DEFAULT_AUTOPILOT, overclock: 0 } };
    expect(notEligible(job({ score: 70 }), noNear)).toBe('you take none a day from OVERCLOCK');
    expect(notEligible(job({ score: 90 }), noNear)).toBeNull();
    const noVault = { ...opts, settings: { ...DEFAULT_AUTOPILOT, vault: 0 } };
    expect(notEligible(job({ score: 90 }), noVault)).toBe('you take none a day from the Vault');
  });
  it('remote roles only when you allow them', () => {
    const remote = { ...opts, settings: { ...DEFAULT_AUTOPILOT, remote: true } };
    expect(notEligible(job({ location: 'Remote', workType: 'remote' }), remote)).toBeNull();
  });
  it('a posting that names only a country, when you allow it and live there', () => {
    const on = { ...opts, cities: ['Berlin'], settings: { ...DEFAULT_AUTOPILOT, countryOnly: true } };
    const at = (location: string, home?: string) => notEligible(job({ location }), { ...on, home });
    expect(at('Germany', 'germany')).toBeNull();
    expect(at('US', 'usa')).toBeNull();
    expect(at('India', 'germany')).toBe('outside your cities');
    expect(at('Munich, Germany', 'germany')).toBe('outside your cities');
    // As it always was for a home in India, and without a country.
    expect([at('India'), at('Pan India', 'india')]).toEqual([null, null]);
    expect(at('Germany')).toBe('outside your cities');
  });
});

describe("today's queue", () => {
  it('reads the country you live in from your profile', async () => {
    const jobs = {
      ...{ title: 'Backend Engineer', employer: 'Acme', location: 'Germany', work_type: null, is_active: true },
      ...{ experience_required: null, posted_at: null, resolved_url: null },
      apply_url: 'https://boards.greenhouse.io/acme/jobs/1',
      companies: { name: 'Acme', ats_provider: 'greenhouse' },
    };
    const today = async (country: string | null) => {
      const { db } = fakeDb((q) => {
        if (q.table === 'user_profiles')
          return { data: { autopilot: { countryOnly: true }, location: 'Berlin', country, max_exp_years: null } };
        return { data: q.table === 'match_scores' ? [{ id: 'm', job_id: 'j', score: 90, status: 'new', jobs }] : [] };
      });
      return todaysQueue(db, 'u', false);
    };
    expect(await today('Germany')).toMatchObject({ country: 'Germany', supply: { 'Country-wide': { open: 1 } } });
    expect(await today(null)).toMatchObject({ country: 'India', supply: {} });
  });
});

describe('sources with no form RADAR can fill', () => {
  it('stay out of the queue', () => {
    for (const provider of ['indeed_email', 'linkedin_email', 'wttj_email', 'hackernews'])
      expect(notEligible(job({ provider }), opts)).toBe('no form RADAR can fill');
  });
});

describe('pickQueue', () => {
  it('ranks by score, keeps one per company + title and at most perCompany per company', () => {
    const picks = pickQueue(
      [
        job({ matchId: 'a', company: 'Acme', title: 'Backend Engineer', score: 85 }),
        job({ matchId: 'b', company: 'Acme', title: 'Backend Engineer', score: 95 }),
        job({ matchId: 'c', company: 'Acme', title: 'Data Engineer', score: 90 }),
        job({ matchId: 'd', company: 'Acme', title: 'ML Engineer', score: 88 }),
        job({ matchId: 'e', company: 'Globex', title: 'Backend Engineer', score: 82 }),
        job({ matchId: 'f', company: 'Initech', provider: 'amazon', score: 99 }),
      ],
      opts,
    );
    expect(picks.map((p) => p.matchId)).toEqual(['b', 'c', 'e']);
  });
  it('never takes a company past two applications in all', () => {
    const list = [
      job({ matchId: 'a', company: 'Acme', title: 'Backend Engineer', score: 95 }),
      job({ matchId: 'b', company: 'Acme', title: 'Data Engineer', score: 90 }),
      job({ matchId: 'e', company: 'Globex', title: 'Backend Engineer', score: 82 }),
    ];
    const once = { ...opts, appliedPerCompany: new Map([['acme', 1]]) };
    expect(pickQueue(list, once).map((p) => p.matchId)).toEqual(['a', 'e']);
    const twice = { ...opts, appliedPerCompany: new Map([['acme', 2]]) };
    expect(notEligible(list[0], twice)).toBe('2 applications there already');
    expect(pickQueue(list, twice).map((p) => p.matchId)).toEqual(['e']);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: 10 }, (_, i) => job({ company: 'Co' + i, score: 80 + i }));
    expect(pickQueue(many, { ...opts, limits: { vault: 3, overclock: 0 } }).map((p) => p.company)).toEqual([
      'Co9',
      'Co8',
      'Co7',
    ]);
  });

  it('takes each pile up to its own number, best first, with one company limit across both', () => {
    const list = [
      job({ matchId: 'v1', company: 'A', score: 95 }),
      job({ matchId: 'v2', company: 'B', score: 85 }),
      job({ matchId: 'o0', company: 'A', title: 'Data Engineer', score: 79 }),
      job({ matchId: 'o1', company: 'C', score: 78 }),
      job({ matchId: 'o2', company: 'D', score: 70 }),
      job({ matchId: 'o3', company: 'E', score: 60 }),
    ];
    const o = { ...opts, settings: { ...DEFAULT_AUTOPILOT, perCompany: 1 }, limits: { vault: 1, overclock: 2 } };
    expect(pickQueue(list, o).map((p) => p.matchId)).toEqual(['v1', 'o1', 'o2']);
  });
});

describe('supplyByCity', () => {
  it('counts eligible jobs per city, today and this week', () => {
    const now = Date.parse('2026-10-03T12:00:00Z');
    const s = supplyByCity(
      [
        job({ postedAt: '2026-10-03T06:00:00Z' }),
        job({ postedAt: '2026-09-29T06:00:00Z' }),
        job({ postedAt: '2026-08-01T06:00:00Z' }),
        job({ location: 'Mumbai' }),
      ],
      opts,
      now,
    );
    expect(s).toEqual({ Pune: { open: 3, today: 1, week: 2 } });
  });
});

describe('cleanAutopilot', () => {
  it('fills defaults, clamps numbers and drops what it does not know', () => {
    expect(cleanAutopilot(null)).toEqual(DEFAULT_AUTOPILOT);
    const s = cleanAutopilot({
      target: 50,
      vault: 500,
      overclock: -3,
      concurrency: 9,
      schedule: '25:00',
      consents: ['privacy', 'arbitration'],
      cities: [' Pune ', 'Pune', 7],
      dryRun: false,
      evil: true,
    });
    expect(s).toMatchObject({
      vault: 50,
      overclock: 0,
      concurrency: 3,
      schedule: '10:00',
      consents: ['privacy'],
      cities: ['Pune'],
      dryRun: false,
    });
    expect('evil' in s).toBe(false);
    expect('target' in s).toBe(false);
  });
  it('takes the top 10 from each pile by default', () => {
    expect(DEFAULT_AUTOPILOT).toMatchObject({ vault: 10, overclock: 10 });
  });
  it('starts live (the 5 s countdown in the tab is the last word)', () => {
    expect(DEFAULT_AUTOPILOT.dryRun).toBe(false);
  });
});

describe('runDate', () => {
  it('uses the day in India', () => {
    expect(runDate(new Date('2026-10-02T20:00:00Z'))).toBe('2026-10-03');
    expect(runDate(new Date('2026-10-03T10:00:00Z'))).toBe('2026-10-03');
  });
});

describe('posting duplicates', () => {
  it('a posting already applied to is never queued again, however it is linked', () => {
    const o = { ...opts, appliedPostings: new Set(['jobs.lever.co/e/1']) };
    expect(notEligible(job({ postings: ['jobs.lever.co/e/1'] }), o)).toBe('already applied to this posting');
    expect(notEligible(job({ postings: ['jobs.lever.co/e/2'] }), o)).toBeNull();
  });
});

describe('queueFormUrl', () => {
  const board = { ats_provider: 'jobicy', ats_identifier: null };
  it('opens a board job on the employer form its Apply link led to, and an ATS job on its own form', () => {
    expect(
      queueFormUrl({
        external_id: '156098',
        apply_url: 'https://jobicy.com/jobs/156098-applied-ai-engineer-2',
        resolved_url: 'https://job-boards.greenhouse.io/future/jobs/4745515005',
        companies: board,
      }),
    ).toBe('https://job-boards.greenhouse.io/embed/job_app?for=future&token=4745515005');
    expect(
      queueFormUrl({
        external_id: '9',
        apply_url: 'https://jobicy.com/jobs/9',
        resolved_url: 'https://apply.workable.com/acme/j/ABC123/',
        companies: board,
      }),
    ).toBe('https://apply.workable.com/acme/j/ABC123/');
    expect(
      queueFormUrl({
        external_id: '123',
        apply_url: 'https://job-boards.greenhouse.io/stripe/jobs/123',
        resolved_url: 'https://stripe.com/jobs/listing/x/123',
        companies: { ats_provider: 'greenhouse', ats_identifier: 'stripe' },
      }),
    ).toBe('https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=123');
  });
});

describe('deadQueueRows', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const row = (id: string, status: string, active: boolean, started: string | null = null) => ({
    id,
    status,
    started_at: started,
    match_scores: { jobs: { is_active: active } },
  });
  it('skips queued jobs that closed, and frees forms left filling when the page closed', () => {
    const rows = [
      row('open', 'queued', true),
      row('closed', 'queued', false),
      row('fresh', 'filling', true, '2026-12-08T11:55:00Z'),
      row('stuck', 'filling', true, '2026-12-08T11:00:00Z'),
      row('sending', 'submitting', false, '2026-12-07T09:00:00Z'),
      row('done', 'submitted', false, '2026-12-07T09:00:00Z'),
    ];
    expect(deadQueueRows(rows, now)).toEqual({ closed: ['closed'], stuck: ['stuck', 'sending'] });
  });
});

describe('loadOf', () => {
  const row = (score: number, status: string, tailored: string | null = null) => ({
    status,
    tailored_id: tailored,
    match_scores: { score },
  });
  const rows = [
    row(92, 'submitted'),
    row(85, 'queued'),
    row(81, 'needs_you'),
    row(79, 'queued'),
    row(75, 'queued', 't1'),
    row(70, 'filling'),
    row(60, 'skipped'),
  ];
  it('fills sent jobs first, then ready ones, then near misses to tailor, then slots with no job yet', () => {
    expect(loadOf(rows, 80, 'vault', 10)).toEqual({ sent: 1, ready: 1, tailor: 0, empty: 8 });
    expect(loadOf(rows, 80, 'overclock', 10)).toEqual({ sent: 0, ready: 2, tailor: 1, empty: 7 });
  });
  it('never shows more than the count you set', () => {
    expect(loadOf(rows, 80, 'overclock', 2)).toEqual({ sent: 0, ready: 2, tailor: 0, empty: 0 });
    expect(loadOf(rows, 80, 'vault', 1)).toEqual({ sent: 1, ready: 0, tailor: 0, empty: 0 });
    expect(loadOf(rows, 80, 'vault', 0)).toEqual({ sent: 0, ready: 0, tailor: 0, empty: 0 });
  });
});
