import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { overclockMatch } from '@/lib/autopilot/overclock';
import { guard } from '@/lib/guard';
import { PATCH } from './route';

const ID = '11111111-1111-4111-8111-111111111111';
const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));
vi.mock('@/lib/guard', () => ({ guard: vi.fn() }));
vi.mock('@/lib/autopilot/overclock', () => ({ overclockMatch: vi.fn() }));

const decide = async (status: string, offered = true) => {
  const { db: fake, log } = fakeDb((q) => {
    const write = q.calls.some((c) => c[0] === 'update');
    if (q.table === 'scout_items' && write) return { data: { match_id: 'm1' } };
    const jobs = { title: 'AI Engineer', companies: { name: 'Acme' } };
    if (q.table === 'scout_items')
      return { data: offered ? [{ id: ID, status: 'new', match_id: 'm1', match_scores: { score: 90, jobs } }] : [] };
    if (q.table === 'user_profiles') return { data: {} };
    return { data: [] };
  });
  db.current = fake;
  const req = new NextRequest('https://radar.test/api/scout/inbox', {
    method: 'PATCH',
    body: JSON.stringify({ id: ID, status }),
  });
  const res = await PATCH(req);
  const writes = log.filter((q) => q.calls.some((c) => c[0] === 'update'));
  return {
    status: res.status,
    body: await res.json(),
    writes,
    saves: writes.filter((q) => q.table === 'match_scores'),
  };
};

describe('deciding on a job in the Recon inbox', () => {
  beforeEach(() => vi.stubEnv('RADAR_FLAGS', 'scout'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(guard).mockReset();
    vi.mocked(overclockMatch).mockReset();
  });

  it('makes a Yes your own save before anything else, so no filter hides the job again', async () => {
    vi.mocked(overclockMatch).mockRejectedValue(new Error('no AI today'));
    const { body, saves, writes } = await decide('yes');
    expect(body).toMatchObject({ ok: true, ready: false, error: 'no AI today' });
    expect(writes.map((q) => q.table)).toEqual(['match_scores', 'scout_items']);
    expect(saves[0].calls[0]).toEqual(['update', expect.objectContaining({ status: 'saved', auto_saved: false })]);
    expect(saves[0].calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(saves[0].calls).toContainEqual(['eq', 'id', 'm1']);
    // An application stays an application, and a dismissed job stays dismissed.
    expect(saves[0].calls).toContainEqual(['in', 'status', ['new', 'saved']]);
  });

  it('says a Yes is saved when only the AI limit stops its tailoring', async () => {
    vi.mocked(guard).mockResolvedValue(NextResponse.json({ error: 'Too many requests.' }, { status: 429 }));
    const { status, body } = await decide('yes');
    expect([status, body]).toEqual([200, { ok: true, ready: false, matchId: 'm1', error: 'Too many requests.' }]);
    expect(overclockMatch).not.toHaveBeenCalled();
  });

  it('saves and tailors nothing for a job that is no longer on offer', async () => {
    const { status, writes } = await decide('yes', false);
    expect([status, writes]).toEqual([409, []]);
    expect(overclockMatch).not.toHaveBeenCalled();
  });

  it('saves and tailors nothing on a No or a Later', async () => {
    for (const status of ['no', 'later']) expect((await decide(status)).saves).toEqual([]);
    expect(overclockMatch).not.toHaveBeenCalled();
  });
});
