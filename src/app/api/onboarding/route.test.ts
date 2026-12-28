import { expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { fakeDb } from '@/lib/supabase/fake';
import { POST } from './route';

const { later } = vi.hoisted(() => ({ later: [] as (() => Promise<unknown>)[] }));
vi.mock('next/server', async (real) => ({
  ...(await real<typeof import('next/server')>()),
  after: (work: () => Promise<unknown>) => later.push(work),
}));

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

it('saves the country you live in under one name, whatever the page calls it', async () => {
  const saved = async (country?: string) => {
    const { db: fake, log } = fakeDb();
    db.current = fake;
    const form = new FormData();
    form.set('career_stage', 'Fresher');
    form.set('location', '["Berlin"]');
    if (country !== undefined) form.set('country', country);
    const res = await POST(new Request('https://radar.test', { method: 'POST', body: form }) as NextRequest);
    expect(res.status).toBe(200);
    const row = log.flatMap((q) => q.calls).find((c) => c[0] === 'upsert')?.[1] as { country: string };
    return row.country;
  };
  expect(await saved('DE')).toBe('Germany');
  // A page that was open before this change sends names, and "Other" for a country it does not list.
  expect(await saved('USA')).toBe('United States');
  expect([await saved('Other'), await saved(), await saved('')]).toEqual(['India', 'India', 'India']);
});

it('onboarding again with another country moves the jobs, as Preferences does', async () => {
  const again = async (saved: string, country: string) => {
    later.length = 0;
    const { db: fake, log } = fakeDb((q) =>
      q.table === 'user_profiles' && q.calls[0][0] === 'select' ? { data: { country: saved } } : undefined,
    );
    db.current = fake;
    const form = new FormData();
    form.set('career_stage', 'Fresher');
    form.set('country', country);
    const res = await POST(new Request('https://radar.test', { method: 'POST', body: form }) as NextRequest);
    expect(res.status).toBe(200);
    const freed = log.some((q) => q.table === 'match_scores' && q.calls.some((c) => c[0] === 'update'));
    return [freed, later.length];
  };
  expect(await again('India', 'US')).toEqual([true, 1]);
  expect(await again('United States', 'US')).toEqual([false, 0]);
});
