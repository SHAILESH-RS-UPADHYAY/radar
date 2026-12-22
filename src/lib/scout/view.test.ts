import { describe, expect, it } from 'vitest';
import { fakeDb as open } from '@/lib/supabase/fake';
import { jobDetail, reconHeader, runLabel } from './view';

describe('runLabel', () => {
  const now = new Date('2026-12-22T09:00:00Z');
  it('gives the time in UTC, and the day too when it was not today', () => {
    expect(runLabel('2026-12-22T06:57:41Z', now)).toBe('06:57 UTC');
    expect(runLabel('2026-12-21T23:59:00+00:00', now)).toBe('21 Dec, 23:59 UTC');
    // 02:30 in India on the 22nd is still the 21st in UTC.
    expect(runLabel('2026-12-22T02:30:00+05:30', now)).toBe('21 Dec, 21:00 UTC');
  });
  it('is null before the first run', () => {
    for (const iso of [null, undefined, '', 'soon']) expect(runLabel(iso, now)).toBeNull();
  });
});

describe('reconHeader', () => {
  it('counts your own yes jobs that have a resume of yours', async () => {
    const { db, log } = open((q) =>
      q.table === 'source_state' ? { data: { synced_at: '2020-01-02T06:57:00Z' } } : { data: null, count: 5 },
    );
    expect(await reconHeader(db, 'ua')).toEqual({ lastRun: '2 Jan, 06:57 UTC', tailored: 5 });
    const calls = log.find((q) => q.table === 'scout_items')!.calls;
    expect(calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(calls).toContainEqual(['eq', 'status', 'yes']);
    expect(calls).toContainEqual(['eq', 'match_scores.jobs.tailored_resumes.user_id', 'ua']);
  });
  it('says nothing it could not read', async () => {
    const { db } = open(() => ({ data: null, error: { message: 'down' } }));
    expect(await reconHeader(db, 'ua')).toEqual({ lastRun: null, tailored: null });
  });
});

describe('jobDetail', () => {
  const row = (jobs: object) => ({ data: { matching_skills: ['Python'], missing_skills: null, jobs } });
  it('gives the skills, the date, what the job is and whether it is an AI company', async () => {
    const { db, log } = open(() =>
      row({
        description: 'About the role\nYou will own the retrieval service behind our support agents.',
        posted_at: '2026-12-19T00:00:00Z',
        employer: null,
        companies: { name: 'Cohere', ats_provider: 'ashby', ats_identifier: 'cohere' },
      }),
    );
    expect((await jobDetail(db, 'ua', 'm1')).data).toEqual({
      have: ['Python'],
      missing: [],
      postedAt: '2026-12-19T00:00:00Z',
      summary: 'You will own the retrieval service behind our support agents.',
      ai: true,
    });
    expect(log[0].calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect(log[0].calls).toContainEqual(['eq', 'id', 'm1']);
  });
  it('looks at the employer a job board names, not at the board', async () => {
    const { db } = open(() =>
      row({ description: null, posted_at: null, employer: 'Asha Textiles', companies: { name: 'Cohere' } }),
    );
    expect((await jobDetail(db, 'ua', 'm1')).data).toMatchObject({ ai: false, summary: null, postedAt: null });
  });
  it('gives nothing for a match that is not yours, and passes an error on', async () => {
    expect(await jobDetail(open(() => ({ data: null })).db, 'ua', 'm1')).toEqual({ data: null, error: null });
    const error = { message: 'down' };
    expect(await jobDetail(open(() => ({ data: null, error })).db, 'ua', 'm1')).toMatchObject({ data: null, error });
  });
});
