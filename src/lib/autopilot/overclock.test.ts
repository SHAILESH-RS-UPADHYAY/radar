import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { autoOverclockAll } from './overclock';

describe('auto-OVERCLOCK', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it('spends no tailoring on a job over your max experience, which Discovery hides', async () => {
    const near = (id: string, title: string, experience_required: string | null) => ({
      id,
      job_id: 'j' + id,
      jobs: { title, experience_required, employer: null, companies: { name: 'Acme' } },
    });
    const tried = async (max: number | null) => {
      const { db, log } = fakeDb((q) => {
        const one = q.calls.some((c) => c[0] === 'maybeSingle');
        if (q.table === 'user_profiles')
          return { data: one ? { max_exp_years: max } : [{ id: 'ua', overclock_daily_cap: 5, vault_min_score: 80 }] };
        if (q.table === 'match_scores' && q.calls.some((c) => c[0] === 'gte'))
          return {
            data: [
              near('m1', 'AI Engineer', '3-5'),
              near('m2', 'Senior AI Engineer', null),
              near('m3', 'AI Engineer', '1-3'),
            ],
          };
        return { data: one ? null : [], count: 0 };
      });
      await autoOverclockAll(db, Date.now() + 600_000);
      // Each tailoring opens its match by id first; here none is found, so no AI is called.
      return log
        .filter((q) => q.table === 'match_scores')
        .flatMap((q) => q.calls.filter((c) => c[0] === 'eq' && c[1] === 'id').map((c) => c[2]));
    };
    expect(await tried(null)).toEqual(['m1', 'm2', 'm3']);
    expect(await tried(2)).toEqual(['m3']);
  });
});
