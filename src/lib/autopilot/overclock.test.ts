import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeJson, planTailoring, projectScore, resumeToText, structureResume, TailorError } from '@/lib/ai/tailor';
import type { TailoredResume } from '@/lib/ai/tailor';
import { called, fakeDb } from '@/lib/supabase/fake';
import { autoOverclockAll, overclockMatch } from './overclock';

vi.mock('@/lib/ai/tailor', async (real) => ({
  ...(await real<object>()),
  ...{ completeJson: vi.fn(), planTailoring: vi.fn(), projectScore: vi.fn(), structureResume: vi.fn() },
}));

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

describe('one tailoring', () => {
  const master: TailoredResume = {
    ...{ name: 'Asha Rao', headline: 'AI Engineer', contact: ['asha@example.com'], extras: [], projects: [] },
    summary: 'I build search and agents for support teams.',
    skills: [{ group: 'AI', items: ['RAG', 'Python'] }],
    experience: [
      {
        ...{ title: 'AI Engineer', company: 'Acme', location: '', dates: '2025 - Present' },
        bullets: ['Built a search over 12,000 documents.', 'Own the deployment pipeline.'],
      },
    ],
    education: [{ degree: 'B.E. CSE', school: 'CU', dates: '2022 - 2026', details: '' }],
  };
  const plan = {
    ...{ project_order: [], skill_order: [], swaps: [], gaps: [], cover_note: 'A note.' },
    bullet_order: [{ entry: 'E1', order: [2, 1] }],
  };
  const paragraph = 'I like how this team explains its search, and I have built one over 12,000 documents myself. ';
  const letter = JSON.stringify({ letter: paragraph.repeat(7) });
  const kept = { content: JSON.stringify({ resume: master, cover_letter: 'The one that went out.' }), id: 't0' };
  let lines: string[];

  /** `stored`: the profile has its master resume. `twin`: someone else's tailoring of the job is saved first. */
  const account = ({ stored = true, twin = false } = {}) =>
    fakeDb((q) => {
      if (q.table === 'match_scores')
        return {
          data: {
            ...{ id: 'm1', score: 74, job_id: 'j1', resume_version_id: null },
            jobs: {
              ...{ id: 'j1', title: 'AI Engineer', description: 'Search with Python.', location: null, skills: [] },
              ...{ employer: 'Northwind', company_id: 'c1', companies: { name: 'Board', category: 'Startup' } },
            },
          },
        };
      if (q.table === 'user_profiles' && called(q, 'select', 'master_resume'))
        return { data: { master_resume: stored ? master : null } };
      if (q.table === 'user_profiles') return { data: { resume_text: resumeToText(master), skills: ['python'] } };
      if (q.table !== 'tailored_resumes') return;
      const put = q.calls.find((c) => c[0] === 'upsert')?.[1] as object | undefined;
      if (put) return { data: twin ? null : { ...put, id: 't1' } };
      return { data: twin && q.calls.some((c) => c[0] === 'single') ? kept : null };
    });
  const writes = (log: ReturnType<typeof account>['log']) =>
    log.flatMap((q) => (q.table === 'tailored_resumes' ? q.calls.filter((c) => c[0] === 'upsert') : []));
  const said = (msg: string) => lines.filter((l) => l.includes(`"msg":"${msg}"`)).map((l) => JSON.parse(l).data);

  beforeEach(() => {
    lines = [];
    for (const m of ['log', 'warn'] as const)
      vi.spyOn(console, m).mockImplementation((line: unknown) => void lines.push(String(line)));
    vi.mocked(planTailoring).mockResolvedValue({ plan, model: 'groq:fast' });
    vi.mocked(structureResume).mockResolvedValue(master);
    vi.mocked(projectScore).mockResolvedValue(86);
    vi.mocked(completeJson).mockImplementation(async (_, user) => ({
      text: user.includes('<answers>') ? '{"reviews":[{"name":"letter","human":true,"issues":[]}]}' : letter,
      model: 'groq:fast',
    }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const f of [completeJson, planTailoring, projectScore, structureResume]) vi.mocked(f).mockReset();
  });

  it('saves the resume and the letter, and logs what each step took', async () => {
    const { db, log } = account();
    const { view } = await overclockMatch(db, 'ua', 'm1');
    expect(view.resume.experience[0].bullets[0]).toBe('Own the deployment pipeline.');
    expect(view.cover_letter).toContain('12,000 documents');
    expect(writes(log)).toEqual([
      ['upsert', expect.objectContaining({ job_id: 'j1' }), { onConflict: 'user_id,job_id', ignoreDuplicates: true }],
    ]);
    expect(said('tailored')).toEqual([
      {
        model: 'groq:fast',
        ms: Object.fromEntries(['resume', 'plan', 'letter', 'score', 'total'].map((k) => [k, expect.any(Number)])),
      },
    ]);
  });

  it('keeps the resume when no letter could be written, and changes nothing when it was to replace one', async () => {
    vi.mocked(completeJson).mockRejectedValue(new TailorError('Groq is rate limited.', 429));
    const { db, log } = account();
    const { view } = await overclockMatch(db, 'ua', 'm1', { scoreLater: true });
    expect([view.cover_letter, view.cover_note]).toEqual(['', 'A note.']);
    expect(said('no letter')).toEqual([{ error: 'Groq is rate limited.' }]);
    expect(said('tailored')[0].ms.letter).toEqual(expect.any(Number));
    expect(writes(log)).toHaveLength(1);

    const again = account();
    await expect(overclockMatch(again.db, 'ua', 'm1', { force: true })).rejects.toMatchObject({ status: 429 });
    expect(writes(again.log)).toEqual([]);
  });

  it('leaves the one that was saved meanwhile as it is, unless you asked for a new one', async () => {
    const { db } = account({ twin: true });
    const { view } = await overclockMatch(db, 'ua', 'm1', { scoreLater: true });
    expect([view.id, view.cover_letter]).toEqual(['t0', 'The one that went out.']);
    // Its score is its own.
    expect(projectScore).not.toHaveBeenCalled();
    const { db: other, log } = account();
    await overclockMatch(other, 'ua', 'm1', { force: true });
    expect(writes(log)[0][2]).toEqual({ onConflict: 'user_id,job_id', ignoreDuplicates: false });
  });

  it('reads a new resume once for all the jobs that wait for it, and again after one bad copy', async () => {
    const { db } = account({ stored: false });
    vi.mocked(structureResume).mockResolvedValueOnce({ ...master, summary: 'I lead search teams.' });
    const all = await Promise.all([1, 2, 3].map(() => overclockMatch(db, 'ua', 'm1', { scoreLater: true })));
    expect(all).toHaveLength(3);
    expect(structureResume).toHaveBeenCalledTimes(2);
    // Twice the same is the resume: no job is tailored from a copy that is off.
    vi.mocked(structureResume).mockResolvedValue({ ...master, summary: 'I lead search teams.' });
    await expect(overclockMatch(db, 'ua', 'm1')).rejects.toMatchObject({ status: 400 });
    expect(structureResume).toHaveBeenCalledTimes(4);
  });
});
