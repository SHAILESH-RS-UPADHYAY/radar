import { describe, expect, it } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { loadFresh, tally, type FreshRow } from './fresh';

const NOW = Date.parse('2026-12-24T10:00:00Z');
const row = (hoursAgo: number, provider: string, location: string | null, country: string | null = null): FreshRow => ({
  first_seen_at: new Date(NOW - hoursAgo * 3600_000).toISOString(),
  jobs: { location, companies: { ats_provider: provider, country } },
});

describe('tally', () => {
  it('counts the last 24 hours and the day before per source, and the ones in Europe or the Gulf', () => {
    const rows = [
      row(1, 'ashby', 'Berlin, Germany'),
      row(5, 'ashby', 'Remote', 'UK'),
      row(23, 'ashby', 'Bengaluru, India', 'India'),
      row(30, 'ashby', 'Paris, France'),
      row(2, 'greenhouse', 'Riyadh, Saudi Arabia'),
      row(47, 'lever', null),
      row(49, 'lever', 'Dublin, Ireland'),
      row(-1, 'lever', 'Dublin, Ireland'),
    ];
    expect(tally(rows, NOW)).toEqual([
      { name: 'Ashby', day: 3, near: 2, before: 1 },
      { name: 'Greenhouse', day: 1, near: 1, before: 0 },
      { name: 'Lever', day: 0, near: 0, before: 1 },
    ]);
  });
  it('does not take Ukraine for the UK, or a word inside another', () => {
    expect(tally([row(1, 'ashby', 'Kyiv, Ukraine'), row(1, 'ashby', 'Omaha, USA')], NOW)[0].near).toBe(0);
  });
});

describe('loadFresh', () => {
  it('asks for your matches at or above the bar and adds them up', async () => {
    const recent = new Date(Date.now() - 3600_000).toISOString();
    const { db, log } = fakeDb((q) =>
      q.calls.some((c) => c[0] === 'maybeSingle')
        ? { data: { first_seen_at: recent } }
        : {
            data: [
              {
                first_seen_at: recent,
                jobs: { location: 'Malta', companies: { ats_provider: 'lever', country: null } },
              },
            ],
          },
    );
    const fresh = await loadFresh(db, 'ua', 80);
    expect(fresh).toMatchObject({
      bar: 80,
      total: 1,
      newest: recent,
      sources: [{ name: 'Lever', day: 1, near: 1, before: 0 }],
    });
    expect(log[0].calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(log[0].calls).toContainEqual(['gte', 'score', 80]);
  });
});
