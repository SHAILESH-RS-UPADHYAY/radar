import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { GET } from './route';

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }), currentUser: async () => null }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

const match = (id: string, exp: string | null, title = 'AI Engineer', over: object = {}) => ({
  id,
  score: 80,
  status: 'new',
  auto_saved: false,
  notes: null,
  ...over,
  jobs: {
    id: 'j' + id,
    title: `${title} ${id}`,
    location: 'Bengaluru, India',
    work_type: null,
    apply_url: 'https://boards.greenhouse.io/acme/jobs/' + id,
    external_id: id,
    employer: null,
    posted_at: new Date().toISOString(),
    is_active: true,
    experience_required: exp,
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    companies: { name: 'Acme ' + id, ats_provider: 'greenhouse', ats_identifier: 'acme', category: 'Startup' },
  },
});
const ROWS = [
  match('a', '1-3'),
  match('b', '3-5'),
  match('c', '1-3', 'Senior AI Engineer'),
  match('d', null),
  match('e', '5+', 'AI Engineer', { status: 'applied', stage: 'applied' }),
  match('f', '5+', 'AI Engineer', { status: 'saved' }),
  match('g', '5+', 'AI Engineer', { status: 'saved', auto_saved: true }),
];

/** The dashboard for one account: `max` as stored, `email` for the owner's default. */
async function load(max: number | null, email = 'new@x.io') {
  const { db: fake } = fakeDb((q: Recorded) => {
    if (q.table === 'user_profiles') return { data: { id: 'ua', email, max_exp_years: max, flags: [] } };
    if (q.table !== 'match_scores') return { data: [] };
    const eq = (col: string) => q.calls.find((c) => c[0] === 'eq' && c[1] === col)?.[2];
    // Alert mails are read apart from the job boards; here there are none.
    const alerts = q.calls.some((c) => c[0] === 'in' && String(c[1]).includes('ats_provider'));
    const later = q.calls.some((c) => c[0] === 'gt');
    return { data: alerts || later ? [] : ROWS.filter((r) => r.status === (eq('status') ?? 'new')) };
  });
  db.current = fake;
  const res = await GET(new NextRequest('https://radar.test/api/dashboard'));
  expect(res.status).toBe(200);
  const body = await res.json();
  return {
    ids: body.matches.map((m: { id: string }) => m.id).sort(),
    over: body.hidden.overMaxYears,
    untold: body.matches.filter((m: { exp_unstated?: boolean }) => m.exp_unstated).map((m: { id: string }) => m.id),
  };
}

describe('Max experience required on the dashboard', () => {
  beforeEach(() => vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@x.io'));
  afterEach(() => vi.unstubAllEnvs());

  it('hides jobs that ask for more and senior titles, counts them, and keeps your own saves and applications', async () => {
    expect(await load(2)).toEqual({ ids: ['a', 'd', 'e', 'f'], over: 3, untold: ['d'] });
  });

  it('switched off, shows them all again and counts none', async () => {
    expect(await load(99)).toEqual({ ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], over: 0, untold: [] });
  });

  it('is on at 2 for the owner and off for a new account, before either chooses', async () => {
    expect((await load(null, 'owner@x.io')).over).toBe(3);
    expect((await load(null)).over).toBe(0);
  });
});

describe('where each application came from', () => {
  const logged = {
    ...{ id: 'o1', kind: 'linkedin_apply', status: 'applied', company: 'Birch Health', job_title: 'Data Engineer' },
    ...{ job_url: null, sent_at: '2026-12-10T09:00:00Z', created_at: '2026-12-10T09:00:00Z' },
  };
  const missing = { data: null, error: { code: '42703', message: 'column does not exist' } };
  const ops = async (with052: boolean, with053: boolean) => {
    db.current = fakeDb((q: Recorded) => {
      if (q.table === 'user_profiles') return { data: { id: 'ua' } };
      if (q.table === 'outreach_log') return with052 ? { data: [logged] } : missing;
      if (q.table !== 'match_scores') return { data: [] };
      if (!q.calls.some((c) => c[0] === 'eq' && c[2] === 'applied')) return { data: [] };
      if (q.calls[0][1] !== 'id, source, other_sources') return { data: ROWS.filter((r) => r.status === 'applied') };
      return with053 ? { data: [{ id: 'e', source: 'radar', other_sources: ['gmail'] }] } : missing;
    }).db;
    const res = await GET(new NextRequest('https://radar.test/api/dashboard'));
    expect(res.status).toBe(200);
    const { matches } = await res.json();
    return matches.map((m: { id: string; source: string; other_sources: string[] }) => [
      m.id,
      m.source,
      ...m.other_sources,
    ]);
  };

  it('names the sources and lists what only the outreach log holds', async () => {
    expect(await ops(true, true)).toEqual([
      ['e', 'radar', 'gmail'],
      ['outreach:o1', 'manual'],
    ]);
  });

  it('works before migration 052, 053 or both', async () => {
    expect(await ops(false, true)).toEqual([['e', 'radar', 'gmail']]);
    expect(await ops(true, false)).toEqual([
      ['e', null],
      ['outreach:o1', null],
    ]);
    expect(await ops(false, false)).toEqual([['e', null]]);
  });
});
