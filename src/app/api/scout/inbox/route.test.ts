import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { overclockMatch } from '@/lib/autopilot/overclock';
import { PATCH } from './route';

const ID = '11111111-1111-4111-8111-111111111111';
const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));
vi.mock('@/lib/autopilot/overclock', () => ({ overclockMatch: vi.fn() }));

const decide = async (status: string) => {
  const { db: fake, log } = fakeDb((q) => ({ data: q.table === 'scout_items' ? { match_id: 'm1' } : null }));
  db.current = fake;
  const req = new NextRequest('https://radar.test/api/scout/inbox', {
    method: 'PATCH',
    body: JSON.stringify({ id: ID, status }),
  });
  const res = await PATCH(req);
  return { status: res.status, body: await res.json(), saves: log.filter((q) => q.table === 'match_scores') };
};

describe('deciding on a job in the Recon inbox', () => {
  beforeEach(() => vi.stubEnv('RADAR_FLAGS', 'scout'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(overclockMatch).mockReset();
  });

  it('makes a Yes your own save before the tailoring, so no filter hides the job again', async () => {
    vi.mocked(overclockMatch).mockRejectedValue(new Error('no AI today'));
    const { body, saves } = await decide('yes');
    expect(body).toMatchObject({ ok: true, ready: false, error: 'no AI today' });
    expect(saves).toHaveLength(1);
    expect(saves[0].calls[0]).toEqual(['update', expect.objectContaining({ status: 'saved', auto_saved: false })]);
    expect(saves[0].calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(saves[0].calls).toContainEqual(['eq', 'id', 'm1']);
    // An application stays an application.
    expect(saves[0].calls).toContainEqual(['neq', 'status', 'applied']);
  });

  it('saves and tailors nothing on a No or a Later', async () => {
    for (const status of ['no', 'later']) expect((await decide(status)).saves).toEqual([]);
    expect(overclockMatch).not.toHaveBeenCalled();
  });
});
