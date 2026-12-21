import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { canUse, LIMITS, planOf } from './plans';
import { rateLimited } from './guard';

afterEach(() => vi.unstubAllEnvs());

const db = (profile: object | null, take: boolean, used = 0) =>
  fakeDb((q) =>
    q.rpc === 'take_usage'
      ? { data: take }
      : q.table === 'user_profiles'
        ? { data: profile }
        : q.table === 'usage_daily'
          ? { data: [{ user_id: 'u', count: used }] }
          : {},
  ).db;

describe('plans', () => {
  it('limits nothing with the flag off', async () => {
    expect(await canUse(db(null, false), 'u', 'fill')).toMatchObject({ ok: true, left: null });
  });

  it('gives the stored plan, admin for the owner email, and free otherwise', async () => {
    vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
    expect(await planOf(db({ plan: 'overclock', email: 'x@example.com' }, true), 'u')).toBe('overclock');
    expect(await planOf(db({ plan: 'free', email: 'Owner@example.com' }, true), 'u')).toBe('admin');
    expect(await planOf(db({ plan: 'nonsense' }, true), 'u')).toBe('free');
    expect(await planOf(db(null, true), 'u')).toBe('free');
  });

  it('takes a unit and says what is left, and refuses at the limit', async () => {
    vi.stubEnv('RADAR_FLAGS', 'plans');
    expect(await canUse(db({ plan: 'free' }, true, 4), 'u', 'fill')).toEqual({
      ok: true,
      left: LIMITS.free.fill! - 4,
      plan: 'free',
    });
    expect(await canUse(db({ plan: 'free' }, false), 'u', 'fill')).toMatchObject({ ok: false, left: 0 });
    vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
    expect(await canUse(db({ email: 'owner@example.com' }, false), 'u', 'ai')).toMatchObject({ ok: true, left: null });
  });

  it('rate limits per key inside the window', () => {
    for (let i = 0; i < 3; i++) expect(rateLimited('k', 3, 60_000, 1000 + i)).toBe(false);
    expect(rateLimited('k', 3, 60_000, 2000)).toBe(true);
    expect(rateLimited('k', 3, 60_000, 70_000)).toBe(false);
  });
});
