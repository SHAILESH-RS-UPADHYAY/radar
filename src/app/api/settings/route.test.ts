import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { GET, PATCH } from './route';

const { later } = vi.hoisted(() => ({ later: [] as (() => Promise<unknown>)[] }));
vi.mock('next/server', async (real) => ({
  ...(await real<typeof import('next/server')>()),
  after: (work: () => Promise<unknown>) => later.push(work),
}));

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

function open({
  before046 = false,
  before047 = false,
  lookFails = false,
  max = null as number | null,
  look = null as string | null,
} = {}) {
  const { db: fake, log } = fakeDb((q: Recorded) => {
    if (q.table !== 'user_profiles') return { data: [] };
    const change = q.calls.find((c) => c[0] === 'update')?.[1] as object | undefined;
    const asked = change ? Object.keys(change).join() : String(q.calls[0][1]);
    if ((before046 && asked.includes('max_exp_years')) || (before047 && asked.includes('recon_look')))
      return { error: { code: change ? 'PGRST204' : '42703', message: 'column does not exist' } };
    if (lookFails && !change && asked.includes('recon_look'))
      return { error: { code: '57014', message: 'canceling statement due to statement timeout' } };
    return { data: change ? null : { email: 'new@x.io', max_exp_years: max, recon_look: look, auto_vault: false } };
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

describe('Settings: the look of Recon', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('saves a look, and nothing it does not know', async () => {
    const { log, wrote } = open();
    expect((await patch({ recon_look: 'dossier' })).status).toBe(200);
    expect((await patch({ recon_look: 'night' })).status).toBe(200);
    for (const recon_look of ['paper', '', null, 1]) {
      const r = await patch({ recon_look });
      expect(r.status, String(recon_look)).toBe(400);
      expect(r.body.error).toMatch(/night, dossier/);
    }
    expect(wrote()).toEqual([{ recon_look: 'dossier' }, { recon_look: 'night' }]);
    for (const q of log.filter((r) => r.calls.some((c) => c[0] === 'update')))
      expect(q.calls).toContainEqual(['eq', 'id', 'ua']);
  });

  it('gives the page the look, and whether it can be saved', async () => {
    vi.stubEnv('RADAR_FLAGS', 'scout');
    const recon = async () => (await (await GET()).json()).recon;
    open();
    expect(await recon()).toEqual({ look: null, ready: true });
    open({ look: 'dossier' });
    expect(await recon()).toEqual({ look: 'dossier', ready: true });
    open({ before047: true });
    expect(await recon()).toEqual({ look: null, ready: false });
    // A read that failed once is no missing column: a choice made now still goes to the account.
    open({ lookFails: true, look: 'dossier' });
    expect(await recon()).toEqual({ look: null, ready: true });
  });

  it('has no look to choose where Recon is off', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    open({ look: 'dossier' });
    expect((await (await GET()).json()).recon).toBeNull();
  });

  it('names the migration while the column is missing', async () => {
    open({ before047: true });
    const r = await patch({ recon_look: 'dossier' });
    expect([r.status, r.body.error]).toEqual([503, expect.stringMatching(/047/)]);
  });
});

describe('Settings: the country you live in', () => {
  it('saves a country by its two letters, and nothing that is no country', async () => {
    const { log, wrote } = open();
    expect((await patch({ country: 'DE' })).status).toBe(200);
    expect((await patch({ country: 'US' })).status).toBe(200);
    for (const country of ['', 'Other', 'EU', null, 3]) {
      const r = await patch({ country });
      expect([r.status, r.body.error], String(country)).toEqual([400, 'Choose a country from the list.']);
    }
    expect(wrote().filter((w) => 'country' in w)).toEqual([{ country: 'Germany' }, { country: 'United States' }]);
    for (const q of log.filter((r) => r.calls.some((c) => c[0] === 'update')))
      expect(q.calls).toContainEqual([expect.stringMatching(/^eq$/), expect.stringMatching(/^(user_)?id$/), 'ua']);
  });

  it('moves the jobs at once: those limited to that country come back, then the Vault is read again', async () => {
    later.length = 0;
    const { log } = open();
    const r = await patch({ country: 'US' });
    expect(r.body.vault).toEqual({ added: 0, removed: 0 });
    expect(later).toHaveLength(1); // the jobs of the country you left are read again after the reply
    const freed = log.findIndex((q) => q.table === 'match_scores' && q.calls.some((c) => c[0] === 'update'));
    expect(log[freed].calls).toContainEqual(['update', { notes: null }]);
    const vault = log.findLastIndex((q) => String(q.calls[0]?.[1]).includes('auto_vault, is_fresher'));
    expect(vault).toBeGreaterThan(freed);
  });
});
