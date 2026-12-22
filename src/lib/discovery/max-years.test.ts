import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { maxYears } from './max-years';

describe('Preferences > Max experience required', () => {
  beforeEach(() => vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@x.io'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  /** `row`: the profile. `before046`: the column is not there yet. */
  const read = async (row: Record<string, unknown> | null, before046 = false) => {
    const { db, log } = fakeDb((q) =>
      before046 && String(q.calls[0][1]).includes('max_exp_years')
        ? { error: { code: '42703', message: 'column does not exist' } }
        : { data: row },
    );
    const r = await maxYears(db, 'ua');
    for (const q of log) expect(q.calls).toContainEqual(['eq', 'id', 'ua']);
    return r;
  };

  it('is 2 on the owner’s account until they choose, and off for everyone else', async () => {
    expect(await read({ email: 'Owner@x.io', max_exp_years: null })).toEqual({ max: 2, ready: true });
    expect(await read({ email: 'new@x.io', max_exp_years: null })).toEqual({ max: null, ready: true });
    expect(await read(null)).toEqual({ max: null, ready: true });
  });

  it('is what you chose, "any" and 0 included', async () => {
    expect(await read({ email: 'owner@x.io', max_exp_years: 99 })).toEqual({ max: null, ready: true });
    expect(await read({ email: 'new@x.io', max_exp_years: 5 })).toEqual({ max: 5, ready: true });
    expect(await read({ email: 'owner@x.io', max_exp_years: 0 })).toEqual({ max: 0, ready: true });
  });

  it('keeps the defaults before migration 046, when nothing can be saved', async () => {
    expect(await read({ email: 'owner@x.io' }, true)).toEqual({ max: 2, ready: false });
    expect(await read({ email: 'new@x.io' }, true)).toEqual({ max: null, ready: false });
  });

  it('hides nothing when the read fails', async () => {
    const say = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = fakeDb(() => ({ error: { code: '57014', message: 'statement timeout' } }));
    expect((await maxYears(db, 'ua')).max).toBeNull();
    expect(say).toHaveBeenCalled();
  });
});
