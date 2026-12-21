import { describe, expect, it, vi } from 'vitest';
import { called, fakeDb, methods } from '@/lib/supabase/fake';
import { checkUrl, classifyPosting, needsLinkCheck, retireClosedMatches, reviveReopenedMatches } from './verify';

const page = (title: string, body: string) => `<html><head><title>${title}</title></head><body>${body}</body></html>`;

describe('classifyPosting', () => {
  it('reads clear closed signals', () => {
    expect(classifyPosting(404, '')).toBe('closed');
    expect(classifyPosting(410, '')).toBe('closed');
    expect(classifyPosting(200, page('Backend Engineer', '<h1>This job is no longer available</h1>'))).toBe('closed');
    expect(classifyPosting(200, page('Job', '<p>This position has been filled.</p>'))).toBe('closed');
    expect(classifyPosting(200, page('Job', '<p>We are no longer accepting applications for this role.</p>'))).toBe(
      'closed',
    );
    expect(classifyPosting(200, page('Page not found', '<p>Oops</p>'))).toBe('closed');
    expect(
      classifyPosting(
        200,
        page('Acme', ''),
        'https://boards.greenhouse.io/acme/jobs/1',
        'https://boards.greenhouse.io/acme?error=true',
      ),
    ).toBe('closed');
    expect(
      classifyPosting(
        200,
        page('Remote jobs', ''),
        'https://remoteok.com/remote-jobs/123-dev',
        'https://remoteok.com/',
      ),
    ).toBe('closed');
  });

  it('keeps open jobs live and uncertain answers unknown', () => {
    expect(
      classifyPosting(200, page('Backend Engineer at Acme', '<h1>Backend Engineer</h1><button>Apply</button>')),
    ).toBe('live');
    // Words inside scripts are not what the visitor sees.
    expect(
      classifyPosting(200, page('Job', '<script>const t = "This job is no longer available"</script><p>Apply</p>')),
    ).toBe('live');
    expect(classifyPosting(403, '')).toBe('unknown');
    expect(classifyPosting(500, '')).toBe('unknown');
    expect(classifyPosting(429, '')).toBe('unknown');
  });

  it('opens board pages it may open, never ATS feeds, search APIs, LinkedIn, Indeed or Hacker News', () => {
    const job = { apply_url: 'https://board.example/job/1' };
    expect(needsLinkCheck(job, 'remotive')).toBe(true);
    expect(needsLinkCheck(job, 'wttj_email')).toBe(true);
    for (const provider of ['greenhouse', 'adzuna', 'jooble', 'linkedin_email', 'indeed_email', 'hackernews', null])
      expect(needsLinkCheck(job, provider)).toBe(false);
  });

  it('checks the employer page a board link led to, once RADAR knows it', () => {
    const job = { apply_url: 'https://www.adzuna.in/details/1', resolved_url: 'https://jobs.lever.co/acme/123' };
    expect(checkUrl(job, 'adzuna')).toBe('https://jobs.lever.co/acme/123');
    expect(checkUrl({ apply_url: 'https://remotive.com/x' }, 'remotive')).toBe('https://remotive.com/x');
    expect(checkUrl({ apply_url: 'https://www.adzuna.in/details/1' }, 'adzuna')).toBeNull();
    // A board that led to LinkedIn or Naukri: still never opened.
    const walled = { apply_url: 'https://www.adzuna.in/details/2', resolved_url: 'https://www.naukri.com/job/1' };
    expect(checkUrl(walled, 'adzuna')).toBeNull();
  });
});

describe('retireClosedMatches and reviveReopenedMatches', () => {
  it('do the work in one database statement, for one account or for all', async () => {
    const { db, log } = fakeDb((q) => ({ data: q.rpc === 'retire_closed_matches' ? 12 : 3 }));
    expect(await retireClosedMatches(db, 'u1')).toBe(12);
    expect(await reviveReopenedMatches(db)).toBe(3);
    expect(log.map((q) => [q.rpc, q.calls[0][1]])).toEqual([
      ['retire_closed_matches', { uid: 'u1' }],
      ['revive_reopened_matches', { uid: null }],
    ]);
  });

  it('read and update the rows from here while migration 035 is not applied', async () => {
    const missing = { code: 'PGRST202', message: 'Could not find the function in the schema cache' };
    const { db, log } = fakeDb((q) => {
      if (q.rpc) return { error: missing };
      if (methods(q).includes('select'))
        return {
          data: [
            { id: 'a', status: 'new', retired_from: 'new' },
            { id: 'b', status: 'saved', retired_from: 'saved' },
          ],
        };
    });
    expect(await retireClosedMatches(db, 'u1')).toBe(2);
    const updates = log.filter((q) => methods(q).includes('update'));
    expect(updates.map((q) => (q.calls[0][1] as { retired_from: string }).retired_from)).toEqual(['new', 'saved']);
    expect(called(updates[0], 'in', 'id', ['a'])).toBe(true);
    // Applied matches are never read: only new and saved ones can be retired.
    const read = log.find((q) => methods(q).includes('select'))!;
    expect(called(read, 'in', 'status', ['new', 'saved'])).toBe(true);
    expect(called(read, 'eq', 'user_id', 'u1')).toBe(true);
    expect(await reviveReopenedMatches(db)).toBe(2);
  });

  it('change nothing when the database refuses for another reason', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { db, log } = fakeDb(() => ({ error: { code: '57014', message: 'canceling statement due to timeout' } }));
    expect(await retireClosedMatches(db)).toBe(0);
    expect(await reviveReopenedMatches(db)).toBe(0);
    expect(log.every((q) => q.rpc)).toBe(true);
    warn.mockRestore();
  });
});
