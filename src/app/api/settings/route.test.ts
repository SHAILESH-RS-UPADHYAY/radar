import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { GET, PATCH } from './route';

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

function open({ before046 = false, max = null as number | null } = {}) {
  const { db: fake, log } = fakeDb((q: Recorded) => {
    if (q.table !== 'user_profiles') return { data: [] };
    const change = q.calls.find((c) => c[0] === 'update')?.[1] as object | undefined;
    const asked = change ? Object.keys(change).join() : String(q.calls[0][1]);
    if (before046 && asked.includes('max_exp_years'))
      return { error: { code: change ? 'PGRST204' : '42703', message: 'column does not exist' } };
    return { data: change ? null : { email: 'new@x.io', max_exp_years: max, auto_vault: false } };
  });
  db.current = fake;
  const wrote = () =>
    log.flatMap((q) => q.calls.filter((c) => c[0] === 'update').map((c) => c[1])) as Record<string, unknown>[];
  return { log, wrote };
}
const patch = async (body: unknown) => {
  const res = await PATCH(
    new Request('https://radar.test/api/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  );
  return { status: res.status, body: await res.json() };
};

describe('Settings: max experience required', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('saves a maximum, and "any" as a choice of its own', async () => {
    const { log, wrote } = open();
    expect((await patch({ max_exp_years: 2 })).status).toBe(200);
    expect((await patch({ max_exp_years: null })).status).toBe(200);
    expect(wrote()).toEqual([{ max_exp_years: 2 }, { max_exp_years: 99 }]);
    for (const q of log.filter((r) => r.calls.some((c) => c[0] === 'update')))
      expect(q.calls).toContainEqual(['eq', 'id', 'ua']);
  });

  it('refuses a maximum the stored ranges cannot be held to', async () => {
    const { wrote } = open();
    for (const max_exp_years of [0, 3, 4, 99, -1, '2']) {
      const r = await patch({ max_exp_years });
      expect(r.status, String(max_exp_years)).toBe(400);
      expect(r.body.error).toMatch(/1, 2, 5/);
    }
    expect(wrote()).toEqual([]);
  });

  it('gives the page the maximum in force and whether it can be changed', async () => {
    open({ max: 5 });
    expect((await (await GET()).json()).profile).toMatchObject({ max_exp_years: 5, max_exp_ready: true });
    open({ before046: true });
    expect((await (await GET()).json()).profile).toMatchObject({ max_exp_years: null, max_exp_ready: false });
  });

  it('names the migration while the column is missing', async () => {
    open({ before046: true });
    const r = await patch({ max_exp_years: 2 });
    expect(r.status).toBe(503);
    expect(r.body.error).toContain('046');
  });
});
