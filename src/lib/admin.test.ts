import { afterEach, describe, expect, it, vi } from 'vitest';

const user = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@clerk/nextjs/server', () => ({
  currentUser: async () => user.current,
  auth: async () => ({ userId: user.current ? 'u1' : null }),
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => ({ rpc }) }));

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
    });
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'no function' } });
    expect(await (await GET()).json()).toEqual({ ready: false });
  });
});
