import { NextRequest } from 'next/server';
import { z } from 'zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { encryptSecret } from '@/lib/crypto';

const state = vi.hoisted(() => ({
  db: null as unknown,
  log: [] as Recorded[],
  rows: [] as Record<string, unknown>[],
  /** Migration 048 not applied: the table has 039's columns only. */
  old: false,
}));
const custom = vi.hoisted(() => vi.fn());
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => state.db }));
vi.mock('@/lib/net/public', async (real) => ({ ...(await real<object>()), publicRequest: custom }));

import { DELETE, GET, PATCH, POST } from '@/app/api/settings/ai-keys/route';
import { GET as MODELS } from '@/app/api/settings/ai-keys/models/route';
import { chatModels } from './check';
import { PROVIDERS } from './providers';
import { engines, paidGemini, withAccount } from './route';
import { completeJson } from './tailor';

const SECRET = 'test-secret-0123456789abcdef';
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
/** A saved key as the table holds it. Every key in this file is invented. */
const row = (n: number, provider: string, over: Record<string, unknown> = {}) => ({
  id: id(n),
  provider,
  label: null,
  base_url: null,
  model: null,
  priority: n,
  enabled: true,
  pin_tailor: false,
  pin_quick: false,
  last4: `key${n}`,
  last_used_at: null,
  last_error: null,
  last_error_at: null,
  key_enc: encryptSecret(`own-${provider}-secret-key${n}`, SECRET),
  ...over,
});
const server = { label: 'Home', base_url: 'https://llm.example.com/v1', model: 'qwen3' };

const selects = (q: Recorded) => q.calls[0][0] === 'select' && String(q.calls[0][1]);
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const chat = (content: string) => ({ choices: [{ finish_reason: 'stop', message: { content } }] });
const gemini = (text: string) => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
/** Which key a fetch was made with, as "host key". */
const used = (call: unknown[]) => {
  const h = (call[1] as { headers: Record<string, string> }).headers;
  return new URL(String(call[0])).hostname + ' ' + (h['x-goog-api-key'] ?? h.authorization?.replace('Bearer ', ''));
};
/** What was written to a saved key's row after a call. */
const notes = () =>
  state.log.flatMap((q) =>
    q.table === 'user_ai_keys' && q.calls[0][0] === 'update'
      ? [[q.calls.find((c) => c[1] === 'id')?.[2], q.calls[0][1] as Record<string, string>] as const]
      : [],
  );

beforeEach(() => {
  vi.stubEnv('RADAR_FLAGS', 'byo_keys,plans');
  vi.stubEnv('RADAR_KEY_ENC_KEY', SECRET);
  for (const name of ['GROQ_API_KEY', 'XAI_API_KEY', 'AI_PROVIDER', 'GEMINI_MODEL', 'ANTHROPIC_MODEL'])
    vi.stubEnv(name, '');
  vi.stubEnv('GEMINI_API_KEY', 'server-gemini');
  vi.stubEnv('ANTHROPIC_API_KEY', 'server-claude');
  vi.stubEnv('GEMINI_PAID_API_KEY', 'server-paid');
  vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
  const f = fakeDb((q) => {
    if (q.table === 'user_profiles')
      return { data: { email: q.calls.some((c) => c[2] === 'owner') ? 'owner@example.com' : 'a@example.com' } };
    if (q.table !== 'user_ai_keys') return {};
    const columns = selects(q);
    if (columns)
      return state.old && /priority/.test(columns)
        ? { error: { code: '42703', message: 'column user_ai_keys.id does not exist' } }
        : { data: state.rows };
    return { data: q.calls.some((c) => c[0] === 'delete') ? [{ provider: 'groq' }] : { id: id(9), provider: 'groq' } };
  });
  state.db = f.db;
  state.log = f.log;
  state.rows = [];
  state.old = false;
  custom.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const as = <T>(user: string, work: () => Promise<T>, task?: 'tailor') =>
  withAccount(state.db as never, user, work, task);
const order = (user: string, task?: 'tailor' | 'quick') =>
  as(user, async () => engines(task).map((e) => e.key), task === 'tailor' ? task : undefined);

describe('which AI a call goes to', () => {
  it('is the server chain outside an account, and with the flag off', async () => {
    state.rows = [row(1, 'groq')];
    expect(engines().map((e) => e.key)).toEqual(['server-gemini', 'server-claude']);
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await order('ua')).toEqual(['server-gemini', 'server-claude']);
  });

  it("is the account's own keys in its order, then RADAR's free Gemini and nothing else of the server", async () => {
    expect(await order('ua')).toEqual(['server-gemini']);
    state.rows = [row(1, 'mistral'), row(2, 'custom', server), row(3, 'gemini')];
    expect(await order('ua')).toEqual([
      'own-mistral-secret-key1',
      'own-custom-secret-key2',
      'own-gemini-secret-key3',
      'server-gemini',
    ]);
  });

  it('leaves out a key that is switched off or does not open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    state.rows = [
      row(1, 'groq', { enabled: false }),
      row(2, 'openai', { key_enc: encryptSecret('sealed elsewhere', 'another-secret-0123456789') }),
      row(3, 'xai'),
    ];
    expect(await order('ua')).toEqual(['own-xai-secret-key3', 'server-gemini']);
  });

  it('puts the key pinned to the task first and keeps the rest in order', async () => {
    state.rows = [row(1, 'groq', { pin_quick: true }), row(2, 'gemini'), row(3, 'anthropic', { pin_tailor: true })];
    expect((await order('ua', 'tailor')).map((k) => k.slice(-4))).toEqual(['key3', 'key1', 'key2', 'mini']);
    expect((await order('ua', 'quick')).map((k) => k.slice(-4))).toEqual(['key1', 'key2', 'key3', 'mini']);
  });

  it("is the admin's own keys, then the whole server chain with Claude first for tailoring", async () => {
    state.rows = [row(1, 'groq')];
    expect(await order('owner')).toEqual(['own-groq-secret-key1', 'server-gemini', 'server-claude']);
    expect(await order('owner', 'tailor')).toEqual(['own-groq-secret-key1', 'server-claude', 'server-gemini']);
    // The paid key is for the admin's own runs, and only in place of the server's free one.
    const paid = (user: string) => as(user, async () => engines().map((e) => paidGemini(e)?.key));
    expect(await paid('owner')).toEqual([undefined, 'server-paid', 'server-paid']);
    expect(await paid('ua')).toEqual([undefined, undefined]);
  });

  it('works on the table as it was before migration 048: Gemini, then Anthropic', async () => {
    state.old = true;
    const { provider: a, key_enc: ka } = row(1, 'anthropic');
    const { provider: g, key_enc: kg } = row(2, 'gemini');
    state.rows = [
      { provider: a, key_enc: ka, last4: 'aaaa' },
      { provider: g, key_enc: kg, last4: 'gggg' },
    ];
    expect(await order('ua')).toEqual(['own-gemini-secret-key2', 'own-anthropic-secret-key1', 'server-gemini']);
  });
});

describe('when a key cannot answer', () => {
  let lines: string[];
  beforeEach(() => {
    lines = [];
    for (const m of ['log', 'warn', 'error'] as const)
      vi.spyOn(console, m).mockImplementation((line: unknown) => void lines.push(String(line)));
  });

  it('the second key answers after a 429 on the first, which then goes last for a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    state.rows = [row(1, 'groq'), row(2, 'mistral')];
    const fetch = vi.fn(async (url: string) =>
      url.includes('groq') ? json(429, { error: { message: 'Rate limit reached' } }) : json(200, chat('{"ok":true}')),
    );
    vi.stubGlobal('fetch', fetch);
    const reply = await as('ua', () => completeJson('s', 'u'));
    expect(reply).toEqual({ text: '{"ok":true}', model: 'mistral:mistral-large-latest' });
    expect(fetch.mock.calls.map(used)).toEqual([
      'api.groq.com own-groq-secret-key1',
      'api.mistral.ai own-mistral-secret-key2',
    ]);
    // Settings gets both sides of it.
    expect(notes()).toEqual([
      [id(1), { last_error: "Groq's limit for this key is used up for now.", last_error_at: expect.any(String) }],
      [id(2), { last_used_at: expect.any(String) }],
    ]);
    // The log names who answered, and no key is in it.
    expect(JSON.parse(lines.find((l) => l.includes('served'))!).data).toMatchObject({
      model: 'mistral:mistral-large-latest',
      own: true,
      task: 'quick',
    });
    expect(lines.join('\n')).not.toMatch(/secret-key/);

    fetch.mockClear();
    await as('ua', () => completeJson('s', 'u'));
    expect(fetch.mock.calls.map(used)).toEqual(['api.mistral.ai own-mistral-secret-key2']);
    vi.setSystemTime(Date.now() + 61_000);
    fetch.mockClear();
    await as('ua', () => completeJson('s', 'u'));
    expect(used(fetch.mock.calls[0])).toBe('api.groq.com own-groq-secret-key1');
  });

  it("goes on past a dead key, an empty account and a server error to RADAR's Gemini", async () => {
    state.rows = [row(4, 'openai'), row(5, 'deepseek'), row(6, 'together')];
    const fetch = vi.fn(async (url: string) =>
      url.includes('openai')
        ? json(401, { error: { message: 'Incorrect API key provided: own-****key4' } })
        : url.includes('deepseek')
          ? json(402, { error: { message: 'Insufficient Balance' } })
          : url.includes('together')
            ? new Response('<html>bad gateway</html>', { status: 502 })
            : json(200, gemini('{"ok":true}')),
    );
    vi.stubGlobal('fetch', fetch);
    expect((await as('ua', () => completeJson('s', 'u'))).model).toBe('gemini:gemini-3.8-flash');
    expect(used(fetch.mock.calls.at(-1)!)).toBe('generativelanguage.googleapis.com server-gemini');
    // Our own sentences: a provider may repeat part of the key in its answer.
    expect(notes().map(([, n]) => n.last_error)).toEqual([
      'OpenAI did not accept this key.',
      "DeepSeek says there is no credit left on this key's account.",
      'Together AI is down or too busy (error 502).',
    ]);
    expect(lines.join('\n')).not.toContain('key4');
  });

  it('blames the busy AI and not the dead key after it, so whoever asked knows to try again', async () => {
    state.rows = [row(1, 'groq'), row(4, 'openai')];
    const fetch = vi.fn(async (url: string) =>
      url.includes('groq')
        ? json(429, { error: { message: 'Rate limit reached' } })
        : url.includes('openai')
          ? json(401, { error: { message: 'Incorrect API key provided' } })
          : json(403, { error: { message: 'API key not valid' } }),
    );
    vi.stubGlobal('fetch', fetch);
    // No time left for a second round.
    const asked = as('ua', () => completeJson('s', 'u', { deadline: Date.now() + 6_000 }));
    await expect(asked).rejects.toMatchObject({
      status: 429,
      message: "Groq's limit for this key is used up for now.",
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('starts the next key when one takes too long: 20 seconds, or a minute for a resume', async () => {
    vi.useFakeTimers();
    state.rows = [row(7, 'groq'), row(8, 'mistral')];
    const fetch = vi.fn((url: string, init: RequestInit) =>
      url.includes('groq')
        ? new Promise<Response>((_, no) => init.signal!.addEventListener('abort', () => no(new Error('aborted'))))
        : Promise.resolve(json(200, chat('{"ok":true}'))),
    );
    vi.stubGlobal('fetch', fetch);
    for (const [task, wait] of [
      ['quick', 20_000],
      ['tailor', 60_000],
    ] as const) {
      fetch.mockClear();
      state.log.length = 0;
      const reply = as('ua', () => completeJson('s', 'u', { task }));
      await vi.advanceTimersByTimeAsync(wait - 100);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(200);
      expect((await reply).model).toBe('mistral:mistral-large-latest');
      expect(notes()[0]).toMatchObject([
        id(7),
        { last_error: `Groq took over ${wait / 1000} seconds, so another AI answered first.` },
      ]);
    }
  });

  it('calls a custom server in the OpenAI form through the guard, and again without JSON mode when it has none', async () => {
    state.rows = [row(1, 'custom', server)];
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    custom
      .mockResolvedValueOnce({ status: 400, text: '{"message":"response_format is not supported"}' })
      .mockResolvedValueOnce({ status: 200, text: JSON.stringify(chat('<think>{a}</think>\n{"ok":true}')) });
    expect(await as('ua', () => completeJson('Reply with JSON.', 'Hello'))).toMatchObject({
      text: '\n{"ok":true}',
      model: 'custom:qwen3',
    });
    const [[url, init], [, again]] = custom.mock.calls;
    expect(url).toBe('https://llm.example.com/v1/chat/completions');
    expect(init).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer own-custom-secret-key1' } });
    expect(JSON.parse(init.body)).toEqual({
      model: 'qwen3',
      messages: [
        { role: 'system', content: 'Reply with JSON.' },
        { role: 'user', content: 'Hello' },
      ],
      response_format: { type: 'json_object' },
    });
    expect(JSON.parse(again.body).response_format).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['words', 'internal: hello there'],
    ['other fields', '{"hello there":1}'],
    ['far too long', `{"ok":true,"hello there":"${'x'.repeat(100_000)}"}`],
  ])(
    'moves on from a custom server whose answer has the wrong form, and repeats nothing of it: %s',
    async (_, said) => {
      // A row of its own each time: a key that just failed goes last for a minute.
      state.rows = [row(said.length % 10, 'custom', server)];
      custom.mockResolvedValue({ status: 200, text: JSON.stringify(chat(said)) });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => json(200, gemini('{"ok":true}'))),
      );
      const schema = z.object({ ok: z.boolean() });
      expect((await as('ua', () => completeJson('s', 'u', { schema }))).model).toBe('gemini:gemini-3.8-flash');
      expect(notes()[0][1].last_error).toBe('Home did not answer in the form RADAR asks for. Another model may.');
      expect(lines.join('\n')).not.toMatch(/hello there|Home/);
    },
  );
});

describe('Settings > AI keys', () => {
  const KEY = 'gsk_THISISASECRETKEY0123456789wxyz';
  const send = (handler: (r: NextRequest) => Promise<Response>, method: string, body: unknown, query = '') =>
    handler(
      new NextRequest('https://r.test/api/settings/ai-keys' + query, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  let lines: string[];
  beforeEach(() => {
    // The five tries a minute start again in each test.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3_600_000 * (1 + Math.floor(performance.now())));
    lines = [];
    for (const m of ['log', 'warn', 'error', 'info'] as const)
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
  });
  const wrote = () => state.log.filter((q) => q.table === 'user_ai_keys' && q.calls[0][0] !== 'select');

  it('checks a key with one free call and saves it sealed, after the others', async () => {
    state.rows = [row(4, 'gemini')];
    const fetch = vi.fn(async () => json(200, { data: [{ id: 'openai/gpt-oss-120b' }] }));
    vi.stubGlobal('fetch', fetch);
    const res = await send(POST, 'POST', { provider: 'groq', key: ` ${KEY}\n` });
    expect(await res.json()).toEqual({ ok: true, id: id(9), last4: 'wxyz' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/models');
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', headers: { authorization: 'Bearer ' + KEY } });
    const [saved] = wrote();
    expect(saved.calls[0]).toEqual([
      'insert',
      {
        user_id: 'ua',
        provider: 'groq',
        key_enc: expect.not.stringContaining(KEY),
        last4: 'wxyz',
        label: null,
        base_url: null,
        model: null,
        priority: 5,
      },
    ]);
  });

  it('saves nothing when the check fails, and says why without quoting the provider', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(401, { error: { message: 'Incorrect API key provided: ' + KEY } })),
    );
    const res = await send(POST, 'POST', { provider: 'groq', key: KEY });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Groq did not accept this key.' });
    expect(wrote()).toEqual([]);
    expect(lines.join('\n')).not.toContain(KEY);
  });

  it("asks for OpenRouter's key page before its public model list", async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith('/key') ? json(401, { error: { message: 'No' } }) : json(200, { data: [{ id: 'a/b' }] }),
    );
    vi.stubGlobal('fetch', fetch);
    expect((await send(POST, 'POST', { provider: 'openrouter', key: 'sk-or-' + KEY })).status).toBe(400);
    expect(fetch.mock.calls.map(([u]) => u)).toEqual(['https://openrouter.ai/api/v1/key']);
  });

  it('checks a custom server with one small question at its own address', async () => {
    custom.mockResolvedValue({ status: 200, text: JSON.stringify(chat('{"ok":true}')) });
    const body = { provider: 'custom', key: KEY, label: 'Home', model: 'qwen3' };
    const res = await send(POST, 'POST', { ...body, baseUrl: 'https://llm.example.com/v1/chat/completions/' });
    expect(res.status).toBe(200);
    expect(custom.mock.calls.map(([u]) => u)).toEqual(['https://llm.example.com/v1/chat/completions']);
    expect(wrote()[0].calls[0][1]).toMatchObject({
      base_url: 'https://llm.example.com/v1',
      label: 'Home',
      model: 'qwen3',
    });
  });

  it.each(['http://llm.example.com/v1', 'https://127.0.0.1:5432', 'https://localhost/v1', 'https://169.254.169.254/'])(
    'refuses the address %s before any request',
    async (baseUrl) => {
      const res = await send(POST, 'POST', { provider: 'custom', key: KEY, label: 'x', model: 'm', baseUrl });
      expect(res.status).toBe(400);
      expect(custom).not.toHaveBeenCalled();
      expect(wrote()).toEqual([]);
    },
  );

  it.each([
    ['an unknown provider', { provider: 'nobody', key: KEY }],
    ['a key with a line break in it', { provider: 'groq', key: KEY + '\nx-evil: 1' }],
    ['half a key', { provider: 'groq', key: 'gsk_123' }],
    ['a custom server without a model', { provider: 'custom', key: KEY, label: 'x', baseUrl: 'https://a.example.com' }],
  ])('refuses %s', async (_, body) => {
    vi.stubGlobal('fetch', vi.fn());
    expect((await send(POST, 'POST', body)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(wrote()).toEqual([]);
  });

  it('refuses the same key twice, and more than 20', async () => {
    vi.stubGlobal('fetch', vi.fn());
    state.rows = [row(1, 'groq', { last4: 'wxyz' })];
    expect((await send(POST, 'POST', { provider: 'groq', key: KEY })).status).toBe(409);
    state.rows = Array.from({ length: 20 }, () => row(1, 'xai'));
    expect((await send(POST, 'POST', { provider: 'groq', key: KEY })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never sends a key back, sealed or open, from any route', async () => {
    state.rows = [row(1, 'groq'), row(2, 'custom', server)];
    const out = [await (await GET()).text()];
    expect(JSON.parse(out[0])).toMatchObject({
      available: true,
      full: true,
      shared: true,
      keys: [{ last4: 'key1' }, server],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(200, { data: [{ id: 'openai/gpt-oss-120b' }, { id: 'whisper-large-v3' }] })),
    );
    out.push(await (await send(MODELS, 'GET', undefined, '/models?id=' + id(1))).text());
    expect(JSON.parse(out[1])).toEqual({ models: ['openai/gpt-oss-120b'] });
    for (const body of [{ id: id(1), model: 'x' }, { order: [id(2), id(1)] }, { pin: 'tailor', id: id(1) }])
      out.push(await (await send(PATCH, 'PATCH', body)).text());
    out.push(await (await send(DELETE, 'DELETE', undefined, '?id=' + id(1))).text());
    for (const text of [...out, ...lines]) {
      expect(text).not.toMatch(/secret-key/);
      for (const r of state.rows) expect(text).not.toContain(String(r.key_enc));
    }
  });

  it('changes and deletes only your own keys', async () => {
    await send(PATCH, 'PATCH', { order: [id(2), id(1)] });
    await send(PATCH, 'PATCH', { pin: 'quick', id: id(2) });
    await send(PATCH, 'PATCH', { id: id(1), enabled: false });
    await send(PATCH, 'PATCH', { id: id(1), model: null });
    await send(DELETE, 'DELETE', undefined, '?id=' + id(1));
    const all = wrote();
    expect(all.map((q) => q.calls[0].slice(0, 2))).toEqual([
      ['update', { priority: 0 }],
      ['update', { priority: 1 }],
      ['update', { pin_quick: false }],
      ['update', { pin_quick: true }],
      ['update', { enabled: false }],
      ['update', { model: null, last_error: null, last_error_at: null }],
      ['delete'],
    ]);
    for (const q of all) expect(q.calls).toContainEqual(['eq', 'user_id', 'ua']);
    expect((await send(PATCH, 'PATCH', { id: id(1), user_id: 'ub' })).status).toBe(400);
    expect((await send(DELETE, 'DELETE', undefined, '?id=')).status).toBe(400);
  });

  it('before migration 048 takes Gemini and Anthropic, one key each', async () => {
    state.old = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(200, { models: [] })),
    );
    expect((await send(POST, 'POST', { provider: 'groq', key: KEY })).status).toBe(400);
    expect((await send(POST, 'POST', { provider: 'gemini', key: 'AIza' + KEY })).status).toBe(200);
    expect(wrote()[0].calls[0]).toEqual([
      'upsert',
      { user_id: 'ua', provider: 'gemini', key_enc: expect.any(String), last4: 'wxyz' },
    ]);
    expect(await (await GET()).json()).toMatchObject({ available: true, full: false });
    await send(DELETE, 'DELETE', undefined, '?id=gemini');
    expect(wrote()[1].calls).toContainEqual(['eq', 'provider', 'gemini']);
  });

  it('is not there while the flag is off or the server has no sealing key', async () => {
    vi.stubEnv('RADAR_KEY_ENC_KEY', '');
    expect(await (await GET()).json()).toEqual({ available: false });
    vi.stubEnv('RADAR_KEY_ENC_KEY', SECRET);
    vi.stubEnv('RADAR_FLAGS', 'plans');
    expect(await (await GET()).json()).toEqual({ available: false });
    expect((await send(MODELS, 'GET', undefined, '/models?id=' + id(1))).status).toBe(404);
  });
});

describe('the providers', () => {
  it("send you to the provider's own site for a key", () => {
    const sites =
      /(^|\.)(groq|google|claude|openai|mistral|deepseek|cerebras)\.com$|(^|\.)(openrouter|mistral|together|cerebras)\.ai$|(^|\.)x\.ai$/;
    for (const p of Object.values(PROVIDERS)) {
      const { protocol, hostname } = new URL(p.keyUrl);
      expect(protocol + hostname, p.name).toMatch(/^https:/);
      expect(hostname, p.name).toMatch(sites);
    }
  });

  it('list only models that write, free ones first', () => {
    const text = { architecture: { output_modalities: ['text'] } };
    expect(
      chatModels({
        data: [
          { id: 'b/paid', ...text },
          { id: 'z/open:free', ...text },
          { id: 'c/pictures', architecture: { output_modalities: ['image'] } },
          { id: 'openai/text-embedding-3' },
          { id: 'meta/llama-guard' },
          { id: 'mistral-ocr', capabilities: { completion_chat: true } },
          { id: 'codestral-fim', capabilities: { completion_chat: false } },
          { id: 'a/chat', type: 'chat' },
          { id: 'a/words', type: 'embedding' },
        ],
      }),
    ).toEqual(['z/open:free', 'a/chat', 'b/paid']);
    // Together answers with a bare list, Gemini with names under models/.
    expect(chatModels([{ id: 'x/y', type: 'chat' }])).toEqual(['x/y']);
    expect(
      chatModels({
        models: [
          { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
        ],
      }),
    ).toEqual(['gemini-3.8-flash']);
    expect(chatModels(null)).toEqual([]);
    expect(chatModels({ error: 'x' })).toEqual([]);
  });
});
