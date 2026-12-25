import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as callback } from '@/app/api/gmail/callback/route';
import { GET as settings } from '@/app/api/gmail/route';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { ALERT_PROVIDERS, alertReadOn, scrapeAlertEmails } from '@/lib/scraper/alert-email';
import { fakeDb, type Row } from '@/test/fake-db';
import { mockFetch } from '@/test/mock-fetch';
import { GMAIL_RECONNECT, GMAIL_STATE_COOKIE, signState, syncAllGmail, syncGmail, syncGmailIfStale } from './gmail';

const tables: Record<string, Row[]> = {};
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => fakeDb(tables) }));
const clerk = vi.hoisted(() => ({ userId: 'user_1' as string | null }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: clerk.userId }) }));

const KEY = 'the-key-on-this-server';
const OLD_KEY = 'the-key-before-the-move';
const REFRESH = '1//the-refresh-token';
const refused = (error: string, status = 400) =>
  Response.json({ error, error_description: 'Token has been expired or revoked.' }, { status });
const google = { 'oauth2.googleapis.com/token': { access_token: 'at-1', expires_in: 3600 }, '/messages?': {} };

const link = (over: Row = {}): Row => ({
  user_id: 'user_1',
  email: 'me@example.com',
  refresh_token_enc: encryptSecret(REFRESH, KEY),
  connected_at: '2026-12-01T00:00:00.000Z',
  last_synced_at: '2026-12-01T06:00:00.000Z',
  last_error: null,
  ...over,
});
const only = () => tables.gmail_links[0];
const syncNow = () => syncGmail(fakeDb(tables), 'user_1');
const cycle = () => syncAllGmail(fakeDb(tables), Date.now() + 60_000);
let logged: ReturnType<typeof vi.spyOn>;
const log = () => logged.mock.calls.flat().join(' ');

/** The two ways a link dies, each found by one SYNC NOW. */
const DEAD: [string, () => Promise<void>][] = [
  [
    'sealed with another key',
    async () => {
      tables.gmail_links = [link({ refresh_token_enc: encryptSecret(REFRESH, OLD_KEY) })];
      expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
    },
  ],
  [
    'refused by Google',
    async () => {
      tables.gmail_links = [link()];
      mockFetch({ 'oauth2.googleapis.com/token': refused('invalid_grant') });
      expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
    },
  ],
];

beforeEach(() => {
  for (const t of Object.keys(tables)) delete tables[t];
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'the-client-secret');
  vi.stubEnv('GMAIL_TOKEN_KEY', KEY);
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  clerk.userId = 'user_1';
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a Gmail link only a reconnect can fix', () => {
  it('is one sealed with another key: Google is not asked, and the log says why once, without a secret', async () => {
    const sealed = encryptSecret(REFRESH, OLD_KEY);
    tables.gmail_links = [link({ refresh_token_enc: sealed })];
    const fetch = mockFetch(google);
    expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
    expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
    expect(fetch).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(log()).toContain('GMAIL_TOKEN_KEY');
    for (const secret of [REFRESH, sealed, KEY, OLD_KEY, 'the-client-secret']) expect(log()).not.toContain(secret);
  });

  it.each(['invalid_grant', 'unauthorized_client'])('is one Google answers %s for', async (code) => {
    tables.gmail_links = [link()];
    mockFetch({ 'oauth2.googleapis.com/token': refused(code) });
    expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
    // Only a refused token is dead everywhere; another client's refusal says nothing to production.
    expect(only().last_error).toBe(code === 'invalid_grant' ? GMAIL_RECONNECT : null);
    expect(log()).toContain(code);
  });

  it('is not one Google could not answer for: the next cycle tries again', async () => {
    tables.gmail_links = [link()];
    mockFetch({ 'oauth2.googleapis.com/token': refused('internal_failure', 500) });
    expect((await syncNow()).error).toMatch(/retry on the next cycle/);
    const fetch = mockFetch(google);
    expect(await cycle()).toHaveLength(1);
    expect(fetch).toHaveBeenCalled();
    expect(only().last_error).toBeNull();
  });

  it('is found at once when access is revoked while an access token is still cached', async () => {
    tables.gmail_links = [link()];
    mockFetch(google);
    await syncNow();
    const revoked = { 'oauth2.googleapis.com/token': refused('invalid_grant') };
    mockFetch({ ...revoked, '/messages?': Response.json({}, { status: 401 }) });
    expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
  });

  it.each(DEAD)('is left alone by the cycle, the scan and the alert sources (%s)', async (_, die) => {
    await die();
    const before = { source: 'alerts:indeed_email', synced_at: '2026-12-10T00:00:00.000Z', notes: { emails: 4 } };
    tables.source_state = [{ ...before }];
    logged.mockClear();
    const fetch = mockFetch(google);
    expect(await cycle()).toEqual([]);
    expect(await syncGmailIfStale(fakeDb(tables), 'user_1')).toMatchObject({ linked: true, error: GMAIL_RECONNECT });
    expect(await scrapeAlertEmails('indeed_email')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
    expect(tables.source_state).toEqual([before]); // what the last real read found
  });

  it.each(DEAD)('says so on the card and on every alert source (%s)', async (_, die) => {
    await die();
    const text = await (await settings()).text();
    const body = JSON.parse(text);
    expect(body.link).toMatchObject({ email: 'me@example.com', last_error: GMAIL_RECONNECT });
    expect(body.alerts.map((a: Row) => [a.provider, a.error])).toEqual(
      ALERT_PROVIDERS.map((provider) => [provider, GMAIL_RECONNECT]),
    );
    expect(text).not.toContain(only().refresh_token_enc);
  });

  it.each([
    ['a healthy link', null],
    ['a link Google refused', GMAIL_RECONNECT],
  ])('cannot be decided by a server with another key on the same database (%s)', async (_, last_error) => {
    tables.gmail_links = [link({ last_error })];
    const before = { ...only() };
    vi.stubEnv('GMAIL_TOKEN_KEY', OLD_KEY);
    const fetch = mockFetch(google);
    expect((await syncNow()).error).toBe(GMAIL_RECONNECT);
    expect(await cycle()).toEqual([]);
    expect(await scrapeAlertEmails('indeed_email')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(only()).toEqual(before);

    vi.stubEnv('GMAIL_TOKEN_KEY', KEY);
    expect((await (await settings()).json()).link.last_error).toBe(last_error);
    expect(await cycle()).toHaveLength(last_error ? 0 : 1);
  });
});

describe('what an alert source shows', () => {
  it('is what its link says, and nothing from before you reconnected', () => {
    const crypto = 'Unsupported state or unable to authenticate data';
    const state = {
      synced_at: '2026-12-10T00:00:00.000Z',
      notes: { emails: 0, jobs: 0, lastEmailAt: null, error: crypto },
    };
    const dead = { connected_at: '2026-12-01T00:00:00.000Z', last_error: GMAIL_RECONNECT };
    expect(alertReadOn(dead, state)).toMatchObject({ readAt: state.synced_at, error: GMAIL_RECONNECT });
    expect(alertReadOn(dead, undefined)).toMatchObject({ readAt: dead.connected_at, error: GMAIL_RECONNECT });
    expect(alertReadOn({ connected_at: '2026-12-18T00:00:00.000Z', last_error: null }, state)).toEqual({
      readAt: null,
    });
    expect(alertReadOn({ ...dead, last_error: null }, state)).toMatchObject({ readAt: state.synced_at, error: crypto });
  });
});

describe('reconnecting', () => {
  const back = (query = 'code=c', state = signState(KEY, 'user_1')) =>
    callback(
      new NextRequest(`https://radar-jobs.tech/api/gmail/callback?${query}&state=${state}`, {
        headers: { cookie: `${GMAIL_STATE_COOKIE}=${state}` },
      }),
    );
  const outcome = async (res: Promise<Response>) =>
    new URL((await res).headers.get('location')!).searchParams.get('gmail');
  const linked = {
    'oauth2.googleapis.com/token': { access_token: 'at-new', refresh_token: '1//new', expires_in: 3600 },
    '/profile': { emailAddress: 'me@example.com' },
  };

  it('saves the token for the user in the signed state when Clerk lost the session', async () => {
    clerk.userId = null;
    mockFetch(linked);
    expect(await outcome(back())).toBe('connected');
    expect(only().user_id).toBe('user_1');
  });

  it('refuses a tampered state, even when the cookie matches it', async () => {
    const [body, sig] = signState(KEY, 'user_1').split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'user_2', e: Date.now() + 60_000, n: 'x' })).toString('base64url');
    mockFetch(linked);
    expect(await outcome(back('code=c', `${forged}.${sig}`))).toBe('state-mismatch');
    clerk.userId = null;
    expect(await outcome(back('code=c', `${body}.${sig}x`))).toBe('signed-out');
    expect(tables.gmail_links ?? []).toHaveLength(0);
  });

  it('refuses an expired state, and never sends a signed-out user to /sign-in', async () => {
    const old = signState(KEY, 'user_1', Date.now() - 11 * 60_000);
    mockFetch(linked);
    expect(await outcome(back('code=c', old))).toBe('state-mismatch');
    clerk.userId = null;
    const res = await back('code=c', old);
    expect(res.headers.get('location')).not.toContain('/sign-in');
    expect(await outcome(Promise.resolve(res))).toBe('signed-out');
    expect(tables.gmail_links ?? []).toHaveLength(0);
  });

  it('refuses a state signed for someone else than the signed-in user', async () => {
    mockFetch(linked);
    expect(await outcome(back('code=c', signState(KEY, 'user_2')))).toBe('state-mismatch');
  });

  it('says denied when the consent is cancelled', async () => {
    expect(await outcome(back('error=access_denied'))).toBe('denied');
  });

  it('saves nothing without a refresh token', async () => {
    mockFetch({
      'oauth2.googleapis.com/token': { access_token: 'at-new', expires_in: 3600 },
      'oauth2.googleapis.com/revoke': {},
    });
    expect(await outcome(back())).toBe('no-refresh-token');
    expect(tables.gmail_links ?? []).toHaveLength(0);
  });

  it.each(DEAD)('seals with the current key, clears the error and reads the mail it missed (%s)', async (_, die) => {
    await die();
    mockFetch({
      'oauth2.googleapis.com/token': { access_token: 'at-new', refresh_token: '1//new', expires_in: 3600 },
      '/profile': { emailAddress: 'me@example.com' },
    });
    expect((await back()).headers.get('location')).toContain('gmail=connected');
    expect(tables.gmail_links).toHaveLength(1);
    expect(decryptSecret(only().refresh_token_enc as string, KEY)).toBe('1//new');
    expect((await (await settings()).json()).link).toMatchObject({ last_error: null, last_synced_at: null });
    const fetch = mockFetch(google);
    expect(await cycle()).toHaveLength(1);
    expect(fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('/messages?'))).toContain('30d');
  });

  it('to another inbox stops using the old inbox’s access token', async () => {
    tables.gmail_links = [link()];
    mockFetch(google);
    await syncNow();
    mockFetch({
      'oauth2.googleapis.com/token': { access_token: 'at-other', refresh_token: '1//other', expires_in: 3600 },
      '/profile': { emailAddress: 'other@example.com' },
    });
    await back();
    const fetch = mockFetch({ ...google, 'oauth2.googleapis.com/token': { access_token: 'at-other' } });
    await syncNow();
    const read = fetch.mock.calls.find(([u]) => String(u).includes('/messages?')) as unknown as [string, RequestInit];
    expect(read[1].headers).toMatchObject({ authorization: 'Bearer at-other' });
  });

  it('that finishes during a read is not marked dead by that read', async () => {
    tables.gmail_links = [link()];
    vi.stubGlobal('fetch', async () => {
      Object.assign(only(), { connected_at: '2026-12-18T10:00:00.000Z' });
      return refused('invalid_grant');
    });
    await syncNow();
    expect(only().last_error).toBeNull();
  });
});

it('a receipt joins the application RADAR sent, by its link, and opens no second one', async () => {
  tables.gmail_links = [link()];
  const form = 'https://jobs.lever.co/alder/11111111-aaaa';
  const sent = (id: string, title: string, apply_url: string) => ({
    ...{ id, user_id: 'user_1', status: 'applied', stage: 'applied', applied_at: '2026-12-10T10:00:00.000Z' },
    ...{ source: 'radar', other_sources: [] },
    jobs: { title, employer: null, apply_url, resolved_url: null, companies: { name: 'Alder Labs' } },
  });
  tables.match_scores = [
    sent('a', 'Data Engineer', 'https://jobs.lever.co/alder/2222'),
    sent('b', 'AI Engineer', form),
  ];
  mockFetch({
    ...{ 'oauth2.googleapis.com/token': google['oauth2.googleapis.com/token'] },
    '/messages?': { messages: [{ id: 'm1' }] },
    '/messages/m1': {
      ...{ id: 'm1', snippet: 'Thank you for applying to Alder Labs', internalDate: String(Date.parse('2026-12-10')) },
      payload: {
        headers: [
          { name: 'From', value: 'Alder Labs <no-reply@hire.lever.co>' },
          { name: 'Subject', value: 'Thank you for applying to Alder Labs' },
        ],
        mimeType: 'text/plain',
        body: { data: Buffer.from('We received your application. ' + form + '?utm_source=mail').toString('base64url') },
      },
    },
  });
  expect(await syncNow()).toMatchObject({ matched: 1, created: 0 });
  expect(tables.match_scores.map((m) => [m.id, m.source, m.other_sources])).toEqual([
    ['a', 'radar', []],
    ['b', 'radar', ['gmail']],
  ]);
  expect(tables.ops_events).toMatchObject([{ match_id: 'b', source: 'gmail' }]);
});
