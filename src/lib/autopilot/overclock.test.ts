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

  it('reads on past near misses it skips, until it has one worth tailoring', async () => {
    const jobs = (title: string) => ({ title, experience_required: null, employer: null, companies: { name: 'Acme' } });
    const rows = Array.from({ length: 250 }, (_, i) => ({
      id: 'm' + i,
      job_id: 'j' + i,
      jobs: jobs('Senior Engineer'),
    }));
    rows.push({ id: 'last', job_id: 'jlast', jobs: jobs('AI Engineer') });
    const { db, log } = fakeDb((q) => {
      const one = q.calls.some((c) => c[0] === 'maybeSingle');
      if (q.table === 'user_profiles')
        return { data: one ? { max_exp_years: 2 } : [{ id: 'ua', overclock_daily_cap: 5, vault_min_score: 80 }] };
      const range = q.calls.find((c) => c[0] === 'range') as [string, number, number] | undefined;
      if (q.table === 'match_scores' && q.calls.some((c) => c[0] === 'gte'))
        return { data: rows.slice(range?.[1] ?? 0, (range?.[2] ?? 49) + 1) };
      return { data: one ? null : [], count: 0 };
    });
    await autoOverclockAll(db, Date.now() + 600_000);
    expect(log.some((q) => q.calls.some((c) => c[0] === 'eq' && c[1] === 'id' && c[2] === 'last'))).toBe(true);
  });
});
