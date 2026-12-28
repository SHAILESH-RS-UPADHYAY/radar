// Batch 16: work done for one account runs on that account's keys. RADAR's own key makes the job pool's vectors only.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptSecret } from '@/lib/crypto';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

const state = vi.hoisted(() => ({
  db: null as unknown,
  log: [] as Recorded[],
  rows: [] as Record<string, unknown>[],
  vector: null as string | null,
  /** The environment variables read through lib/env. */
  read: [] as string[],
}));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }), currentUser: async () => null }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => state.db }));
vi.mock('@/lib/env', async (real) => {
  const env = await real<typeof import('@/lib/env')>();
  return { ...env, readEnv: (name: string) => (state.read.push(name), env.readEnv(name)) };
});

import { POST as coach } from '@/app/api/coach/route';
import { GET as embedCron } from '@/app/api/cron/embed/route';
import { POST as scan } from '@/app/api/match/route';
import { rememberAnswer } from '@/lib/apply/answer-bank';
import { answerForm, type Candidate } from '@/lib/apply/answers';
import { matchUser, type PoolJob } from '@/lib/pipeline/match';
import { embedQueries, embedText } from './embeddings';
import { computeMatchScore } from './matcher';
import { withAccount } from './route';
import { completeJson } from './tailor';

const SECRET = 'test-secret-0123456789abcdef';
/** A saved key as the table holds it. Every key here is invented. */
const row = (n: number, provider: string) => ({
  ...{ id: `00000000-0000-4000-8000-0000000001${n}0`, provider, label: null, base_url: null, model: null, priority: n },
  ...{ enabled: true, pin_tailor: false, pin_quick: false, last4: 'x' + n, user_id: 'ua' },
  key_enc: encryptSecret(`own-${provider}-${n}`, SECRET),
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
/** Google's 429 as it words it, with a link nobody should see on screen. */
const spent = (retryDelay = '23s') =>
  json(429, {
    error: { message: 'You exceeded your current quota, see https://ai.google.dev/limits', details: [{ retryDelay }] },
  });
const google = vi.fn<typeof fetch>();
const keysUsed = () => google.mock.calls.map(([, init]) => (init!.headers as Record<string, string>)['x-goog-api-key']);
/** Every provider answers: a vector per text, or a small JSON object. */
const works = async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const { requests } = JSON.parse(String(init?.body ?? '{}'));
  return requests
    ? json(200, { embeddings: requests.map(() => ({ values: [0.1, 0.2] })) })
    : String(url).includes('google')
      ? json(200, { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] })
      : json(200, { choices: [{ message: { content: '{"ok":true}' } }] });
};
const as = <T>(work: () => Promise<T>) => withAccount(state.db as never, 'ua', work);

const job = (id: string, title: string, skills: string[]): PoolJob => ({
  ...{ id, title, skills, external_id: id, employer: 'Acme', company_id: 'c', experience_required: null },
  ...{ location: null, work_type: null, posted_at: null },
  companies: { category: '', name: 'Acme', ats_provider: 'lever' },
});
const pool = [job('a', 'AI Engineer', ['python', 'react', 'sql']), job('b', 'AI Engineer', [])];
const run = async () => {
  const events: { stage: string; keywords?: boolean }[] = [];
  const summary = await matchUser(state.db as never, 'ua', (e) => events.push(e), pool);
  const saved = state.log.find((q) => q.table === 'match_scores' && q.calls[0][0] === 'upsert');
  const rows = (saved?.calls[0][1] ?? []) as { job_id: string; score: number; reasoning: string }[];
  return { summary, rows, vector: events.find((e) => e.stage === 'vector') };
};
const post = (path: string, body: object = {}) =>
  new NextRequest('https://r.test' + path, { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.stubEnv('RADAR_FLAGS', 'byo_keys,answer_memory');
  vi.stubEnv('RADAR_KEY_ENC_KEY', SECRET);
  vi.stubEnv('CRON_SECRET', 'cron-secret');
  for (const name of ['GEMINI', 'GEMINI_PAID', 'GROQ', 'ANTHROPIC', 'XAI'])
    vi.stubEnv(name + '_API_KEY', 'server-' + name.toLowerCase());
  const f = fakeDb((q) => {
    if (q.table === 'user_ai_keys') return { data: state.rows };
    if (q.rpc === 'job_similarities') return { data: [{ ids: ['a', 'b'], sims: [0.7, 0.6], pages: 1 }] };
    if (q.rpc === 'jobs_to_embed')
      return { data: [{ id: 'j1', title: 'AI Engineer', description: null, company_name: 'Acme', skills: [] }] };
    if (q.table === 'user_profiles')
      return {
        data: {
          ...{ id: 'ua', resume_text: 'Python, React and SQL', resume_embedding_v2: state.vector, flags: [] },
          ...{ current_role: 'AI Engineer', skills: ['Python', 'React', 'SQL'], is_fresher: true, auto_vault: false },
        },
      };
  });
  Object.assign(state, { db: f.db, log: f.log, rows: [], vector: null, read: [] });
  vi.stubGlobal('fetch', google.mockReset().mockImplementation(works));
  for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an account without a key', () => {
  it('causes no AI call, whatever it asks for', async () => {
    const no = { code: 'no_key' };
    for (const ask of [
      () => completeJson('s', 'u'),
      () => completeJson('s', 'u', { task: 'tailor' }),
      () => embedText('resume'),
      () => embedQueries(['Notice period']),
    ]) {
      await expect(as<unknown>(ask)).rejects.toMatchObject(no);
      // A caller that forgot whose work it is gets no key either.
      await expect((async () => ask())()).rejects.toMatchObject(no);
    }
    // An answer is kept all the same, without a vector.
    const field = { label: 'What is your notice period?', type: 'text' as const };
    expect(await rememberAnswer(state.db as never, 'ua', { field, answer: '30 days' })).toBe(true);
    expect(state.log.find((q) => q.table === 'answer_bank')!.calls[0][1]).toMatchObject({ embedding: null });
    await run();
    const form = await as(() =>
      answerForm(
        [{ name: 'why', label: 'Why do you want to work here?', type: 'textarea', required: true }],
        // Every fact not named here is empty.
        new Proxy({ skills: [], targetRoles: [], projects: [], learned: {} } as unknown as Candidate, {
          get: (c, k) => (k in c ? c[k as keyof Candidate] : ''),
        }),
        {
          job: { title: 'AI Engineer', company: 'Acme', location: null, description: '' },
          ...{ resumeText: 'Python', tailoredText: null, deadline: Date.now() + 200_000 },
        },
      ),
    );
    expect(form).toMatchObject({ aiCode: 'no_key', fields: [{ value: '', by: 'you' }] });
    expect(google).not.toHaveBeenCalled();
  });

  it('is told so by the routes, in a way the page can act on', async () => {
    const scanned = await scan(post('/api/match?stream=1'));
    expect(scanned.status).toBe(409); // useApi would send a 503 again
    expect(await scanned.json()).toEqual({ error: 'Add your free AI key in Settings to use this.', code: 'no_key' });
    const coached = await coach(post('/api/coach', { kind: 'linkedin' }));
    expect([coached.status, coached.headers.get('x-radar-key')]).toEqual([409, 'no_key']);
    expect(await coached.json()).toMatchObject({ code: 'no_key' });
    expect(google).not.toHaveBeenCalled();
  });
});

describe("an account's own keys", () => {
  it('make its vectors: a 429 on the first Gemini key moves to the next', async () => {
    state.rows = [row(1, 'groq'), row(2, 'gemini'), row(3, 'gemini')];
    google.mockImplementationOnce(async () => spent());
    expect(await as(() => embedText('resume'))).toEqual([0.1, 0.2]);
    expect(keysUsed()).toEqual(['own-gemini-2', 'own-gemini-3']);
  });

  it('are the only ones that personal work reads', async () => {
    state.rows = [row(4, 'gemini')];
    await as(() => completeJson('s', 'u'));
    await as(() => completeJson('s', 'u', { task: 'tailor' }));
    await as(() => embedQueries(['Notice period']));
    await run();
    // Also when the account's key has nothing left to give.
    google.mockImplementation(async () => spent());
    await expect(as(() => embedText('resume'))).rejects.toMatchObject({ status: 429 });
    await expect(as(() => completeJson('s', 'u', { deadline: Date.now() + 6_000 }))).rejects.toMatchObject({
      status: 429,
    });
    expect(new Set(keysUsed())).toEqual(new Set(['own-gemini-4']));
    expect(state.read.filter((name) => /_API_KEY$/.test(name))).toEqual([]);
  });

  it("nowhere else in the code is RADAR's Gemini key read", () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => /(?<!\.test)\.tsx?$/.test(f))
      .map((f) => [f.replaceAll('\\', '/'), readFileSync(join('src', f), 'utf8')]);
    const using = (name: RegExp) => files.filter(([, code]) => name.test(code)).map(([f]) => f);
    // The pool (embeddings), the chain used with byo_keys off (route, and tailor's message) and the health check (env).
    expect(using(/\bGEMINI_API_KEY\b/).sort()).toEqual([
      'lib/ai/embeddings.ts',
      'lib/ai/route.ts',
      'lib/ai/tailor.ts',
      'lib/env.ts',
    ]);
    expect(using(/GEMINI_PAID/)).toEqual([]);
  }, 30_000); // it reads every source file, which a busy disk makes slow

  it('at their limit say so in our own words', async () => {
    state.rows = [row(5, 'gemini')];
    google.mockImplementation(async () => spent());
    const failed = run();
    await expect(failed).rejects.toMatchObject({
      code: 'key_failed',
      message: 'Your Google Gemini key hit its limit. Try again later or add another key.',
    });
    google.mockImplementation(async () => json(400, { error: { message: 'Bad field, see https://ai.google.dev' } }));
    await expect(as(() => embedText('resume'))).rejects.toMatchObject({
      message: 'Google Gemini did not take the request (error 400).',
    });
  });
});

describe('matching', () => {
  it('compares meaning with a Gemini key, and keywords with any other', async () => {
    state.rows = [row(6, 'groq')];
    const words = await run();
    expect(words.vector).toMatchObject({ keywords: true, dims: 0 });
    expect(google).not.toHaveBeenCalled();
    expect(state.log.some((q) => q.rpc === 'job_similarities')).toBe(false);
    expect(words.rows.map((r) => r.job_id)).toEqual(['a', 'b']);
    expect(words.rows[0].score).toBeGreaterThanOrEqual(80);
    expect(words.rows[0].reasoning).toContain('Matched by keywords');
    // No skills listed: too little to go by for the Vault.
    expect(words.rows[1].score).toBeLessThan(80);

    state.rows = [row(6, 'groq'), row(7, 'gemini')];
    state.log.length = 0;
    const meaning = await run();
    expect(meaning.vector).toMatchObject({ keywords: false, dims: 2 });
    expect(keysUsed()).toEqual(['own-gemini-7']);
    expect(meaning.rows[0].reasoning).not.toContain('keywords');
  });

  it('uses a vector that is there already without any key', async () => {
    state.vector = '[0.1,0.2]';
    expect((await run()).vector).toMatchObject({ cached: true, keywords: false });
    expect(google).not.toHaveBeenCalled();
  });

  it('by keywords puts your role and your skills first', () => {
    const score = (jobTitle: string, jobSkills: string[]) =>
      computeMatchScore({
        ...{ userSkills: ['python', 'react', 'sql'], jobSkills, vectorSimilarity: null, isDreamCompany: false },
        ...{ companyCategory: '', userIsFresher: true, userExperienceYears: 0, jobExperience: null },
        ...{ targetRoles: ['AI Engineer'], jobTitle },
      }).score;
    const all = ['python', 'react', 'sql'];
    expect(score('AI Engineer', all)).toBeGreaterThan(score('AI Engineer', ['python', 'go', 'rust']));
    expect(score('AI Engineer', ['go'])).toBeGreaterThan(score('Account Executive', ['go']));
    expect(score('Account Executive', all)).toBeLessThan(80);
  });
});

describe("the job pool's vectors", () => {
  const cron = async () => {
    const res = await embedCron(
      new NextRequest('https://r.test/api/cron/embed', { headers: { authorization: 'Bearer cron-secret' } }),
    );
    return { status: res.status, body: await res.json() };
  };

  it('are made with the server key only, and rest after a 429 instead of failing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3_600_000);
    state.rows = [row(8, 'gemini')];
    expect(await cron()).toMatchObject({ status: 200, body: { ok: true, embedded: 1 } });
    expect(keysUsed()).toEqual(['server-gemini']);

    // The day's quota: Google names 16 hours, and RADAR asks again after 6.
    google.mockClear().mockImplementation(async () => spent('60017s'));
    const now = Date.now();
    const waitsUntil = new Date(now + 6 * 3_600_000).toISOString();
    expect(await cron()).toMatchObject({ status: 200, body: { ok: true, embedded: 0, waitsUntil } });
    expect(await cron()).toMatchObject({ status: 200, body: { embedded: 0, waitsUntil } });
    expect(google).toHaveBeenCalledTimes(1);
    // Nobody's own work waits for it.
    google.mockClear().mockImplementation(works);
    await as(() => embedText('resume'));
    expect(keysUsed()).toEqual(['own-gemini-8']);

    vi.setSystemTime(now + 6 * 3_600_000 + 1);
    expect(await cron()).toMatchObject({ body: { embedded: 1 } });
    expect(keysUsed()).toEqual(['own-gemini-8', 'server-gemini']);
  });
});
