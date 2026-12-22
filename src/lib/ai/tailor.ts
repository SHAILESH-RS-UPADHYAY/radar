// ============================
// RADAR — OVERCLOCK: honest resume tailoring
// ============================
// The model never writes the resume. It reads the master resume (word for word, see resume/master.ts) and the
// posting and returns a plan: which projects, bullets and skills go first, and a few words to say in the posting's
// terms. applyPlan carries the plan out with a fact check, so a free model is enough and the page keeps its look.
// completeJson, used by every AI call in RADAR, tries the engines route.ts lists, in order: the account's own keys,
// then the server's. Gemini Flash and Groq have free tiers, so they come first there unless AI_PROVIDER says otherwise.

import Anthropic from '@anthropic-ai/sdk';
import type { Portfolio } from '@/types';
import { z } from 'zod';
import { calibrate, embedText, fetchJobVector } from '@/lib/ai/embeddings';
import { computeMatchScore } from '@/lib/ai/matcher';
import { matchInput, profileSkills, type ScoringJob, type ScoringProfile } from '@/lib/pipeline/match';
import { extractSkills } from '@/lib/scraper/utils';
import { guardPosting } from '@/lib/vault/posting-guard';
import { numbered, resumeToText } from '@/lib/resume/master';
import { currentAccount, engines, paidGemini, serverKeyName, type Engine } from './route';
import { noteKey } from './keys';
import { PROVIDERS, type Task } from './providers';
import { log, redact } from '@/lib/log';
import { PrivateAddressError, publicRequest } from '@/lib/net/public';
import { takeUsage } from '@/lib/usage';
import { createServerClient } from '@/lib/supabase/client';

export { resumeToText };

const TIMEOUT_MS = 170_000;
/** A custom server gets less: nobody but its owner knows how it behaves. */
const CUSTOM_TIMEOUT_MS = 60_000;

/** The model an engine writes with when nothing is chosen for it. */
const modelOf = (e: Engine) => e.model ?? (e.provider === 'custom' ? '' : PROVIDERS[e.provider].model);

/** The provider and model that will write the next tailoring, for the UI; null when there is no key. */
export function aiEngine(): { provider: string; name: string; model: string } | null {
  const [e] = engines('tailor');
  return e ? { provider: e.provider, name: e.name, model: modelOf(e) } : null;
}

/** Words an AI wrote for a form or a letter. Nothing RADAR asks for comes near this, and its checks slow down with length. */
export const Prose = z.string().max(8_000);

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
    .replace(/```$/, '')
    .trimEnd();
  // Some replies wrap the object in a sentence ("Here is the JSON: {…}. Good luck!").
  const start = bare.indexOf('{');
  const end = bare.lastIndexOf('}');
  return start >= 0 && end > start ? bare.slice(start, end + 1) : bare;
};

/** Real line breaks inside a string, which JSON forbids and models type all the same, in a letter above all. */
const escapeBreaks = (json: string) =>
  json.replace(/"(?:[^"\\]|\\[\s\S])*(?:"|\\?$)/g, (s) =>
    s.replace(/[\u0000-\u001f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')),
  );

/** A model's JSON reply as a value; unreadable JSON becomes a 502 the caller can retry. */
export function parseJsonReply(text: string): unknown {
  const json = unfence(text);
  for (const read of [() => JSON.parse(json), () => JSON.parse(escapeBreaks(json))])
    try {
      return read();
    } catch {}
  throw new TailorError('The AI returned an unreadable answer. Try again.', 502);
}

/** What a failed request means, in words the key's owner can act on. `detail` is the provider's own message. */
function httpError(e: Engine, status: number, detail: string, code = ''): TailorError {
  const badKey = status === 401 || status === 403 || (status === 400 && /api[ _-]?key/i.test(detail));
  if (!e.own) {
    if (badKey)
      return new TailorError(`${e.name} rejected ${serverKeyName(e.provider)}. Check the key on the server.`, 503);
    if (status === 429) return new TailorError(`${e.name} is rate limited. Try again shortly.`, 429);
    return new TailorError(`${e.name} error (${status})${detail ? ': ' + detail.slice(0, 200) : ''}`, 502);
  }
  // Your own key. 503: it cannot be used as it is. 400: this request was not taken. Neither is worth another round.
  // Refusals are never quoted: some providers repeat part of the key in them, and a custom server can say anything.
  if (badKey) return new TailorError(`${e.name} did not accept this key.`, 503);
  if (status === 402 || /insufficient_quota|insufficient[ _]balance|credit_balance|spend_limit/i.test(code + detail))
    return new TailorError(`${e.name} says there is no credit left on this key's account.`, 503);
  if (status === 429) return new TailorError(`${e.name}'s limit for this key is used up for now.`, 429);
  if (status >= 500 || status === 408) return new TailorError(`${e.name} is down or too busy (error ${status}).`, 502);
  if (status < 400) return new TailorError(`${e.name} sends this address on to another one. Use that one.`, 400);
  if (e.base && status === 404)
    return new TailorError(
      `${e.name} answered "not found". Check the address (it often ends in /v1) and the model.`,
      400,
    );
  if (status === 404 || /(in)?valid model|model.{0,120}(not (exist|found)|decommissioned)/i.test(detail))
    return new TailorError(`${e.name} has no model "${modelOf(e)}" for this key.`, 400);
  const said = e.base ? '' : String(redact(detail.split(e.key).join('…'))).slice(0, 160);
  return new TailorError(`${e.name} did not take the request (error ${status})${said ? ': ' + said : '.'}`, 400);
}

/** No answer at all: too slow, or out of reach. `late` is the time it had, in ms, when that ran out. */
function noAnswer(e: Engine, err: unknown, late = 0): TailorError {
  if (err instanceof PrivateAddressError) return new TailorError(err.message, 400);
  if (!e.own) return new TailorError(`Could not reach ${e.name}. Try again.`, 502);
  return new TailorError(
    late ? `${e.name} did not answer within ${Math.round(late / 1000)} seconds.` : `${e.name} could not be reached.`,
    502,
  );
}

/** One request to an engine's API, answered in JSON. A custom server goes through the guard in net/public.ts. */
export async function send<T>(
  e: Engine,
  url: string,
  headers: Record<string, string>,
  { body, timeout = TIMEOUT_MS, cancel }: { body?: unknown; timeout?: number; cancel?: AbortSignal } = {},
): Promise<T> {
  const limit = AbortSignal.timeout(timeout);
  const init = {
    method: body === undefined ? ('GET' as const) : ('POST' as const),
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: cancel ? AbortSignal.any([limit, cancel]) : limit,
  };
  let status: number;
  let text: string;
  try {
    if (e.base) ({ status, text } = await publicRequest(url, init));
    else {
      const res = await fetch(url, { ...init, redirect: 'error' });
      status = res.status;
      text = await res.text();
    }
  } catch (err) {
    throw noAnswer(e, err, limit.aborted ? timeout : 0);
  }
  let data: unknown = {};
  try {
    data = JSON.parse(text);
  } catch {
    // An HTML error page, say. The status below tells enough.
  }
  if (status >= 200 && status < 300) return data as T;
  const { error, message } = (data ?? {}) as {
    error?: string | { message?: string; code?: unknown; type?: unknown };
    message?: unknown;
  };
  const said = typeof error === 'string' ? error : error?.message || (typeof message === 'string' ? message : '');
  throw httpError(e, status, said, typeof error === 'object' ? [error?.code, error?.type, ''].join(' ') : '');
}

// When the chosen Gemini model is retired, rate limited, busy or cut short, the next one writes: free-tier limits and
// Google's "high demand" spells are per model. On 2026-12-08, 3.8 Flash was 503 for hours, 3.5 Flash-Lite took ~27 s
// and 3.1 Flash-Lite answered in ~1 s.
// When Flash is busy, the next-best writers first (Flash-Lite answers but writes flat essays), then the Lites.
// gemini-4-hydrogen is a preview name: if Google retires it, it 404s, rests a minute and the rest carry on.
const GEMINI_FALLBACKS = [
  PROVIDERS.gemini.model,
  'gemini-4-hydrogen',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];
/**
 * A model that just said it is busy or out of quota rests this long (per server instance), so calls skip it; an engine
 * that rate limited, or a saved key that cannot be used, goes last for as long. Kept per key: one account's limit says
 * nothing about another's.
 */
const REST_MS = 60_000;
/** A Gemini model Google has too much demand for: that lasts, and every call that asks it again waits seconds for a no. */
const BUSY_REST_MS = 5 * 60_000;
const resting = new Map<string, number>();
const restId = (e: Engine, model = '*' + e.model) => [e.own ?? e.provider, e.key.slice(-6), model].join('|');
const rests = (e: Engine, model?: string) => (resting.get(restId(e, model)) ?? 0) > Date.now();
const rest = (e: Engine, model?: string, ms = REST_MS) => {
  if (resting.size > 5_000) resting.clear();
  resting.set(restId(e, model), Date.now() + ms);
};
/** A model you picked for your own key is the only one it uses; otherwise every model that is not resting. */
const geminiModels = (e: Engine) => {
  if (e.own && e.model) return [e.model];
  const all = [...new Set([modelOf(e), ...GEMINI_FALLBACKS])];
  const awake = all.filter((m) => !rests(e, m));
  return awake.length ? awake : all;
};
/** Waits between rounds when every provider is busy. */
const BACKOFF_MS = [2_000, 6_000, 15_000, 20_000];
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** One reply from an OpenAI-style API, in JSON mode where it has one. */
async function chatJson(e: Engine, system: string, user: string, left: () => number, cancel?: AbortSignal) {
  type Chat = { choices?: { finish_reason?: string; message?: { content?: string | { text?: string }[] } }[] };
  const ask = (format: object) =>
    send<Chat>(
      e,
      (e.base ?? (PROVIDERS as Record<string, { base?: string }>)[e.provider].base) + '/chat/completions',
      { authorization: 'Bearer ' + e.key },
      {
        body: {
          model: modelOf(e),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          ...format,
        },
        timeout: left(),
        cancel,
      },
    );
  const data = await ask({ response_format: { type: 'json_object' } }).catch((err) => {
    // Some models and servers have no JSON mode and refuse the request for it. The prompt asks for JSON as well.
    if (e.own && err instanceof TailorError && err.status === 400) return ask({});
    throw err;
  });
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === 'content_filter') throw new TailorError('The AI declined to write this.', 422);
  if (choice?.finish_reason === 'length')
    throw e.own
      ? new TailorError(`${e.name} cut its answer short.`, 400)
      : new TailorError('The AI reply came back incomplete.', 502);
  const content = choice?.message?.content ?? '';
  const text = typeof content === 'string' ? content : content.map((p) => p.text ?? '').join('');
  // Some models think aloud first; the answer comes after it.
  const thought = text.lastIndexOf('</think>');
  return thought < 0 ? text : text.slice(thought + 8);
}

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta';

/** One Gemini JSON reply as text (refusals, cut-offs and HTTP errors become TailorErrors). */
async function geminiText(e: Engine, system: string, user: string, timeout: number, cancel?: AbortSignal) {
  const data = await send<{
    promptFeedback?: { blockReason?: string };
    candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  }>(
    e,
    `${GEMINI_URL}/models/${encodeURIComponent(modelOf(e))}:generateContent`,
    { 'x-goog-api-key': e.key },
    {
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        // Thinking tokens count toward the output limit, so leave the reasoning room on top of the resume.
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 32768 },
      },
      timeout,
      cancel,
    },
  );
  const candidate = data.candidates?.[0];
  if (data.promptFeedback?.blockReason || candidate?.finishReason === 'SAFETY')
    throw new TailorError('The AI declined to tailor this resume.', 422);
  if (candidate?.finishReason === 'MAX_TOKENS') throw new TailorError('The AI reply came back incomplete.', 502);
  return (candidate?.content?.parts || []).map((p) => p.text || '').join('');
}

/** A call to Claude through Anthropic's SDK, with its errors in our words. The next engine is the retry. */
export async function claude<T>(e: Engine, timeout: number, work: (api: Anthropic) => Promise<T>): Promise<T> {
  try {
    return await work(new Anthropic({ apiKey: e.key, maxRetries: 0, timeout }));
  } catch (err) {
    if (!(err instanceof Anthropic.APIError) || typeof err.status !== 'number')
      throw noAnswer(e, err, err instanceof Anthropic.APIConnectionTimeoutError ? timeout : 0);
    const { error } = (err.error ?? {}) as {
      error?: { message?: string; type?: string; details?: { error_code?: string } };
    };
    throw httpError(e, err.status, error?.message || err.message, `${error?.type} ${error?.details?.error_code} `);
  }
}

async function claudeText(e: Engine, system: string, user: string, timeout: number, cancel?: AbortSignal) {
  const reply = await claude(e, timeout, (api) =>
    api.messages.create(
      {
        model: modelOf(e),
        max_tokens: 16_000, // its thinking counts toward this too
        system: system + '\n\nReply with a single JSON object and nothing else.',
        messages: [{ role: 'user', content: user }],
      },
      { signal: cancel },
    ),
  );
  if (reply.stop_reason === 'refusal') throw new TailorError('The AI declined to write this.', 422);
  if (reply.stop_reason === 'max_tokens') throw new TailorError('The AI reply came back incomplete.', 502);
  const text = reply.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return { text, model: 'anthropic:' + (reply.model || modelOf(e)) };
}

type Reply = { text: string; model: string };

/** A Gemini model silent for this long gets company: the next one starts too, and the first reply wins. */
const MODEL_HEDGE_MS = 45_000;

/**
 * Gemini's models in order, one try each. Google leaves a call hanging at times: on 2026-12-22 one model held a single
 * request for 162 s, and with no other key there was nobody else to ask.
 */
async function geminiReply(
  e: Engine,
  [model, ...others]: string[],
  system: string,
  user: string,
  left: () => number,
  cancel?: AbortSignal,
): Promise<Reply> {
  const stop = new AbortController();
  const signal = cancel ? AbortSignal.any([cancel, stop.signal]) : stop.signal;
  const more = () => others.length > 0 && left() >= 5_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let overdue = false;
  const call = geminiText({ ...e, model }, system, user, left(), signal).then((text) => ({
    text,
    model: 'gemini:' + model,
  }));
  const slow = new Promise<null>((ok) => (timer = setTimeout(ok, MODEL_HEDGE_MS, null)));
  try {
    const first = await Promise.race(others.length ? [call, slow] : [call]);
    if (first) return first;
    if (!more()) return await call;
    overdue = true;
    rest(e, model, BUSY_REST_MS);
    return await Promise.any([call, geminiReply(e, others, system, user, left, signal)]).catch((all) => {
      throw (all as AggregateError).errors.at(-1);
    });
  } catch (err) {
    // Cancelled because another engine or model answered first: this one did nothing wrong.
    if (signal.aborted || !(err instanceof TailorError) || err.status === 422 || err.status === 503) throw err;
    // Overdue, and the ones after it were asked already.
    if (overdue) throw err;
    rest(e, model, err.status === 502 ? BUSY_REST_MS : REST_MS);
    if (!more()) throw err;
    return geminiReply(e, others, system, user, left, cancel);
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/** One reply from one engine; for Gemini, each model that is not resting gets one try. `cancel` stops it. */
async function replyFrom(
  e: Engine,
  system: string,
  user: string,
  deadline: number,
  cancel?: AbortSignal,
): Promise<Reply> {
  const left = () => Math.max(1, Math.min(e.base ? CUSTOM_TIMEOUT_MS : TIMEOUT_MS, deadline - Date.now()));
  if (e.provider === 'gemini') {
    if (left() < 5_000) throw new TailorError(`${e.name} is busy. Try again shortly.`, 502);
    return geminiReply(e, geminiModels(e), system, user, left, cancel).catch((err) => {
      // The admin's free Gemini quota is spent: the paid key gets one more pass over the models.
      const paid = err instanceof TailorError && err.status === 429 && !cancel?.aborted && paidGemini(e);
      if (paid) return replyFrom(paid, system, user, deadline, cancel);
      throw err;
    });
  }
  if (e.provider === 'anthropic') return claudeText(e, system, user, left(), cancel);
  return { text: await chatJson(e, system, user, left, cancel), model: e.provider + ':' + modelOf(e) };
}

/** The longest reply taken from your own key. A resume is about 30,000 characters. */
const MAX_REPLY = 100_000;

/**
 * A reply from an engine. Any model can sit behind your own key, so there the reply is checked here as well: one that is
 * not JSON, is far too long or misses `schema` counts as a failure and the next key is asked.
 */
export async function askEngine(
  e: Engine,
  system: string,
  user: string,
  deadline: number,
  { cancel, schema = z.unknown() }: { cancel?: AbortSignal; schema?: z.ZodType } = {},
) {
  const reply = await replyFrom(e, system, user, deadline, cancel);
  if (e.own)
    try {
      schema.parse(parseJsonReply(z.string().max(MAX_REPLY).parse(reply.text)));
    } catch {
      throw new TailorError(`${e.name} did not answer in the form RADAR asks for. Another model may.`, 400);
    }
  return reply;
}

/**
 * A call still running after this long gets company: the next engine starts too, and the first reply wins. Your own key
 * gets longer for a resume or a letter, which a good model takes its time over.
 */
const hedgeAfter = (e: Engine, task: Task) => (e.own && task === 'tailor' ? 60_000 : 20_000);
type Round = { reply?: Reply; by?: Engine; last?: TailorError; busy: boolean };

/** What Settings shows under a saved key: when it last worked, or why it last failed. */
const note = (userId: string | undefined, e: Engine, error?: string) => {
  if (userId && e.own) noteKey(createServerClient(), userId, e.own, error);
};

/**
 * One round over the engines, in order. Each starts once every call before it has failed or run its time without a
 * reply, so a model that hangs no longer holds a form for minutes. The first reply wins and the rest are cancelled;
 * a refusal ends the round.
 */
function firstReply(
  list: Engine[],
  system: string,
  user: string,
  deadline: number,
  { task, schema }: { task: Task; schema?: z.ZodType },
): Promise<Round> {
  const userId = currentAccount()?.userId;
  return new Promise((done) => {
    const stop = new AbortController();
    const live = new Set<{ e: Engine; overdue: boolean }>();
    let next = 0;
    let busy = false;
    let last: TailorError | undefined;
    let settled = false;
    const settle = (round: Round) => {
      if (settled) return;
      settled = true;
      stop.abort();
      if (round.reply)
        for (const { e, overdue } of live)
          if (overdue)
            note(userId, e, `${e.name} took over ${hedgeAfter(e, task) / 1000} seconds, so another AI answered first.`);
      done(round);
    };
    const launch = () => {
      if (settled) return;
      if (next >= list.length) {
        if (!live.size) settle({ last, busy });
        return;
      }
      const e = list[next++];
      const call = { e, overdue: false };
      live.add(call);
      const hedge = setTimeout(
        () => {
          call.overdue = true;
          launch();
        },
        hedgeAfter(e, task),
      );
      askEngine(e, system, user, deadline, { cancel: stop.signal, schema }).then(
        (reply) => {
          clearTimeout(hedge);
          live.delete(call);
          settle({ reply, by: e, busy });
        },
        (err) => {
          clearTimeout(hedge);
          live.delete(call);
          if (settled) return;
          const no = err instanceof TailorError ? err : new TailorError('AI error: ' + (err as Error).message, 502);
          if (no.status === 422) return settle({ last: no, busy: false });
          if (no.status === 429 || (e.own && no.status !== 502)) rest(e);
          note(userId, e, no.message);
          const wait = no.status === 502 || no.status === 429;
          // Busy goes before broken: with a wrong key next to a busy model, trying again later still helps.
          if (wait || !busy) last = no;
          busy ||= wait;
          const error = no.message.replace(e.name, e.provider); // a custom server's name is its owner's business
          log('warn', 'AI', 'failed', { model: e.provider + ':' + modelOf(e), own: !!e.own, error });
          if ([...live].every((c) => c.overdue)) launch();
        },
      );
    };
    launch();
  });
}

/**
 * One JSON reply for any prompt: your own keys in your order, then RADAR's (route.ts). The caller checks the JSON. When
 * every engine is busy or rate limited, it waits and goes round again until `deadline` (epoch ms); a refusal or a
 * rejected key is not retried. `task` picks the pinned key; the account's own task counts when it is left out. With a
 * `schema`, a reply from your own key that misses it sends the call on to the next one.
 */
export async function completeJson(
  system: string,
  user: string,
  opts: { deadline?: number; task?: Task; schema?: z.ZodType } = {},
): Promise<Reply> {
  const started = Date.now();
  const deadline = opts.deadline ?? started + TIMEOUT_MS;
  const who = currentAccount();
  const task = opts.task ?? who?.task ?? 'quick';
  const list = engines(task);
  if (!list.length)
    throw new TailorError(
      who && !who.admin
        ? 'Add an AI key in Settings > AI keys to use AI.'
        : 'AI is not configured. Set GROQ_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY or XAI_API_KEY on the server.',
      503,
    );
  if (who) void takeUsage(createServerClient(), who.userId, 'ai_call').catch(() => {});
  for (let round = 0; ; round++) {
    // One that just rate limited goes last (sort is stable, so the order otherwise holds).
    const inOrder = [...list].sort((a, b) => Number(rests(a)) - Number(rests(b)));
    const { reply, by, last, busy } = await firstReply(inOrder, system, user, deadline, { task, schema: opts.schema });
    if (reply) {
      note(who?.userId, by!);
      log('info', 'AI', 'served', { model: reply.model, own: !!by!.own, task, ms: Date.now() - started });
      return reply;
    }
    const wait = BACKOFF_MS[Math.min(round, BACKOFF_MS.length - 1)];
    if (last!.status === 422 || !busy || Date.now() + wait + 5_000 > deadline) throw last!;
    log('warn', 'AI', `every model is busy, again in ${wait / 1000} s`);
    await sleep(wait);
  }
}

/**
 * One checked JSON reply from the first engine that answers (completeJson). A reply that misses the schema
 * gets one more try: it is a bad roll, not a broken model.
 */
async function askJson<T extends z.ZodType>(system: string, schema: T, user: string) {
  const rule = system + schemaRule(schema);
  for (let attempt = 0; ; attempt++) {
    const { text, model } = await completeJson(rule, user, { schema });
    const parsed = schema.safeParse(parseJsonReply(text));
    if (parsed.success) return { value: parsed.data as z.infer<T>, model };
    console.warn('[OVERCLOCK]', model, 'reply missed the schema', attempt ? '' : '→ once more');
    if (attempt) throw new TailorError('The AI returned an incomplete answer. Try again.', 502);
  }
}

/** The posting, the profile and the numbered resume, as the plan and the letter read them. Pure. */
export function tailorInput(
  master: TailoredResume,
  profile: ScoringProfile,
  job: TailorJob,
  portfolio?: Portfolio | null,
): string {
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
  return `<posting>\n${posting}\n</posting>\n\n<profile>\n${candidate}\n</profile>\n\n<resume>\n${numbered(master)}\n</resume>`;
}

/**
 * The model's plan for one posting (tailorInput): what goes first and which few words to swap. Throws TailorError with
 * an HTTP status for the route to return. `model` ("gemini:gemini-3.8-flash") is stored with the result.
 */
export async function planTailoring(input: string): Promise<{ plan: PlanOutput; model: string }> {
  const { value, model } = await askJson(PLAN, PlanOutput, input);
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
