import { afterEach, describe, expect, it, vi } from 'vitest';
import { overclockMatch } from '@/lib/autopilot/overclock';
import { TailorError } from '@/lib/ai/tailor';
import { fakeDb } from '@/lib/supabase/fake';
import { claim, retryIn, tailorYes, workYes } from './yes';

vi.mock('@/lib/autopilot/overclock', () => ({ overclockMatch: vi.fn() }));
afterEach(() => void vi.mocked(overclockMatch).mockReset());

/** One table of queue rows that behaves: reads filter, updates apply only where every condition holds. */
function queue(rows: Record<string, unknown>[]) {
  const { db } = fakeDb((q) => {
    if (q.table !== 'scout_items') return;
    const hit = rows.filter((r) =>
      q.calls.every(([m, col, v]) =>
        m === 'eq'
          ? r[col as string] === v
          : m === 'in'
            ? (v as unknown[]).includes(r[col as string])
            : m === 'lte'
              ? String(r[col as string]) <= String(v)
              : true,
      ),
    );
    const change = q.calls.find((c) => c[0] === 'update');
    if (!change)
      return {
        data: hit.slice(0, (q.calls.find((c) => c[0] === 'limit')?.[1] as number) ?? 99).map((r) => ({ ...r })),
      };
    for (const r of hit) Object.assign(r, change[1]);
    return { data: hit.map((r) => ({ id: r.id })) };
  });
  return db;
}
const row = (id: string, over = {}) => ({
  id,
  user_id: 'ua',
  match_id: 'm-' + id,
  tailor_state: 'queued',
  tailor_at: '2026-12-22T10:00:00.000Z',
  tailor_tries: 0,
  tailor_error: null as string | null,
  ...over,
});
const busy = () => new TailorError('Groq is rate limited.', 429);
/** What a tailoring gives back, as far as the queue looks at it. */
const done = (cover_letter = 'I would like to work on this.') =>
  ({ view: { cover_letter }, movedToVault: false }) as never;

describe('the queue behind a Yes in Recon', () => {
  it('tries again after a busy AI, and not when that cannot help', () => {
    expect([1, 2, 3, 4].map((n) => retryIn(busy(), n))).toEqual([20_000, 60_000, 180_000, null]);
    expect(retryIn(new Error('fetch failed'), 1)).toBe(20_000);
    for (const status of [400, 404, 409, 422, 503]) expect(retryIn(new TailorError('no', status), 1)).toBeNull();
  });

  it('gives a job to one worker only, and leaves one whose time has not come', async () => {
    const rows = [row('a'), row('b', { tailor_at: '2099-01-01T00:00:00.000Z' }), row('c', { tailor_state: 'ready' })];
    const db = queue(rows);
    const both = await Promise.all([claim(db, 5), claim(db, 5)]);
    expect(both.flatMap((r) => r.jobs.map((j) => j.id))).toEqual(['a']);
    expect(rows[0]).toMatchObject({ tailor_state: 'running', tailor_tries: 1 });
    expect(Date.parse(rows[0].tailor_at)).toBeGreaterThan(Date.now());
  });

  it('goes from queued through running to ready', async () => {
    const rows = [row('a')];
    const db = queue(rows);
    vi.mocked(overclockMatch).mockImplementation(async () => {
      expect(rows[0].tailor_state).toBe('running');
      return done();
    });
    const { jobs } = await claim(db, 1);
    await tailorYes(db, jobs[0]);
    expect(rows[0]).toMatchObject({ tailor_state: 'ready', tailor_error: null });
    // The projected score, which can wait for the embedding quota, does not hold the card back.
    expect(overclockMatch).toHaveBeenCalledWith(db, 'ua', 'm-a', { scoreLater: true });
  });

  it('is ready without its letter too, and says that it is missing', async () => {
    const rows = [row('a')];
    const db = queue(rows);
    vi.mocked(overclockMatch).mockResolvedValue(done(''));
    await tailorYes(db, (await claim(db, 1)).jobs[0]);
    expect(rows[0]).toMatchObject({
      tailor_state: 'ready',
      tailor_error: 'The cover letter could not be written this time',
    });
  });

  it('goes back in line after a failed AI call, then shows the error once the tries are used up', async () => {
    const rows = [row('a')];
    const db = queue(rows);
    vi.mocked(overclockMatch).mockRejectedValue(busy());
    for (let n = 1; n <= 4; n++) {
      const { jobs } = await claim(db, 1, Date.parse('2099-01-01'));
      await tailorYes(db, jobs[0]);
      expect(rows[0]).toMatchObject({
        tailor_state: n < 4 ? 'queued' : 'failed',
        tailor_tries: n,
        tailor_error: 'Groq is rate limited.',
      });
    }
  });

  it('shows at once what no second try can change', async () => {
    const rows = [row('a')];
    const db = queue(rows);
    vi.mocked(overclockMatch).mockRejectedValue(new TailorError('Upload your resume in Preferences first.', 400));
    await tailorYes(db, (await claim(db, 1)).jobs[0]);
    expect(rows[0]).toMatchObject({ tailor_state: 'failed', tailor_error: 'Upload your resume in Preferences first.' });
  });

  it('works through several, a few at a time, with what a stopped worker left behind', async () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((id) => row(id));
    Object.assign(rows[4], { tailor_state: 'running', tailor_at: '2099-01-01T00:00:00.000Z' });
    let now = 0;
    let most = 0;
    vi.mocked(overclockMatch).mockImplementation(async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 3));
      now--;
      return done();
    });
    await workYes(queue(rows), {
      stopped: () => rows.every((r) => r.tailor_state === 'ready'),
      nap: () => new Promise((r) => setTimeout(r, 1)),
      atOnce: 2,
    });
    expect([most, overclockMatch]).toEqual([2, expect.objectContaining({})]);
    expect(overclockMatch).toHaveBeenCalledTimes(5);
  });

  it('takes no job until what the last worker left is back in the queue', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const naps: number[] = [];
    let fail = 2;
    // A worker that took one first would find it running, and free it for a second one to do again.
    const { db, log } = fakeDb((q) => {
      const release = q.calls.some((c) => c[0] === 'eq' && c[2] === 'running');
      return release && fail-- > 0 ? { error: { code: '57014', message: 'timeout' } } : { data: [] };
    });
    await workYes(db, { stopped: () => naps.length > 3, nap: async (ms) => void naps.push(ms) });
    expect(naps).toEqual([30_000, 30_000, 2_000, 2_000]);
    expect(log.map((q) => q.calls[0][0])).toEqual(['update', 'update', 'update', 'select', 'select']);
    warn.mockRestore();
  });

  it('waits quietly before migration 049', async () => {
    const naps: number[] = [];
    const { db } = fakeDb(() => ({ error: { code: '42703' } }));
    await workYes(db, { stopped: () => naps.length > 1, nap: async (ms) => void naps.push(ms) });
    expect(naps).toEqual([30_000, 30_000]);
  });
});
