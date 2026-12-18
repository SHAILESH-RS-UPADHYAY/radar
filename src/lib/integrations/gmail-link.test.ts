import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as callback } from '@/app/api/gmail/callback/route';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { alertReadOn, scrapeAlertEmails } from '@/lib/scraper/alert-email';
import { fakeDb, type Row } from '@/test/fake-db';
import { mockFetch } from '@/test/mock-fetch';
import { GMAIL_RECONNECT, GMAIL_STATE_COOKIE, syncAllGmail, syncGmail, syncGmailIfStale } from './gmail';

const tables: Record<string, Row[]> = {};
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => fakeDb(tables) }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'user_1' }) }));

const KEY = 'the-key-on-this-server';
const REFRESH = '1//the-refresh-token';
const refused = (error: string, status = 400) =>
  Response.json({ error, error_description: 'Token has been expired or revoked.' }, { status });
const google = { 'oauth2.googleapis.com/token': { access_token: 'at-1', expires_in: 3600 }, '/messages?': {} };

const link = (over: Row = {}): Row => ({
  user_id: 'user_1',
  email: 'me@example.com',
  refresh_token_enc: encryptSecret(REFRESH, KEY),
  connected_at: '2026-12-01T00:00:00.000Z',
  last_synced_at: null,
  last_error: null,
  ...over,
});
const only = () => tables.gmail_links[0];
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  for (const t of Object.keys(tables)) delete tables[t];
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'the-client-secret');
  vi.stubEnv('GMAIL_TOKEN_KEY', KEY);
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a Gmail link only a reconnect can fix', () => {
  it('is marked when its token was sealed with another key, and the log says why without the token', async () => {
    const sealed = encryptSecret(REFRESH, 'the-key-before-the-move');
    tables.gmail_links = [link({ refresh_token_enc: sealed })];
    const fetch = mockFetch(google);
    expect((await syncGmail(fakeDb(tables), 'user_1')).error).toBe(GMAIL_RECONNECT);
    expect(only().last_error).toBe(GMAIL_RECONNECT);
    expect(fetch).not.toHaveBeenCalled();
    const log = logged.mock.calls.flat().join(' ');
    expect(log).toContain('GMAIL_TOKEN_KEY');
    for (const secret of [REFRESH, sealed, KEY, 'the-client-secret']) expect(log).not.toContain(secret);
  });

  it.each(['invalid_grant', 'unauthorized_client'])('is marked when Google answers %s', async (code) => {
    tables.gmail_links = [link()];
    mockFetch({ 'oauth2.googleapis.com/token': refused(code) });
    expect((await syncGmail(fakeDb(tables), 'user_1')).error).toBe(GMAIL_RECONNECT);
    expect(only().last_error).toBe(GMAIL_RECONNECT);
    expect(logged.mock.calls.flat().join(' ')).toContain(code);
  });

  it('is not marked by a Google outage: the next cycle tries again', async () => {
    tables.gmail_links = [link()];
    mockFetch({ 'oauth2.googleapis.com/token': refused('internal_failure', 500) });
    expect((await syncGmail(fakeDb(tables), 'user_1')).error).toMatch(/retry on the next cycle/);
    const fetch = mockFetch(google);
    expect(await syncAllGmail(fakeDb(tables), Date.now() + 60_000)).toHaveLength(1);
    expect(fetch).toHaveBeenCalled();
    expect(only().last_error).toBeNull();
  });

  it('is left alone by the cycle, the scan and the alert sources until you reconnect', async () => {
    tables.gmail_links = [link({ last_error: GMAIL_RECONNECT })];
    const fetch = mockFetch(google);
    expect(await syncAllGmail(fakeDb(tables), Date.now() + 60_000)).toEqual([]);
    expect(await syncGmailIfStale(fakeDb(tables), 'user_1')).toMatchObject({ linked: true, error: GMAIL_RECONNECT });
    expect(await scrapeAlertEmails('indeed_email')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it('is found dead at once when access is revoked while an access token is still cached', async () => {
    tables.gmail_links = [link()];
    mockFetch(google);
    await syncGmail(fakeDb(tables), 'user_1');
    const revoked = { 'oauth2.googleapis.com/token': refused('invalid_grant') };
    mockFetch({ ...revoked, '/messages?': Response.json({}, { status: 401 }) });
    expect((await syncGmail(fakeDb(tables), 'user_1')).error).toBe(GMAIL_RECONNECT);
  });
});

describe('alert sources on a dead link', () => {
  it('mark the link instead of showing the crypto error', async () => {
    tables.gmail_links = [link({ refresh_token_enc: encryptSecret(REFRESH, 'the-key-before-the-move') })];
    mockFetch(google);
    expect(await scrapeAlertEmails('indeed_email')).toEqual([]);
    expect(only().last_error).toBe(GMAIL_RECONNECT);
    expect((tables.source_state?.[0]?.notes as Row | undefined)?.error ?? null).toBeNull();
  });

  it('all say what the link says, and forget what was read before you reconnected', () => {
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
  const back = () =>
    callback(
      new NextRequest('https://radar-jobs.tech/api/gmail/callback?code=c&state=s', {
        headers: { cookie: `${GMAIL_STATE_COOKIE}=s` },
      }),
    );

  it('seals the new token with the current key, clears the error and reads the mail it missed', async () => {
    tables.gmail_links = [
      link({
        refresh_token_enc: encryptSecret(REFRESH, 'the-key-before-the-move'),
        last_synced_at: '2026-12-18T00:00:00.000Z',
        last_error: GMAIL_RECONNECT,
      }),
    ];
    mockFetch({
      'oauth2.googleapis.com/token': { access_token: 'at-new', refresh_token: '1//new', expires_in: 3600 },
      '/profile': { emailAddress: 'me@example.com' },
    });
    expect((await back()).headers.get('location')).toContain('gmail=connected');
    expect(tables.gmail_links).toHaveLength(1);
    expect(decryptSecret(only().refresh_token_enc as string, KEY)).toBe('1//new');
    expect(only()).toMatchObject({ last_error: null, last_synced_at: null });
    const fetch = mockFetch(google);
    expect((await syncGmail(fakeDb(tables), 'user_1')).error).toBeUndefined();
    expect(fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('/messages?'))).toContain('30d');
  });

  it('to another inbox stops using the old inbox’s access token', async () => {
    tables.gmail_links = [link()];
    mockFetch(google);
    await syncGmail(fakeDb(tables), 'user_1');
    mockFetch({
      'oauth2.googleapis.com/token': { access_token: 'at-other', refresh_token: '1//other', expires_in: 3600 },
      '/profile': { emailAddress: 'other@example.com' },
    });
    await back();
    const fetch = mockFetch({ ...google, 'oauth2.googleapis.com/token': { access_token: 'at-other' } });
    await syncGmail(fakeDb(tables), 'user_1');
    const read = fetch.mock.calls.find(([u]) => String(u).includes('/messages?')) as unknown as [string, RequestInit];
    expect(read[1].headers).toMatchObject({ authorization: 'Bearer at-other' });
  });

  it('that finishes during a read is not marked dead by that read', async () => {
    tables.gmail_links = [link()];
    vi.stubGlobal('fetch', async () => {
      Object.assign(only(), { connected_at: '2026-12-18T10:00:00.000Z' });
      return refused('invalid_grant');
    });
    await syncGmail(fakeDb(tables), 'user_1');
    expect(only().last_error).toBeNull();
  });
});
