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

type Yes = { id: string; tailor_state: string };
/** `queue` false: migration 049 is not there. `yes`: what you said yes to before. */
const decide = async (status: string, { offered = true, queue = true, yes = [] as Yes[] } = {}) => {
  const { db: fake, log } = fakeDb((q) => {
    const has = (method: string, ...args: unknown[]) =>
      q.calls.some((c) => c[0] === method && args.every((a, n) => JSON.stringify(c[n + 1]).includes(String(a))));
    const jobs = {
      title: 'AI Engineer',
      companies: { name: 'Acme' },
      external_id: '7',
      apply_url: 'https://acme.example/7',
    };
    if (q.table === 'scout_items' && !queue && (has('update', 'tailor_state') || has('select', 'tailor_state')))
      return { error: { code: '42703' } };
    if (q.table === 'scout_items' && has('update')) return { data: { match_id: 'm1' } };
    if (q.table === 'scout_items' && has('eq', 'status', 'yes'))
      return { data: yes.map((y) => ({ ...y, match_id: 'm1', match_scores: { score: 90, jobs } })) };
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
    /** What the item was set to. */
    item: writes.filter((q) => q.table === 'scout_items').map((q) => q.calls[0][1]),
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

  it('queues a Yes and answers at once: nothing is tailored in the request', async () => {
    const { status, body, writes, saves, item } = await decide('yes');
    expect([status, body]).toEqual([200, { ok: true, state: 'queued' }]);
    expect(overclockMatch).not.toHaveBeenCalled();
    // Your own save comes first, so no filter hides the job again whatever happens next.
    expect(writes.map((q) => q.table)).toEqual(['match_scores', 'scout_items']);
    expect(saves[0].calls[0]).toEqual(['update', expect.objectContaining({ status: 'saved', auto_saved: false })]);
    expect(saves[0].calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(saves[0].calls).toContainEqual(['eq', 'id', 'm1']);
    // An application stays an application, and a dismissed job stays dismissed.
    expect(saves[0].calls).toContainEqual(['in', 'status', ['new', 'saved']]);
    expect(item).toEqual([
      expect.objectContaining({ status: 'yes', tailor_state: 'queued', tailor_tries: 0, tailor_error: null }),
    ]);
    expect(writes[1].calls).toContainEqual(['eq', 'user_id', 'ua']);
    // One that another tab put to work since the list was read stays in work.
    expect(writes[1].calls).toContainEqual(['or', 'tailor_state.is.null,tailor_state.eq.failed']);
  });

  it('keeps the Yes and says why when the AI limit stops its tailoring', async () => {
    vi.mocked(guard).mockResolvedValue(NextResponse.json({ error: 'Used up for today.' }, { status: 429 }));
    const { status, body, item } = await decide('yes');
    expect([status, body]).toEqual([200, { ok: true, state: 'failed', error: 'Used up for today.' }]);
    expect(item).toEqual([expect.objectContaining({ status: 'yes', tailor_state: 'failed' })]);
  });

  it('queues a failed one again, and does nothing to one in work or ready', async () => {
    const again = await decide('yes', { offered: false, yes: [{ id: ID, tailor_state: 'failed' }] });
    expect([again.body.state, again.item]).toEqual(['queued', [expect.objectContaining({ tailor_state: 'queued' })]]);
    for (const state of ['queued', 'running', 'ready']) {
      const { body, writes } = await decide('yes', { offered: false, yes: [{ id: ID, tailor_state: state }] });
      expect([body, writes]).toEqual([{ ok: true, state }, []]);
    }
  });

  it('takes a Yes off the list and leaves the job in the Vault', async () => {
    const { body, item, saves } = await decide('off');
    expect([body, item, saves]).toEqual([{ ok: true }, [{ tailor_state: null, tailor_error: null }], []]);
  });

  it('before migration 049 a Yes is tailored in the request, as it was', async () => {
    vi.mocked(overclockMatch).mockRejectedValueOnce(new Error('no AI today'));
    const { body, item } = await decide('yes', { queue: false });
    expect(body).toMatchObject({ ok: true, ready: false, matchId: 'm1', error: 'no AI today' });
    expect(item[1]).toEqual({ status: 'yes', decided_at: expect.any(String) });
    expect((await decide('yes', { queue: false })).body).toMatchObject({ ok: true, ready: true });
  });

  it('saves and tailors nothing for a job that is no longer on offer', async () => {
    const { status, writes } = await decide('yes', { offered: false });
    expect([status, writes]).toEqual([409, []]);
    expect(overclockMatch).not.toHaveBeenCalled();
  });

  it('saves and tailors nothing on a No or a Later', async () => {
    for (const status of ['no', 'later']) expect((await decide(status)).saves).toEqual([]);
    expect(overclockMatch).not.toHaveBeenCalled();
  });
});
