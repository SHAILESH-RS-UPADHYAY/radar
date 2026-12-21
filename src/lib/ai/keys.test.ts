import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';
import { encryptSecret } from '@/lib/crypto';

const state = vi.hoisted(() => ({ db: null as unknown, log: [] as Recorded[], rows: [] as unknown[] }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => state.db }));

import { GET, PUT, DELETE } from '@/app/api/settings/ai-keys/route';
import { keyFor, preferClaude, switchToPaidGemini, withAccount } from './route';
import { aiProviders } from './tailor';

const SECRET = 'test-secret-0123456789abcdef';
const KEY = 'AIzaSy-THIS-IS-A-SECRET-KEY-1234wxyz';

beforeEach(() => {
  vi.stubEnv('RADAR_FLAGS', 'byo_keys,plans');
  vi.stubEnv('RADAR_KEY_ENC_KEY', SECRET);
  vi.stubEnv('GEMINI_API_KEY', 'server-gemini');
  vi.stubEnv('ANTHROPIC_API_KEY', 'server-claude');
  vi.stubEnv('GEMINI_PAID_API_KEY', 'server-paid');
  vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
  const f = fakeDb((q) =>
    q.table === 'user_ai_keys' && q.calls[0][0] === 'select'
      ? { data: state.rows }
      : q.table === 'user_profiles'
        ? { data: { email: q.calls.some((c) => c[2] === 'owner') ? 'owner@example.com' : 'a@example.com' } }
        : {},
  );
  state.db = f.db;
  state.log = f.log;
  state.rows = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('whose key an AI call uses', () => {
  it('uses the server keys outside an account, and with the flag off', async () => {
    expect(keyFor('gemini')).toBe('server-gemini');
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await withAccount(state.db as never, 'ua', async () => keyFor('gemini'))).toBe('server-gemini');
  });

  it('gives an account only its own keys, and no AI without one', async () => {
    expect(await withAccount(state.db as never, 'ua', async () => [keyFor('gemini'), aiProviders()])).toEqual([
      undefined,
      [],
    ]);
    state.rows = [{ provider: 'gemini', key_enc: encryptSecret('user-gemini', SECRET) }];
    expect(await withAccount(state.db as never, 'ua', async () => [keyFor('gemini'), keyFor('anthropic')])).toEqual([
      'user-gemini',
      undefined,
    ]);
  });

  it('routes the admin: free Gemini, then paid on 429, and Claude first for tailoring', async () => {
    const run = (task?: 'tailor') =>
      withAccount(
        state.db as never,
        'owner',
        async () => {
          const before = [keyFor('gemini'), preferClaude(), aiProviders()[0]];
          return [...before, switchToPaidGemini(), keyFor('gemini')];
        },
        task,
      );
    expect(await run()).toEqual(['server-gemini', false, 'gemini', true, 'server-paid']);
    expect((await run('tailor')).slice(1, 3)).toEqual([true, 'anthropic']);
  });
});

describe('Settings > AI keys', () => {
  const put = (key: string) =>
    PUT(
      new NextRequest('https://r.test/api/settings/ai-keys', {
        method: 'PUT',
        body: JSON.stringify({ provider: 'gemini', key }),
      }),
    );

  it('checks a key with one call, stores it sealed, and never sends it back or logs it', async () => {
    const logged: string[] = [];
    for (const m of ['log', 'warn', 'error', 'info'] as const)
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(' ')));
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);

    const res = await put(KEY);
    const body = await res.json();
    expect(body).toEqual({ ok: true, provider: 'gemini', last4: 'wxyz' });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toEqual({ 'x-goog-api-key': KEY });
    const row = state.log.find((q) => q.calls[0][0] === 'upsert')!.calls[0][1] as { key_enc: string; last4: string };
    expect(row.key_enc).not.toContain(KEY);
    expect(row.last4).toBe('wxyz');

    fetch.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    const refused = await put(KEY);
    expect(refused.status).toBe(400);
    expect(JSON.stringify(await refused.json())).not.toContain(KEY);

    state.rows = [{ provider: 'gemini', last4: 'wxyz', created_at: 'x' }];
    expect(JSON.stringify(await (await GET()).json())).not.toContain(KEY);
    expect(logged.join('\n')).not.toContain(KEY);
  });

  it('deletes only your own key', async () => {
    await DELETE(new NextRequest('https://r.test/api/settings/ai-keys?provider=gemini', { method: 'DELETE' }));
    const q = state.log.find((x) => x.calls[0][0] === 'delete')!;
    expect(q.calls).toContainEqual(['eq', 'user_id', 'ua']);
  });
});
