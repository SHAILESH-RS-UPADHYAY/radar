import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { GET, PATCH, POST } from './route';

const ID = '11111111-1111-4111-8111-111111111111';
const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

const NEW_COLUMNS = ['max_years', 'remote', 'visa', 'pay_floor', 'pay_currency', 'ai_only'];
/** `before045`: a database without the new columns, as PostgREST answers for it. */
function open({ before045 = false, found = true } = {}) {
  const { db: fake, log } = fakeDb((q: Recorded) => {
    if (q.table !== 'saved_searches') return;
    const write = q.calls.find((c) => c[0] === 'insert' || c[0] === 'update')?.[1] as object | undefined;
    const asked = write ? Object.keys(write) : String(q.calls[0][1]).split(', ');
    if (before045 && asked.some((c) => NEW_COLUMNS.includes(c)))
      return { error: { code: write ? 'PGRST204' : '42703', message: 'column does not exist' } };
    if (write) return { data: found ? { id: ID, name: 'AI', terms: [], places: [], min_score: 60, ...write } : null };
    return { data: [{ id: ID, user_id: 'ua', name: 'AI', terms: [], places: [], min_score: 60 }] };
  });
  db.current = fake;
  const wrote = () =>
    log
      .filter((q) => q.table === 'saved_searches')
      .flatMap((q) => q.calls.filter((c) => c[0] === 'insert' || c[0] === 'update').map((c) => c[1]))
      .pop() as Record<string, unknown> | undefined;
  return { log, wrote };
}
const send = async (method: 'POST' | 'PATCH', body: unknown) => {
  const req = new NextRequest('https://radar.test/api/scout/searches', { method, body: JSON.stringify(body) });
  const res = await (method === 'POST' ? POST : PATCH)(req);
  return { status: res.status, body: await res.json() };
};

beforeEach(() => vi.stubEnv('RADAR_FLAGS', 'scout'));
afterEach(() => vi.unstubAllEnvs());

describe('saving a Recon search', () => {
  it('saves every filter', async () => {
    const { wrote } = open();
    const r = await send('POST', {
      name: ' AI roles ',
      terms: ['AI engineer'],
      places: ['India'],
      minScore: 70,
      maxYears: 1,
      remote: 'anywhere',
      visa: true,
      payFloor: 40_000,
      payCurrency: 'USD',
      aiOnly: true,
    });
    expect(r.status).toBe(200);
    expect(wrote()).toEqual({
      user_id: 'ua',
      name: 'AI roles',
      terms: ['AI engineer'],
      places: ['India'],
      min_score: 70,
      max_years: 1,
      remote: 'anywhere',
      visa: true,
      pay_floor: 40_000,
      pay_currency: 'USD',
      ai_only: true,
    });
  });

  it('starts at 2 years when none is given, and takes "any" as no maximum', async () => {
    const { wrote } = open();
    await send('POST', { name: 'AI' });
    expect(wrote()).toMatchObject({ max_years: 2, remote: 'any', visa: false, pay_floor: null, ai_only: false });
    await send('POST', { name: 'AI', maxYears: null });
    expect(wrote()!.max_years).toBeNull();
  });

  it('says which box is wrong, in words', async () => {
    const { wrote } = open();
    for (const [body, field, words] of [
      [{}, 'name', /name/i],
      [{ name: '  ' }, 'name', /name/i],
      [{ name: 'x'.repeat(81) }, 'name', /80/],
      [{ name: 'AI', minScore: 120 }, 'minScore', /0 to 100/],
      [{ name: 'AI', maxYears: 25 }, 'maxYears', /0 to 20/],
      [{ name: 'AI', maxYears: 1.5 }, 'maxYears', /0 to 20/],
      [{ name: 'AI', remote: 'office' }, 'remote', /remote/i],
      [{ name: 'AI', payFloor: '10 LPA' }, 'payFloor', /1000000/],
      [{ name: 'AI', payFloor: 10 }, 'payFloor', /1000000/],
      [{ name: 'AI', payFloor: 1_000_000, payCurrency: 'XXX' }, 'payCurrency', /currency/i],
      [{ name: 'AI', terms: ['x'.repeat(61)] }, 'terms', /60/],
    ] as const) {
      const r = await send('POST', body);
      expect([r.status, r.body.field], JSON.stringify(body)).toEqual([400, field]);
      expect(r.body.error).toMatch(words);
    }
    expect(wrote()).toBeUndefined();
  });

  it('still saves before migration 045, without the new filters', async () => {
    const { wrote } = open({ before045: true });
    expect((await send('POST', { name: 'AI', maxYears: 1 })).status).toBe(200);
    expect(wrote()).toEqual({ user_id: 'ua', name: 'AI', terms: [], places: [], min_score: 60 });
  });
});

describe('editing a Recon search', () => {
  it('changes only what is sent, on your own search, and has the next run look back again', async () => {
    const { log, wrote } = open();
    const r = await send('PATCH', { id: ID, terms: ['AI engineer'], maxYears: 0, payFloor: null });
    expect(r.status).toBe(200);
    expect(wrote()).toEqual({
      terms: ['AI engineer'],
      max_years: 0,
      pay_floor: null,
      pay_currency: null,
      last_run_at: null,
    });
    const update = log.find((q) => q.calls.some((c) => c[0] === 'update'))!;
    expect(update.calls).toContainEqual(['eq', 'id', ID]);
    expect(update.calls).toContainEqual(['eq', 'user_id', 'ua']);
  });

  it('refuses a bad id, a bad value and a search that is not yours', async () => {
    open({ found: false });
    expect((await send('PATCH', { id: 'x', name: 'AI' })).status).toBe(400);
    expect((await send('PATCH', { id: ID, name: '' })).body.field).toBe('name');
    expect((await send('PATCH', { id: ID, name: 'AI' })).status).toBe(404);
  });

  it('edits the old fields before migration 045', async () => {
    const { wrote } = open({ before045: true });
    expect((await send('PATCH', { id: ID, name: 'New', maxYears: 1 })).status).toBe(200);
    expect(wrote()).toEqual({ name: 'New', last_run_at: null });
  });
});

describe('listing Recon searches', () => {
  it('fills in the defaults, and says whether the new filters can be saved', async () => {
    open();
    expect(await (await GET()).json()).toMatchObject({ available: true, filters: true });
    open({ before045: true });
    const body = await (await GET()).json();
    expect(body).toMatchObject({ available: true, filters: false });
    expect(body.searches[0]).toMatchObject({ id: ID, max_years: 2, remote: 'any' });
  });
});
