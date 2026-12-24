import { afterEach, describe, expect, it, vi } from 'vitest';

const user = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@clerk/nextjs/server', () => ({
  currentUser: async () => user.current,
  auth: async () => ({ userId: user.current ? 'u1' : null }),
}));
const rpc = vi.hoisted(() => vi.fn());
/** What the tables answer, per test; nothing by default. */
const tables = vi.hoisted(() => ({ answer: (() => undefined) as (q: { table: string }) => unknown }));
vi.mock('@/lib/supabase/client', async () => {
  const { fakeDb } = await import('@/lib/supabase/fake');
  return { createServerClient: () => ({ rpc, from: fakeDb((q) => tables.answer(q) as never).db.from }) };
});

import { isAdmin, isAdminEmail } from './admin';
import { GET } from '@/app/api/admin/sources/route';

const clerkUser = (email: string, status = 'verified') => ({
  primaryEmailAddressId: 'e1',
  emailAddresses: [{ id: 'e1', emailAddress: email, verification: { status } }],
});

afterEach(() => {
  vi.unstubAllEnvs();
  user.current = null;
  rpc.mockReset();
  tables.answer = () => undefined;
});

describe('admin', () => {
  it('is the verified primary email in RADAR_ADMIN_EMAIL, and nobody when it is unset', async () => {
    expect(isAdminEmail('Owner@Example.com', ' owner@example.com ')).toBe(true);
    expect(isAdminEmail('other@example.com', 'owner@example.com')).toBe(false);
    expect(isAdminEmail('owner@example.com', '')).toBe(false);
    user.current = clerkUser('owner@example.com');
    expect(await isAdmin()).toBe(false);
    vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
    expect(await isAdmin()).toBe(true);
    user.current = clerkUser('owner@example.com', 'unverified');
    expect(await isAdmin()).toBe(false);
  });

  it('shows source health to the admin only, and says when the migration is missing', async () => {
    vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
    expect((await GET()).status).toBe(401);
    user.current = clerkUser('someone@example.com');
    expect((await GET()).status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();

    user.current = clerkUser('owner@example.com');
    rpc.mockResolvedValueOnce({ data: [{ provider: 'naukri_email', boards: 1 }], error: null });
    expect(await (await GET()).json()).toEqual({
      ready: true,
      sources: [{ provider: 'naukri_email', boards: 1, name: 'Naukri alerts (Gmail)' }],
      waiting: [],
      fresh: { bar: 80, total: 0, newest: null, sources: [] },
    });
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'no function' } });
    expect(await (await GET()).json()).toEqual({ ready: false });
  });

  it('lists the boards that wait after failed reads, and your new matches at your own bar', async () => {
    vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
    user.current = clerkUser('owner@example.com');
    rpc.mockResolvedValueOnce({ data: [], error: null });
    const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
    const lever = { ats_provider: 'lever', country: 'Germany' };
    tables.answer = (q) =>
      ({
        scrape_logs: { data: [1, 4, 7].map((h) => ({ company_id: 'c1', status: 'failed', scraped_at: ago(h) })) },
        companies: { data: [{ id: 'c1', name: 'Acme', ats_provider: 'lever' }] },
        user_profiles: { data: { vault_min_score: 75 } },
        match_scores: { data: [{ first_seen_at: ago(2), jobs: { location: 'Berlin', companies: lever } }] },
      })[q.table];
    const body = await (await GET()).json();
    expect(body.waiting).toEqual([{ name: 'Acme', source: 'Lever', failed: 3, until: expect.any(String) }]);
    // Three failures: read again 12 hours after the last one, which was an hour ago.
    expect(Math.round((Date.parse(body.waiting[0].until) - Date.now()) / 3600_000)).toBe(11);
    expect(body.fresh).toMatchObject({ bar: 75, total: 1, sources: [{ name: 'Lever', day: 1, near: 1, before: 0 }] });
  });
});
