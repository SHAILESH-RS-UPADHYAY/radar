import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/apply/prepare/route';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { notNow } from './start';

const MATCH = '11111111-1111-4111-8111-111111111111';
const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }), currentUser: async () => null }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));
vi.mock('@/lib/resume/profile', async (real) => ({ ...(await real<object>()), loadSettingsProfile: async () => ({}) }));
afterEach(() => void vi.restoreAllMocks());

const job = (title: string, apply_url: string) => ({
  ...{ title, apply_url, employer: 'Acme', external_id: '1', resolved_url: null, companies: { name: 'Board' } },
});
/** One account: a saved job, its applications, and how far the tailoring for it is. */
function account(over: { status?: string; sent?: object[]; item?: object; tailored?: object; fail?: string } = {}) {
  const log: Recorded[] = [];
  const { db: fake } = fakeDb((q) => {
    log.push(q);
    if (q.table === over.fail) return { error: { code: '57014', message: 'canceling statement due to timeout' } };
    if (q.table === 'scout_items') return { data: over.item ?? null };
    if (q.table === 'tailored_resumes') return { data: over.tailored ?? null };
    if (q.table !== 'match_scores') return;
    if (q.calls.some((c) => c[0] === 'range'))
      return { data: (over.sent ?? []).map((jobs, i) => ({ id: 's' + i, jobs })) };
    return {
      data: { job_id: 'j1', status: over.status ?? 'saved', jobs: job('AI Engineer (Remote)', 'https://a.co/1') },
    };
  });
  return { db: fake, log };
}

describe('the last check before a form is started', () => {
  it('starts nothing you applied to: this job, its posting under another title, or its role elsewhere', async () => {
    const why = async (over: Parameters<typeof account>[0]) => notNow(account(over).db, 'ua', MATCH);
    expect(await why({})).toBeNull();
    const said = (title: string) => `Already applied to Acme · ${title}. RADAR will not send it twice.`;
    expect(await why({ status: 'applied' })).toBe(said('AI Engineer (Remote)'));
    expect(await why({ sent: [job('AI Engineer', 'https://a.co/1/')] })).toBe(said('AI Engineer'));
    expect(await why({ sent: [job('AI Engineer (Remote)', 'https://b.co/2')] })).toBe(said('AI Engineer (Remote)'));
    expect(await why({ sent: [job('AI Engineer', 'https://b.co/2')] })).toBeNull();
  });

  it('waits for a resume that is still being tailored, and not for one that is there or for a dead worker', async () => {
    const working = account({ item: { id: 'i1' } });
    expect(await notNow(working.db, 'ua', MATCH)).toMatch(/still tailoring your resume/);
    // Only what is in work now counts, and only this account's.
    const asked = working.log.find((q) => q.table === 'scout_items')!.calls;
    expect(asked).toContainEqual(['in', 'tailor_state', ['queued', 'running']]);
    expect(asked).toContainEqual(['eq', 'user_id', 'ua']);
    const since = asked.find((c) => c[0] === 'gte')![2] as string;
    expect(Date.now() - Date.parse(since)).toBeGreaterThanOrEqual(30 * 60_000);
    expect(await notNow(account({ item: { id: 'i1' }, tailored: { id: 't1' } }).db, 'ua', MATCH)).toBeNull();
    // Before migration 049 the columns are not there.
    expect(await notNow(account({ fail: 'scout_items' }).db, 'ua', MATCH)).toBeNull();
  });

  it('does not guess when your applications cannot be read', async () => {
    await expect(notNow(account({ fail: 'match_scores' }).db, 'ua', MATCH)).rejects.toThrow('timeout');
  });
});

describe('POST /api/apply/prepare', () => {
  const ask = async (body: object, over: Parameters<typeof account>[0] = {}) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.current = account(over).db;
    const res = await POST(
      new NextRequest('https://radar.test/api/apply/prepare', {
        method: 'POST',
        body: JSON.stringify({ matchId: MATCH, ...body }),
      }),
    );
    return [res.status, (await res.json()).error];
  };
  it('refuses to start a form that must not be started, when HACK asks and when the answers are asked for', async () => {
    const no = 'Already applied to Acme · AI Engineer (Remote). RADAR will not send it twice.';
    for (const body of [{ check: true }, { draft: false }, {}])
      expect(await ask(body, { status: 'applied' })).toEqual([409, no]);
    expect(await ask({ check: true })).toEqual([200, undefined]);
    // Nothing starts on a database that does not answer either.
    expect((await ask({ check: true }, { fail: 'match_scores' }))[0]).toBe(500);
  });
});
