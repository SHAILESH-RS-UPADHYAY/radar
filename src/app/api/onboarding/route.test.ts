import { expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { fakeDb } from '@/lib/supabase/fake';
import { POST } from './route';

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
