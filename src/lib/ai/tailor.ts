// ============================
// RADAR — OVERCLOCK: honest resume tailoring
// ============================
// The model never writes the resume. It reads the master resume (word for word, see resume/master.ts) and the
// posting and returns a plan: which projects, bullets and skills go first, and a few words to say in the posting's
// terms. applyPlan carries the plan out with a fact check, so a free model is enough and the page keeps its look.
// Any of four providers can plan — Google Gemini, Groq, Anthropic or xAI Grok — chosen with AI_PROVIDER; every
// other provider with a key set is a fallback when the first is down or rate limited. Gemini Flash and Groq have
// free tiers, so they come first when AI_PROVIDER is not set.

import Anthropic from '@anthropic-ai/sdk';
import type { Portfolio } from '@/types';
import { z } from 'zod';
import { calibrate, embedText, fetchJobVector } from '@/lib/ai/embeddings';
import { computeMatchScore } from '@/lib/ai/matcher';
import { readEnv } from '@/lib/env';
import { matchInput, profileSkills, type ScoringJob, type ScoringProfile } from '@/lib/pipeline/match';
import { extractSkills } from '@/lib/scraper/utils';
import { guardPosting } from '@/lib/vault/posting-guard';
import { numbered, resumeToText } from '@/lib/resume/master';
import { currentAccount, keyFor, preferClaude, switchToPaidGemini } from './route';
import { takeUsage } from '@/lib/usage';
import { createServerClient } from '@/lib/supabase/client';

export { resumeToText };

export type AiProvider = 'groq' | 'gemini' | 'anthropic' | 'grok';
const PROVIDERS: AiProvider[] = ['gemini', 'groq', 'anthropic', 'grok'];
const KEY: Record<AiProvider, string> = {
  groq: 'GROQ_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  grok: 'XAI_API_KEY',
};
const NAME: Record<AiProvider, string> = { groq: 'Groq', gemini: 'Gemini', anthropic: 'Anthropic', grok: 'Grok' };
/**
 * Override with GROQ_MODEL / GEMINI_MODEL / ANTHROPIC_MODEL / XAI_MODEL. Gemini defaults to Flash, not Pro:
 * HUMANIZE makes up to 8 calls per form, and Pro billed every one of them.
 */
const MODEL: Record<AiProvider, () => string> = {
  groq: () => readEnv('GROQ_MODEL') || 'openai/gpt-oss-120b',
  gemini: () => readEnv('GEMINI_MODEL') || 'gemini-3.8-flash',
  anthropic: () => readEnv('ANTHROPIC_MODEL') || 'claude-opus-5',
  grok: () => readEnv('XAI_MODEL') || 'grok-4.7',
};
// Groq and xAI speak the OpenAI chat API.
const CHAT_URL = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  grok: 'https://api.x.ai/v1/chat/completions',
} as const;
const TIMEOUT_MS = 170_000;

/** Providers to try, in order: AI_PROVIDER first, then every other one whose key is set. */
export function aiProviders(): AiProvider[] {
  const preferred = readEnv('AI_PROVIDER')?.toLowerCase() as AiProvider | undefined;
  const order =
    preferred && PROVIDERS.includes(preferred) ? [preferred, ...PROVIDERS.filter((p) => p !== preferred)] : PROVIDERS;
  const usable = order.filter((p) => keyFor(p));
  return preferClaude() ? ['anthropic', ...usable.filter((p) => p !== 'anthropic')] : usable;
}

/** The provider and model that will write the next tailoring, for the UI; null when no key is set. */
export function aiEngine(): { provider: AiProvider; name: string; model: string } | null {
  const p = aiProviders()[0];
  return p ? { provider: p, name: NAME[p], model: MODEL[p]() } : null;
}

// A link shown beside a job or project ("Live app", "Code").
const Link = z.object({ label: z.string(), url: z.string() });

export const Resume = z.object({
  name: z.string(),
  headline: z.string(),
  contact: z.array(z.string()),
  summary: z.string(),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      location: z.string(),
      dates: z.string(),
      bullets: z.array(z.string()),
      blurb: z.string().optional(),
      links: z.array(Link).optional(),
    }),
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      stack: z.string(),
      link: z.string(),
      bullets: z.array(z.string()),
      blurb: z.string().optional(),
      links: z.array(Link).optional(),
    }),
  ),
  education: z.array(z.object({ degree: z.string(), school: z.string(), dates: z.string(), details: z.string() })),
  extras: z.array(z.object({ heading: z.string(), items: z.array(z.string()) })),
});

const Edit = z.object({ where: z.string(), from: z.string(), to: z.string(), text: z.string(), at: z.number() });
const Skip = z.object({ where: z.string(), from: z.string(), to: z.string(), why: z.string() });

/** A stored tailoring. edits, moves and skipped come from applyPlan (tailorings before it have only changes). */
export const TailorOutput = z.object({
  resume: Resume,
  gaps: z.array(z.object({ requirement: z.string(), advice: z.string() })),
  changes: z.array(z.string()),
  edits: z.array(Edit).optional(),
  moves: z.array(z.string()).optional(),
  skipped: z.array(Skip).optional(),
  cover_note: z.string(),
  cover_letter: z.string(),
});
export type TailoredResume = z.infer<typeof Resume>;
export type TailorOutput = z.infer<typeof TailorOutput>;

/** What the model returns for one posting: an order and a few word swaps, never resume text. */
export const PlanOutput = z.object({
  project_order: z.array(z.number().int()).default([]),
  bullet_order: z.array(z.object({ entry: z.string(), order: z.array(z.number().int()) })).default([]),
  skill_order: z.array(z.object({ group: z.string(), items: z.array(z.string()) })).default([]),
  swaps: z.array(z.object({ id: z.string(), from: z.string(), to: z.string() })).default([]),
  gaps: z.array(z.object({ requirement: z.string(), advice: z.string() })).default([]),
  cover_note: z.string().default(''),
  cover_letter: z.string().default(''),
});
export type PlanOutput = z.infer<typeof PlanOutput>;

const PLAN = `You tailor a real person's resume to one job posting. You never write resume text: you decide what goes first and, now and then, swap a few words for the posting's own term. Code checks every swap and drops any that adds a fact.

The resume comes as numbered parts: H headline, S summary, K1.. skill groups (items split by |), E1.. jobs with bullets E1.1, E1.2.., P1.. projects with bullets P1.1...

Return:
- project_order: every project number, the most relevant to this posting first.
- bullet_order: for a job or project whose bullets should change order, {"entry": "E1", "order": [every bullet number, most relevant first]}. Leave out entries that stay as they are.
- skill_order: for a skill group whose items should change order, {"group": "K1", "items": [every item, copied exactly, most relevant first]}. You may add an item only when the summary, a bullet, a project's stack or the education already names it.
- swaps: {"id": "E1.2", "from": "...", "to": "..."}. from is copied character for character from that part, a few words at most; to says the same thing in the posting's words, for example "REST services" to "REST APIs" or "LLM agents" to "AI agents". Swap only when the posting uses that term for what the resume describes, and only to bring in one of the posting's skills or tools, in the posting's words, that the line lacks; a plain word like "built" or "scheduled" stays as it is. Every new word in to must appear in the posting. Never add a number, a tool, a company, a title or a claim, and never drop a tool the line names. Leave alone any clause that has a number in it and any text between ** markers. Keep the length about the same and the sentence grammatical: the page is full. Zero to six swaps; none is fine.
- gaps: what the posting asks for that the resume does not show, each {"requirement", "advice"} with one honest line of advice.
- cover_note: two or three sentences the candidate can paste into a "why this role" field, using only resume facts.
- cover_letter: 180 to 260 words in three short paragraphs (why this company and role, the two strongest matching proofs from the resume, a plain close). No "Dear Hiring Manager" cliches, no flattery, no facts outside the resume.
Plain text only: no markdown, no emojis.`;

const STRUCTURE = `Copy this resume into JSON exactly as written. Do not fix, shorten, merge, reorder or reword anything: every line, bullet and skill keeps its exact words and characters. Split each skill group's list at the commas between items (commas inside brackets stay). Use an empty string or empty list where the resume has nothing. Plain text only: no markdown.`;

// Providers without schema-enforced output get the schema in the instructions; zod checks the reply either way.
const schemaRule = (schema: z.ZodType) =>
  '\n\nReply with a single JSON object and nothing else (no prose, no code fences). It must match this JSON Schema:\n' +
  JSON.stringify(z.toJSONSchema(schema));

export class TailorError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export interface TailorJob extends ScoringJob {
  description: string | null;
  company: string;
}

/** A model's JSON reply without the ```json fence some models wrap it in. */
export const unfence = (text: string) => {
  const bare = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  // Some replies wrap the object in a sentence ("Here is the JSON: {…}. Good luck!").
  const start = bare.indexOf('{');
  const end = bare.lastIndexOf('}');
  return start >= 0 && end > start ? bare.slice(start, end + 1) : bare;
};

/** A model's JSON reply as a value; unreadable JSON becomes a 502 the caller can retry. */
export function parseJsonReply(text: string): unknown {
  try {
    return JSON.parse(unfence(text));
  } catch {
    throw new TailorError('The AI returned an unreadable answer. Try again.', 502);
  }
}

/** HTTP status from a provider's REST API → a TailorError that says what to fix. */
function httpError(provider: AiProvider, status: number, detail: string): TailorError {
  const who = NAME[provider];
  if (status === 401 || status === 403 || (status === 400 && /api[ _-]?key/i.test(detail)))
    return new TailorError(`${who} rejected ${KEY[provider]}. Check the key on the server.`, 503);
  if (status === 429) return new TailorError(`${who} is rate limited. Try again shortly.`, 429);
  return new TailorError(`${who} error (${status})${detail ? ': ' + detail.slice(0, 200) : ''}`, 502);
}

async function post(
  provider: AiProvider,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeout = TIMEOUT_MS,
  cancel?: AbortSignal,
) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: cancel ? AbortSignal.any([AbortSignal.timeout(timeout), cancel]) : AbortSignal.timeout(timeout),
    });
  } catch {
    throw new TailorError(`Could not reach ${NAME[provider]}. Try again.`, 502);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const error = data.error as { message?: string } | string | undefined;
    throw httpError(provider, res.status, typeof error === 'string' ? error : error?.message || '');
  }
  return data;
}

// When the chosen Gemini model is retired, rate limited, busy or cut short, the next one writes: free-tier limits and
// Google's "high demand" spells are per model. On 2026-12-08, 3.8 Flash was 503 for hours, 3.5 Flash-Lite took ~27 s
// and 3.1 Flash-Lite answered in ~1 s.
// When Flash is busy, the next-best writers first (Flash-Lite answers but writes flat essays), then the Lites.
// gemini-4-hydrogen is a preview name: if Google retires it, it 404s, rests a minute and the rest carry on.
const GEMINI_FALLBACKS = [
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];
/**
 * A model that just said it is busy or out of quota rests this long (per server instance), so calls skip it; a
 * provider that rate limited goes last for as long.
 */
const REST_MS = 60_000;
const resting = new Map<string, number>();
const geminiModels = () => {
  const all = [...new Set([MODEL.gemini(), ...GEMINI_FALLBACKS])];
  const awake = all.filter((m) => (resting.get(m) ?? 0) <= Date.now());
  return awake.length ? awake : all;
};
/** Waits between rounds when every provider is busy. */
const BACKOFF_MS = [2_000, 6_000, 15_000, 20_000];
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** One OpenAI-style chat reply (Groq, xAI) in JSON mode. */
async function chatJson(
  provider: keyof typeof CHAT_URL,
  system: string,
  user: string,
  timeout?: number,
  cancel?: AbortSignal,
) {
  const data = (await post(
    provider,
    CHAT_URL[provider],
    { authorization: 'Bearer ' + keyFor(provider) },
    {
      model: MODEL[provider](),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
    },
    timeout,
    cancel,
  )) as { choices?: { finish_reason?: string; message?: { content?: string } }[] };
  const choice = data.choices?.[0];
  if (choice?.finish_reason === 'content_filter') throw new TailorError('The AI declined to write this.', 422);
  if (choice?.finish_reason === 'length') throw new TailorError('The AI reply came back incomplete.', 502);
  return choice?.message?.content || '';
}

/** One Gemini JSON reply as text (refusals, cut-offs and HTTP errors become TailorErrors). */
async function geminiText(
  model: string,
  system: string,
  user: string,
  timeout?: number,
  cancel?: AbortSignal,
): Promise<string> {
  const data = (await post(
    'gemini',
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': keyFor('gemini')! },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      // Thinking tokens count toward the output limit, so leave the reasoning room on top of the resume.
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 32768 },
    },
    timeout,
    cancel,
  )) as {
    promptFeedback?: { blockReason?: string };
    candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  };
  const candidate = data.candidates?.[0];
  if (data.promptFeedback?.blockReason || candidate?.finishReason === 'SAFETY')
    throw new TailorError('The AI declined to tailor this resume.', 422);
  if (candidate?.finishReason === 'MAX_TOKENS') throw new TailorError('The AI reply came back incomplete.', 502);
  return (candidate?.content?.parts || []).map((p) => p.text || '').join('');
}

/** One reply from one provider; for Gemini, each model that is not resting gets one try. `cancel` stops it. */
async function replyFrom(provider: AiProvider, system: string, user: string, deadline: number, cancel?: AbortSignal) {
  const left = () => Math.min(TIMEOUT_MS, deadline - Date.now());
  if (provider === 'gemini') {
    let last: TailorError | null = null;
    for (const model of geminiModels()) {
      if (left() < 5_000) break;
      try {
        return { text: await geminiText(model, system, user, left(), cancel), model: 'gemini:' + model };
      } catch (err) {
        // Cancelled because another provider answered first: the model did nothing wrong.
        if (cancel?.aborted || !(err instanceof TailorError) || err.status === 422 || err.status === 503) throw err;
        last = err;
        resting.set(model, Date.now() + REST_MS);
      }
    }
    // The admin's free Gemini quota is spent: the paid key gets one more pass over the models.
    if (last?.status === 429 && switchToPaidGemini()) return replyFrom(provider, system, user, deadline, cancel);
    throw last ?? new TailorError('Gemini is busy. Try again shortly.', 502);
  }
  if (provider === 'grok' || provider === 'groq')
    return { text: await chatJson(provider, system, user, left(), cancel), model: provider + ':' + MODEL[provider]() };
  const client = new Anthropic({ apiKey: keyFor('anthropic')! });
  const response = await client.messages
    .create(
      {
        model: MODEL.anthropic(),
        max_tokens: 8000,
        system: system + '\n\nReply with a single JSON object and nothing else.',
        messages: [{ role: 'user', content: user }],
      },
      { signal: cancel },
    )
    .catch((err) => {
      if (err instanceof Anthropic.APIError && typeof err.status === 'number')
        throw httpError('anthropic', err.status, err.message);
      throw new TailorError('Could not reach Anthropic. Try again.', 502);
    });
  const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return { text, model: 'anthropic:' + (response.model || MODEL.anthropic()) };
}

/** A call still running after this long gets company: the next provider starts too, and the first reply wins. */
const HEDGE_MS = 20_000;
type Reply = { text: string; model: string };
type Round = { reply?: Reply; last?: TailorError; busy: boolean };

/**
 * One round over the providers, in order. Each starts once every call before it has failed or run HEDGE_MS without
 * a reply, so a model that hangs no longer holds a form for minutes. The first reply wins and the rest are cancelled;
 * a refusal ends the round.
 */
function firstReply(providers: AiProvider[], system: string, user: string, deadline: number): Promise<Round> {
  return new Promise((done) => {
    const stop = new AbortController();
    const live = new Set<{ overdue: boolean }>();
    let next = 0;
    let busy = false;
    let last: TailorError | undefined;
    let settled = false;
    const settle = (round: Round) => {
      if (settled) return;
      settled = true;
      stop.abort();
      done(round);
    };
    const launch = () => {
      if (settled) return;
      if (next >= providers.length) {
        if (!live.size) settle({ last, busy });
        return;
      }
      const provider = providers[next++];
      const call = { overdue: false };
      live.add(call);
      const hedge = setTimeout(() => {
        call.overdue = true;
        launch();
      }, HEDGE_MS);
      replyFrom(provider, system, user, deadline, stop.signal).then(
        (reply) => {
          clearTimeout(hedge);
          live.delete(call);
          settle({ reply, busy });
        },
        (err) => {
          clearTimeout(hedge);
          live.delete(call);
          if (settled) return;
          last = err instanceof TailorError ? err : new TailorError('AI error: ' + (err as Error).message, 502);
          if (last.status === 422) return settle({ last, busy: false });
          if (last.status === 429) resting.set(provider, Date.now() + REST_MS);
          busy ||= last.status === 502 || last.status === 429;
          console.warn('[AI]', provider, 'failed:', last.message, next < providers.length ? '→ next provider' : '');
          if ([...live].every((c) => c.overdue)) launch();
        },
      );
    };
    launch();
  });
}

/**
 * One JSON reply for any prompt from the configured AI: AI_PROVIDER first, then the others, like tailoring.
 * The caller checks the JSON. Used for application-form answers. When every provider is busy or rate limited, it
 * waits and goes round again until `deadline` (epoch ms); a refusal or a rejected key is not retried.
 */
export async function completeJson(
  system: string,
  user: string,
  opts: { deadline?: number } = {},
): Promise<{ text: string; model: string }> {
  const deadline = opts.deadline ?? Date.now() + TIMEOUT_MS;
  const providers = aiProviders();
  if (!providers.length)
    throw new TailorError(
      currentAccount() && !currentAccount()!.admin
        ? 'Add your Gemini key in Settings > AI keys to use AI.'
        : 'AI is not configured. Set GROQ_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY or XAI_API_KEY on the server.',
      503,
    );
  const who = currentAccount();
  if (who) void takeUsage(createServerClient(), who.userId, 'ai_call').catch(() => {});
  for (let round = 0; ; round++) {
    // A provider that just rate limited goes last (sort is stable, so the order otherwise holds).
    const benched = (p: AiProvider) => Number((resting.get(p) ?? 0) > Date.now());
    const { reply, last, busy } = await firstReply(
      [...providers].sort((a, b) => benched(a) - benched(b)),
      system,
      user,
      deadline,
    );
    if (reply) return reply;
    const wait = BACKOFF_MS[Math.min(round, BACKOFF_MS.length - 1)];
    if (last!.status === 422 || !busy || Date.now() + wait + 5_000 > deadline) throw last!;
    console.warn(`[AI] every model is busy → again in ${wait / 1000} s`);
    await sleep(wait);
  }
}

/**
 * One checked JSON reply from the configured AI (AI_PROVIDER first, then the others). A reply that misses the schema
 * gets one more try: it is a bad roll, not a broken model.
 */
async function askJson<T extends z.ZodType>(system: string, schema: T, user: string) {
  const rule = system + schemaRule(schema);
  for (let attempt = 0; ; attempt++) {
    const { text, model } = await completeJson(rule, user);
    const parsed = schema.safeParse(parseJsonReply(text));
    if (parsed.success) return { value: parsed.data as z.infer<T>, model };
    console.warn('[OVERCLOCK]', model, 'reply missed the schema', attempt ? '' : '→ once more');
    if (attempt) throw new TailorError('The AI returned an incomplete answer. Try again.', 502);
  }
}

/**
 * The model's plan for one posting: what goes first and which few words to swap. Throws TailorError with an HTTP
 * status for the route to return. `model` ("gemini:gemini-3.8-flash") is stored with the result.
 */
export async function planTailoring(
  master: TailoredResume,
  profile: ScoringProfile,
  job: TailorJob,
  portfolio?: Portfolio | null,
): Promise<{ plan: PlanOutput; model: string }> {
  const posting = [
    'JOB: ' + job.title + ' at ' + job.company,
    job.location ? 'LOCATION: ' + job.location : '',
    job.skills?.length ? 'LISTED SKILLS: ' + job.skills.join(', ') : '',
    'DESCRIPTION:\n' + (guardPosting(job.description).text || '(no description provided)'),
  ]
    .filter(Boolean)
    .join('\n');
  const candidate = [
    profile.current_role ? 'TARGET ROLES: ' + profile.current_role : '',
    'EXPERIENCE: ' + (profile.is_fresher ? 'fresher / intern' : (profile.experience_years ?? 0) + ' years'),
    profile.skills?.length ? 'CONFIRMED SKILLS: ' + profile.skills.join(', ') : '',
    ...(['portfolio', 'github', 'linkedin', 'website'] as const)
      .filter((k) => portfolio?.[k])
      .map((k) => k.toUpperCase() + ': ' + portfolio![k]),
  ]
    .filter(Boolean)
    .join('\n');
  const user = `<posting>\n${posting}\n</posting>\n\n<profile>\n${candidate}\n</profile>\n\n<resume>\n${numbered(master)}\n</resume>`;
  const { value, model } = await askJson(PLAN, PlanOutput, user);
  return { plan: value, model };
}

/** A resume's text as master data, for users who have no master yet. The caller checks it word for word. */
export async function structureResume(text: string): Promise<TailoredResume> {
  return (await askJson(STRUCTURE, Resume, '<resume>\n' + text + '\n</resume>')).value;
}

/**
 * ATS check: which of the posting's skills an applicant-tracking system finds in the resume text. Counted on the
 * same skill dictionary as the scorer, so a keyword only counts when it is really there, never stuffed.
 */
export function atsCoverage(resumeText: string, wanted: string[]): { pct: number; found: string[]; missing: string[] } {
  const have = new Set(extractSkills(resumeText).map((s) => s.toLowerCase()));
  const asks = [...new Set(wanted.map((s) => s.toLowerCase()))];
  const found = asks.filter((s) => have.has(s));
  return {
    pct: asks.length ? Math.round((found.length / asks.length) * 100) : 100,
    found,
    missing: asks.filter((s) => !have.has(s)),
  };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Projected score for the tailored resume. The original and tailored texts are measured the same way
 * against the job's vector, and only the difference is applied to the job's current score, so the
 * projection never mixes two scoring methods. Returns null when the job has no vector.
 */
export async function projectScore(opts: {
  currentScore: number;
  originalText: string;
  tailoredText: string;
  profile: ScoringProfile;
  job: ScoringJob;
  jobId: string;
  isDreamCompany: boolean;
  companyCategory: string;
}): Promise<number | null> {
  const jobVector = await fetchJobVector(opts.jobId);
  if (!jobVector) return null;
  const [original, tailored] = await Promise.all([embedText(opts.originalText), embedText(opts.tailoredText)]);
  const score = (vector: number[], extraSkills: string[]) =>
    computeMatchScore(
      matchInput(opts.profile, opts.job, calibrate(cosine(vector, jobVector)), {
        isDreamCompany: opts.isDreamCompany,
        companyCategory: opts.companyCategory,
        userSkills: [...new Set([...profileSkills(opts.profile), ...extraSkills])],
      }),
    ).score;
  const delta = score(tailored, extractSkills(opts.tailoredText)) - score(original, extractSkills(opts.originalText));
  return Math.max(0, Math.min(100, opts.currentScore + delta));
}
