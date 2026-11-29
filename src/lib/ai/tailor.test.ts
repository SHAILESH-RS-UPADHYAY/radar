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
  sameShape,
  aiEngine,
  aiProviders,
  cosine,
  parseTailored,
  projectScore,
  resumeToText,
  tailorResume,
  TailorError,
  type TailoredResume,
} from './tailor';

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
    resume: { ...r },
    gaps: [{ requirement: 'Kubernetes', advice: 'Add it only if you have used it.' }],
    changes: ['Led with the RAG project.'],
    cover_note: 'I build retrieval systems.',
    cover_letter: 'Dear Northwind team, I build retrieval systems.',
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
  });

  it('orders providers: AI_PROVIDER first, then any other with a key', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('XAI_API_KEY', 'x');
    vi.stubEnv('AI_PROVIDER', 'grok');
    expect(aiProviders()).toEqual(['grok', 'gemini']);
    vi.stubEnv('AI_PROVIDER', '');
    expect(aiProviders()).toEqual(['gemini', 'grok']);
    expect(aiEngine()).toMatchObject({ provider: 'gemini', model: 'gemini-3.8-flash' });
    vi.stubEnv('GROQ_API_KEY', 'q');
    expect(aiProviders()).toEqual(['gemini', 'groq', 'grok']);
  });

  it('reads fenced or bare JSON and rejects replies that miss the schema', () => {
    expect(parseTailored('```json\n' + JSON.stringify(output) + '\n```').cover_note).toBe('I build retrieval systems.');
    expect(() => parseTailored('not json')).toThrow(TailorError);
    expect(parseTailored('Here you go: ' + JSON.stringify(output) + ' Good luck!').cover_note).toBe(
      'I build retrieval systems.',
    );
    expect(() => parseTailored(JSON.stringify({ resume: {} }))).toThrow(TailorError);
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
    const first = await tailorResume('resume', profile, job);
    expect(first.model).toBe('gemini:gemini-3.1-pro-preview');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/models/gemini-3.1-pro-preview:generateContent');

    // A chosen model that is gone, the newest stable Flash writes instead.
    fetchMock.mockImplementation(async (url: RequestInfo | URL) =>
      String(url).includes('gemini-3.1-pro-preview')
        ? reply(404, { error: { message: 'model not found' } })
        : reply(200, gemini(JSON.stringify(output))),
    );
    expect((await tailorResume('resume', profile, job)).model).toBe('gemini:gemini-3.8-flash');

    fetchMock.mockImplementation(async (url: RequestInfo | URL) =>
      String(url).includes('googleapis')
        ? reply(429, { error: { message: 'quota' } })
        : reply(200, grok(JSON.stringify(output))),
    );
    const second = await tailorResume('resume', profile, job);
    expect(second.model).toBe('grok:grok-4.7');
    expect(second.output.gaps[0].requirement).toBe('Kubernetes');
  });

  it('stops at a refusal, and explains a missing configuration', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'g');
    vi.stubEnv('XAI_API_KEY', 'x');
    vi.stubEnv('AI_PROVIDER', 'gemini');
    const fetchMock = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async () =>
      reply(200, gemini('', 'SAFETY')),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(tailorResume('resume', profile, job)).rejects.toMatchObject({ status: 422 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('XAI_API_KEY', '');
    await expect(tailorResume('resume', profile, job)).rejects.toMatchObject({ status: 503 });
  });

  it('falls back to Groq when every Gemini model is rate limited', async () => {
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
    const result = await tailorResume('resume', profile, job);
    expect(result.model).toBe('groq:openai/gpt-oss-120b');
    // The draft only; the reviewer's calls come after it.
    const urls = fetchMock.mock.calls.slice(0, 3).map((c) => String(c[0]));
    // Flash, then Flash-Lite (its own free quota), then Groq.
    expect(urls.filter((u) => u.includes('googleapis')).map((u) => u.split('/models/')[1].split(':')[0])).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
    expect(urls.at(-1)).toBe('https://api.groq.com/openai/v1/chat/completions');
  });
});

describe('sameShape', () => {
  const base = {
    name: 'A',
    headline: '',
    contact: [],
    summary: '',
    skills: [{ group: 'Languages', items: ['Python'] }],
    experience: [{ title: 'Dev', company: 'X', location: '', dates: '2024', bullets: ['built a', 'built b'] }],
    projects: [],
    education: [],
    extras: [],
  };
  it('a keyword swap keeps the shape; a cut bullet or a reorder does not', () => {
    const swapped = { ...base, experience: [{ ...base.experience[0], bullets: ['built REST APIs', 'built b'] }] };
    expect(sameShape(base, swapped)).toBe(true);
    expect(sameShape(base, { ...base, experience: [{ ...base.experience[0], bullets: ['built a'] }] })).toBe(false);
    expect(sameShape(base, { ...base, skills: [{ group: 'AI', items: [] }] })).toBe(false);
  });
});
