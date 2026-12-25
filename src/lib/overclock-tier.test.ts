import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

const s = vi.hoisted(() => ({ db: null as unknown, log: [] as Recorded[], email: 'a@example.com', plan: 'free' }));
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'ua' }),
  currentUser: async () => ({
    primaryEmailAddressId: 'e',
    emailAddresses: [{ id: 'e', emailAddress: s.email, verification: { status: 'verified' } }],
  }),
}));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => s.db }));

import { GET as users, PATCH } from '@/app/api/admin/users/route';
import { POST as requestPlan } from '@/app/api/plan/route';
import { POST as overclock } from '@/app/api/overclock/route';
import { flagFor } from '@/lib/user-flags';

beforeEach(() => {
  vi.stubEnv('RADAR_FLAGS', 'plans');
  vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
  const f = fakeDb((q) =>
    q.table === 'user_profiles'
      ? {
          data: q.calls.some((c) => c[0] === 'maybeSingle')
            ? { plan: s.plan, email: s.email, flags: ['jsearch'] }
            : [{ id: 'ua' }, { id: 'ub' }],
        }
      : q.table === 'user_ai_keys'
        ? {
            data: ['groq', 'gemini', 'gemini'].map((provider) => ({ user_id: 'ub', provider, key_enc: 'v1:sealed' })),
          }
        : q.rpc === 'take_usage'
          ? { data: true }
          : {},
  );
  s.db = f.db;
  s.log = f.log;
  s.email = 'a@example.com';
  s.plan = 'free';
});
afterEach(() => vi.unstubAllEnvs());

describe('the Overclock tier', () => {
  it('keeps the accounts page for the admin only', async () => {
    expect((await users()).status).toBe(404);
    s.email = 'owner@example.com';
    expect((await users()).status).toBe(200);
    const res = await PATCH(
      new Request('https://r.test', { method: 'PATCH', body: JSON.stringify({ userId: 'ub', plan: 'overclock' }) }),
    );
    expect(res.status).toBe(200);
    const q = s.log.find((x) => x.calls[0][0] === 'update')!;
    expect(q.calls).toContainEqual(['update', { plan: 'overclock', plan_requested_at: null }]);
    expect(q.calls).toContainEqual(['eq', 'id', 'ub']);
  });

  it('shows whose account has an AI key and for which provider, and nothing of the key', async () => {
    s.email = 'owner@example.com';
    const text = await (await users()).text();
    expect(JSON.parse(text).users).toMatchObject([
      { id: 'ua', keys: [] },
      { id: 'ub', keys: ['groq', 'gemini'] },
    ]);
    expect(text).not.toContain('sealed');
    expect(s.log.find((q) => q.table === 'user_ai_keys')!.calls[0]).toEqual(['select', 'user_id, provider']);
  });

  it('records a request for your own account only', async () => {
    expect((await requestPlan()).status).toBe(200);
    const q = s.log.find((x) => x.calls[0][0] === 'update')!;
    expect(q.calls).toContainEqual(['eq', 'id', 'ua']);
  });

  it('keeps OVERCLOCK tailoring for the Overclock plan', async () => {
    const req = () =>
      new NextRequest('https://r.test', {
        method: 'POST',
        body: JSON.stringify({ matchId: '00000000-0000-4000-8000-000000000001' }),
      });
    expect((await overclock(req())).status).toBe(403);
  });

  it('switches a feature on for one account', async () => {
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await flagFor(s.db as never, 'ua', 'jsearch')).toBe(true);
    expect(await flagFor(s.db as never, 'ua', 'byo_keys')).toBe(false);
  });
});
