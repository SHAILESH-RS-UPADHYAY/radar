import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ai/embeddings', () => ({
  embedText: vi.fn(),
  fetchJobVector: vi.fn(),
  activeSpace: vi.fn(async () => 'v1'),
  calibrate: (similarity: number) => similarity,
}));

import { embedText, fetchJobVector } from '@/lib/ai/embeddings';
import { SIM_CEIL, SIM_FLOOR } from '@/lib/ai/matcher';
import {
  aiEngine,
  completeJson,
  cosine,
  parseJsonReply,
  planTailoring,
  tailorInput,
  projectScore,
  resumeToText,
  TailorError,
  type TailoredResume,
} from './tailor';
import { engines } from './route';

const r: TailoredResume = {
  name: 'Asha Rao',
  headline: 'AI Engineer',
  contact: ['asha@example.com'],
  summary: 'Builds RAG systems.',
  skills: [{ group: 'AI', items: ['Python', 'RAG'] }],
  experience: [{ title: 'ML Engineer', company: 'Acme', location: '', dates: '2025', bullets: ['Shipped search.'] }],
  projects: [],
  education: [],
  extras: [{ heading: 'Awards', items: [] }],
};

describe('resumeToText', () => {
  it('renders filled sections and skips empty ones', () => {
    const text = resumeToText(r);
    expect(text).toContain('SKILLS\nAI: Python, RAG');
    expect(text).toContain('ML Engineer | Acme | 2025\n- Shipped search.');
    expect(text).not.toContain('PROJECTS');
    expect(text).not.toContain('AWARDS');
  });
});

describe('cosine', () => {
  it('measures direction, not length', () => {
    expect(cosine([1, 0], [2, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 3])).toBeCloseTo(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });
});

describe('projectScore', () => {
  afterEach(() => vi.resetAllMocks());
  const base = {
    currentScore: 64,
    originalText: 'original resume',
    tailoredText: 'tailored resume',
    profile: {
      skills: ['python'],
      resume_text: '',
      current_role: null,
      location: null,
      is_fresher: false,
      experience_years: 1,
    },
    job: {
      title: 'AI Engineer',
      skills: ['python', 'go', 'rust'],
      experience_required: null,
      location: null,
      work_type: null,
    },
    jobId: 'job-1',
    isDreamCompany: false,
    companyCategory: 'MNC',
  };

  it('applies only the measured improvement to the current score', async () => {
    vi.mocked(fetchJobVector).mockResolvedValue([1, 0]);
    // Original sits at the similarity floor, tailored at the ceiling: +60 meaning points x 0.6.
    const at = (c: number) => [c, Math.sqrt(1 - c ** 2)];
    vi.mocked(embedText).mockImplementation(async (t: string) =>
      t === 'tailored resume' ? at(SIM_CEIL) : at(SIM_FLOOR),
    );
    expect(await projectScore(base)).toBe(100);
    expect(await projectScore({ ...base, currentScore: 20 })).toBe(80);
  });

  it('returns null when the job has no vector to compare against', async () => {
    vi.mocked(fetchJobVector).mockResolvedValue(null);
    expect(await projectScore(base)).toBeNull();
    expect(embedText).not.toHaveBeenCalled();
  });
});

describe('AI providers (Anthropic · Gemini · Grok)', () => {
  const output = {
    project_order: [],
    swaps: [{ id: 'E1.1', from: 'search', to: 'retrieval' }],
    gaps: [{ requirement: 'Kubernetes', advice: 'Add it only if you have used it.' }],
    cover_note: 'I build retrieval systems.',
  };
  const profile = {
    skills: ['python'],
    resume_text: 'x',
    current_role: null,
    location: null,
    is_fresher: false,
    experience_years: 2,
  };
  const job = {
    title: 'AI Engineer',
    company: 'Northwind',
    description: 'RAG',
    skills: ['python'],
    experience_required: null,
    location: null,
    work_type: null,
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const gemini = (text: string, finishReason = 'STOP') => ({
    candidates: [{ finishReason, content: { parts: [{ text }] } }],
  });
  const grok = (content: string) => ({ choices: [{ finish_reason: 'stop', message: { content } }] });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('orders providers: AI_PROVIDER first, then any other with a key', () => {
    const order = () => engines().map((e) => e.provider);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('XAI_API_KEY', 'x');
    vi.stubEnv('AI_PROVIDER', 'grok');
    expect(order()).toEqual(['xai', 'gemini']);
    vi.stubEnv('AI_PROVIDER', '');
    expect(order()).toEqual(['gemini', 'xai']);
    expect(aiEngine()).toMatchObject({ provider: 'gemini', model: 'gemini-3.8-flash' });
    vi.stubEnv('GROQ_API_KEY', 'q');
    expect(order()).toEqual(['gemini', 'groq', 'xai']);
  });

  it('reads fenced or wrapped JSON and turns anything else into a retryable error', () => {
    expect(parseJsonReply('```json\n' + JSON.stringify(output) + '\n```')).toEqual(output);
    expect(parseJsonReply('Here you go: ' + JSON.stringify(output) + ' Good luck!')).toEqual(output);
    // Real line breaks and tabs inside a string, which JSON forbids and models type all the same.
    expect(parseJsonReply('{"letter":"Hello,\n\n\tI said \\"yes\\".\\nBye",\n "n": 1}')).toEqual({
      letter: 'Hello,\n\n\tI said "yes".\nBye',
      n: 1,
    });
    expect(() => parseJsonReply('not json')).toThrow(TailorError);
  });

  it('asks once more when a reply misses the plan schema', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', '');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('AI_PROVIDER', '');
    const fetchMock = vi
      .fn<(url: RequestInfo | URL) => Promise<Response>>()
      .mockResolvedValueOnce(reply(200, gemini(JSON.stringify({ swaps: 'not a list' }))))
      .mockResolvedValueOnce(reply(200, gemini(JSON.stringify(output))));
    vi.stubGlobal('fetch', fetchMock);
    const { plan } = await planTailoring(tailorInput(r, profile, job));
    expect(plan.swaps[0].to).toBe('retrieval');
    expect(plan.bullet_order).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('tailors with Gemini, and falls back to Grok when Gemini is rate limited', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('XAI_API_KEY', 'x');
    vi.stubEnv('AI_PROVIDER', 'gemini');
    vi.stubEnv('GEMINI_MODEL', 'gemini-3.1-pro-preview');
    const fetchMock = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async () =>
      reply(200, gemini(JSON.stringify(output))),
    );
    vi.stubGlobal('fetch', fetchMock);
    const first = await planTailoring(tailorInput(r, profile, job));
    expect(first.model).toBe('gemini:gemini-3.1-pro-preview');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/models/gemini-3.1-pro-preview:generateContent');

    // A chosen model that is gone, the newest stable Flash writes instead.
    fetchMock.mockImplementation(async (url: RequestInfo | URL) =>
      String(url).includes('gemini-3.1-pro-preview')
        ? reply(404, { error: { message: 'model not found' } })
        : reply(200, gemini(JSON.stringify(output))),
    );
    expect((await planTailoring(tailorInput(r, profile, job))).model).toBe('gemini:gemini-3.8-flash');

    fetchMock.mockImplementation(async (url: RequestInfo | URL) =>
      String(url).includes('googleapis')
        ? reply(429, { error: { message: 'quota' } })
        : reply(200, grok(JSON.stringify(output))),
    );
    const second = await planTailoring(tailorInput(r, profile, job));
    expect(second.model).toBe('xai:grok-4.7');
    expect(second.plan.gaps[0].requirement).toBe('Kubernetes');
  });

  it('stops at a refusal, and explains a missing configuration', async () => {
    // Later than any rest an earlier test gave a model or a provider.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 1_800_000);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('XAI_API_KEY', 'x');
    vi.stubEnv('AI_PROVIDER', 'gemini');
    const fetchMock = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async () =>
      reply(200, gemini('', 'SAFETY')),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(planTailoring(tailorInput(r, profile, job))).rejects.toMatchObject({ status: 422 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', '');
    await expect(planTailoring(tailorInput(r, profile, job))).rejects.toMatchObject({ status: 503 });
  });

  it('falls back to Groq when every Gemini model is rate limited', async () => {
    // Later than any rest an earlier test gave a model.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3_600_000);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', '');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('GROQ_API_KEY', 'q');
    vi.stubEnv('AI_PROVIDER', '');
    const fetchMock = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async (url) =>
      String(url).includes('googleapis')
        ? reply(429, { error: { message: 'quota' } })
        : reply(200, grok(JSON.stringify(output))),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await planTailoring(tailorInput(r, profile, job));
    expect(result.model).toBe('groq:openai/gpt-oss-120b');
    const urls = fetchMock.mock.calls.slice(0, 6).map((c) => String(c[0]));
    // Flash, the next-best writers, then each Flash-Lite (its own free quota), then Groq.
    expect(urls.filter((u) => u.includes('googleapis')).map((u) => u.split('/models/')[1].split(':')[0])).toEqual([
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]);
    expect(urls.at(-1)).toBe('https://api.groq.com/openai/v1/chat/completions');
  });

  it('rests a busy Gemini model, and waits a round when every model is busy', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 7_200_000);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('AI_PROVIDER', '');
    const busy = () => reply(503, { error: { message: 'This model is currently experiencing high demand.' } });
    const fetchMock = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async (url) =>
      String(url).includes('gemini-3.1-flash-lite') ? reply(200, gemini('{"ok":true}')) : busy(),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect((await completeJson('s', 'u')).model).toBe('gemini:gemini-3.1-flash-lite');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    // The busy models rest for five minutes, so the next call goes straight to the one that answered.
    fetchMock.mockClear();
    await completeJson('s', 'u');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Every model busy: one more round after a short wait.
    vi.setSystemTime(Date.now() + 360_000);
    let calls = 0;
    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => (++calls > 5 ? reply(200, gemini('{"ok":true}')) : busy()));
    expect((await completeJson('s', 'u')).model).toBe('gemini:gemini-3.8-flash');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
  it('starts the next Gemini model when one hangs and there is no other key', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 14_400_000);
    for (const k of ['ANTHROPIC_API_KEY', 'XAI_API_KEY', 'GROQ_API_KEY', 'GEMINI_MODEL', 'AI_PROVIDER'])
      vi.stubEnv(k, '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    let hung: AbortSignal | undefined;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).includes('gemini-3.8-flash')) return reply(200, gemini('{"ok":true}'));
      hung = init?.signal ?? undefined;
      return new Promise<Response>((_, fail) => hung?.addEventListener('abort', () => fail(new Error('aborted'))));
    });
    vi.stubGlobal('fetch', fetchMock);
    const answer = completeJson('s', 'u');
    await vi.advanceTimersByTimeAsync(44_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await answer).model).toBe('gemini:gemini-4-hydrogen');
    expect(hung?.aborted).toBe(true);
    // The silent one rests: the next call does not wait for it again.
    expect((await completeJson('s', 'u')).model).toBe('gemini:gemini-4-hydrogen');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('starts the next provider when one hangs, and cancels the slower call', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 10_800_000);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', '');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('GROQ_API_KEY', 'q');
    vi.stubEnv('AI_PROVIDER', '');
    let hung: AbortSignal | undefined;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).includes('googleapis')) return reply(200, grok('{"ok":true}'));
      hung = init?.signal ?? undefined;
      return new Promise<Response>((_, fail) => hung?.addEventListener('abort', () => fail(new Error('aborted'))));
    });
    vi.stubGlobal('fetch', fetchMock);
    const answer = completeJson('s', 'u');
    await vi.advanceTimersByTimeAsync(19_000);
    expect(fetchMock).toHaveBeenCalledTimes(1); // Gemini alone, still within its time
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await answer).model).toBe('groq:openai/gpt-oss-120b');
    expect(hung?.aborted).toBe(true);
  });

  it('puts a provider that rate limited last for a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 14_400_000);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', 'x');
    vi.stubEnv('GROQ_API_KEY', 'q');
    vi.stubEnv('AI_PROVIDER', 'groq');
    const fetchMock = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async (url) =>
      String(url).includes('groq') ? reply(429, { error: { message: 'rate limit' } }) : reply(200, grok('{"ok":true}')),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect((await completeJson('s', 'u')).model).toBe('xai:grok-4.7');
    fetchMock.mockClear();
    await completeJson('s', 'u');
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.x.ai'); // Groq waits its turn
    vi.setSystemTime(Date.now() + 61_000);
    fetchMock.mockClear();
    await completeJson('s', 'u');
    expect(String(fetchMock.mock.calls[0][0])).toContain('groq'); // rested: first again
  });
});
