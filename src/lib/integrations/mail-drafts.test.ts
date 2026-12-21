import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { authUrl, WRITE_SCOPES, type GmailMessage } from './gmail';
import { canWrite, draftForInterview, meetingTime, replyDraft } from './mail-drafts';

const NOW = new Date('2026-12-21T10:00:00Z');
const msg: GmailMessage = {
  id: 'm1',
  threadId: 't1',
  payload: {
    headers: [
      { name: 'From', value: 'Priya <priya@acme.dev>' },
      { name: 'Subject', value: 'Interview for AI Engineer' },
      { name: 'Message-ID', value: '<abc@acme.dev>' },
    ],
  },
};

describe('reading a time from a mail', () => {
  it.each([
    ['Can we talk on 23 Dec 2026 at 3:30 PM IST?', '2026-12-23T15:30:00'],
    ['December 24, 2026, 15:00 works for us', '2026-12-24T15:00:00'],
    ['Slot: 2026-12-28 11:00', '2026-12-28T11:00:00'],
    ['on 05/01/2027 10 am', '2027-01-05T10:00:00'],
    ['Are you free Jan 3rd at 12 pm?', '2027-01-03T12:00:00'],
    ['Tuesday 22nd December 9:15 am', '2026-12-22T09:15:00'],
  ])('%s', (text, at) => expect(meetingTime(text, NOW)).toBe(at));
  it('finds no time where there is none', () => {
    expect(meetingTime('We will get back to you within 3 days', NOW)).toBeNull();
    expect(meetingTime('Applied on 12 Dec 2026, 3 roles open', NOW)).toBeNull();
  });
});

describe('the reply draft', () => {
  it('answers in the thread, to the sender, in plain words', () => {
    const raw = replyDraft(msg, 'Asha Rao');
    expect(raw).toContain('To: Priya <priya@acme.dev>');
    expect(raw).toContain('Subject: Re: Interview for AI Engineer');
    expect(raw).toContain('In-Reply-To: <abc@acme.dev>');
    expect(raw).toMatch(/Regards,\r\nAsha Rao$/);
  });
  it('asks Google for write scopes only behind CONNECT DRAFTS', () => {
    const cfg = { clientId: 'c', clientSecret: 's', tokenKey: 'k'.repeat(32), redirectUri: 'https://x/cb' };
    expect(authUrl(cfg, 'st')).not.toContain('gmail.compose');
    expect(new URL(authUrl(cfg, 'st', true)).searchParams.get('scope')).toContain(WRITE_SCOPES.join(' '));
    expect(canWrite(['https://www.googleapis.com/auth/gmail.readonly'])).toBe(false);
    expect(canWrite(WRITE_SCOPES)).toBe(true);
  });
});

describe('an interview mail', () => {
  const urls: string[] = [];
  beforeEach(() => {
    urls.length = 0;
    vi.stubEnv('RADAR_FLAGS', 'mail_drafts');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (urls.push(url), new Response(JSON.stringify({ id: 'x' }), { status: 200 }))),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const mail = {
    subject: 'Interview',
    body: 'Join us on 23 Dec 2026 at 3 pm',
    company: 'Acme',
    matchId: 'a1',
    at: NOW.toISOString(),
  };
  const db = (fresh = true) =>
    fakeDb((q) => (q.table === 'ops_events' ? { data: fresh ? [{ id: 'e' }] : [] } : { data: { full_name: 'Asha' } }))
      .db;

  it('writes a draft and a tentative hold with no guests, and never sends', async () => {
    expect(await draftForInterview(db(), 'ua', 'tok', msg, mail, WRITE_SCOPES, NOW)).toEqual({
      draft: true,
      hold: true,
    });
    expect(urls[0]).toContain('/users/me/drafts');
    expect(urls[1]).toContain('sendUpdates=none');
    expect(urls.some((u) => /messages\/send|drafts\/send/.test(u))).toBe(false);
    const event = JSON.parse(
      ((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[1][1] as RequestInit).body as string,
    );
    expect(event).toMatchObject({ status: 'tentative', start: { dateTime: '2026-12-23T15:00:00' } });
    expect(event.attendees).toBeUndefined();
  });
  it('does each mail once, and nothing without the scopes or the flag', async () => {
    expect(await draftForInterview(db(false), 'ua', 'tok', msg, mail, WRITE_SCOPES, NOW)).toEqual({
      draft: false,
      hold: false,
    });
    expect(await draftForInterview(db(), 'ua', 'tok', msg, mail, ['openid'], NOW)).toEqual({
      draft: false,
      hold: false,
    });
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await draftForInterview(db(), 'ua', 'tok', msg, mail, WRITE_SCOPES, NOW)).toEqual({
      draft: false,
      hold: false,
    });
    expect(urls).toHaveLength(0);
  });
});
