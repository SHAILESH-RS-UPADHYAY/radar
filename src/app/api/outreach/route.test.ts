import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { called, type Recorded } from '@/lib/supabase/fake';
import { hashKey, newAgentKey } from '@/lib/outreach/agent-key';
import { outreachDb, type Row } from '@/test/outreach-db';
import { DELETE as drop, PATCH } from './[id]/route';
import { GET as check } from './check/route';
import { GET as exportCsv } from './export/route';
import { POST as importList } from './import/route';
import { GET, POST } from './route';

const { db, clerk } = vi.hoisted(() => ({
  db: { current: null as unknown },
  clerk: { userId: null as string | null },
}));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => clerk }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

let fake: ReturnType<typeof outreachDb>;
const open = (options?: Parameters<typeof outreachDb>[0]) => {
  fake = outreachDb(options);
  db.current = fake.db;
};
let user = 0;
beforeEach(() => {
  open();
  clerk.userId = 'ua' + ++user; // a new one each time: the rate limit remembers
});

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const call = async (
  handler: unknown,
  {
    path = '',
    body,
    key,
    ip = 't' + user,
    id = '',
  }: {
    path?: string;
    body?: unknown;
    key?: string;
    ip?: string;
    id?: string;
  } = {},
) => {
  const req = new NextRequest('https://radar.test/api/outreach' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-forwarded-for': '9.9.9.9, ' + ip, ...(key !== undefined && { authorization: 'Bearer ' + key }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve({ id }) });
  const text = await res.text();
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
};
const withKey = (owner: string, over: Row = {}) => {
  const key = newAgentKey();
  const row = fake.add('agent_keys', { user_id: owner, name: 'laptop', key_hash: hashKey(key), ...over });
  return { key, row };
};
const outreachQueries = () => fake.log.filter((q) => q.table === 'outreach_log');
const rows = () => fake.tables.outreach_log;

const DM = {
  kind: 'linkedin_dm',
  person_profile_url: 'https://www.linkedin.com/in/asha-test/?utm_source=x',
  company: 'Acme',
};
const MAIL = { kind: 'cold_mail', person_email: 'Asha@Example.com', company: 'Acme' };
const JOB = { kind: 'careers_apply', job_url: 'https://jobs.example.com/roles/7?utm_source=x', company: 'Acme' };

describe('who may call it', () => {
  it('nobody without a session or a key', async () => {
    clerk.userId = null;
    for (const h of [GET, check, exportCsv]) expect((await call(h)).status).toBe(401);
    for (const h of [POST, importList, PATCH, drop]) expect((await call(h, { body: {} })).status).toBe(401);
    expect(fake.log).toEqual([]);
  });

  it('a live key, as its owner, whatever session came along', async () => {
    const { key, row } = withKey('owner');
    const made = await call(POST, { key, body: DM });
    expect(made).toMatchObject({ status: 201, body: { created: true, entry: { done_by: 'laptop', status: 'sent' } } });
    expect(rows()[0].user_id).toBe('owner');
    expect(row.last_used_at).toBeTruthy();
    await call(GET, { key });
    expect(fake.log.filter((q) => q.table === 'agent_keys' && q.calls[0][0] === 'update')).toHaveLength(1);
    expect(JSON.stringify(fake.log)).not.toContain(key);
  });

  it('not a wrong, cut or revoked key, even beside a good session', async () => {
    const revoked = withKey('owner', { revoked_at: '2026-12-01T00:00:00Z' }).key;
    for (const key of [newAgentKey(), 'radar_ak_short', 'radar_ak_', revoked])
      expect((await call(GET, { key })).status).toBe(401);
    expect(outreachQueries()).toEqual([]);
  });

  it('a key 60 times a minute, and ten wrong keys an address', async () => {
    const { key } = withKey('owner');
    const codes = [];
    for (let i = 0; i < 61; i++) codes.push((await call(check, { key, path: '/check?company=x' })).status);
    expect([codes[59], codes[60]]).toEqual([200, 429]);
    const wrong = [];
    for (let i = 0; i < 11; i++) wrong.push((await call(GET, { key: newAgentKey(), ip: '1.2.3.4' })).status);
    expect([wrong[9], wrong[10]]).toEqual([401, 429]);
    // A good key behind the same address still works.
    expect((await call(GET, { key: withKey('owner').key, ip: '1.2.3.4' })).status).toBe(200);
  });

  it('a key cannot delete, the owner can', async () => {
    const id = (await call(POST, { body: DM })).body.entry.id;
    expect((await call(drop, { id, body: {}, key: withKey(clerk.userId!).key })).status).toBe(403);
    expect((await call(drop, { id, body: {} })).status).toBe(200);
    expect(rows()).toEqual([]);
  });
});

describe('the same act', () => {
  it('is one row: the second log answers the first', async () => {
    const first = (await call(POST, { body: DM })).body.entry;
    const again = await call(POST, {
      body: { ...DM, person_profile_url: 'in.linkedin.com/in/Asha-Test', notes: 'second' },
    });
    expect(again).toMatchObject({ status: 200, body: { created: false, entry: { id: first.id, notes: null } } });
    expect(again.body.updated).toBeUndefined();
    expect(rows()).toHaveLength(1);
  });

  it('is one row when two tools log it at the same moment', async () => {
    const both = await Promise.all([call(POST, { body: MAIL }), call(POST, { body: MAIL })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(both[0].body.entry.id).toBe(both[1].body.entry.id);
    expect(rows()).toHaveLength(1);
  });

  it('moves a plan forward, once', async () => {
    const plan = await call(POST, { body: { ...MAIL, kind: 'gmail_draft', person_name: 'Asha' } });
    expect(plan.body.entry).toMatchObject({ status: 'drafted', sent_at: null });
    const both = await Promise.all([call(POST, { body: MAIL }), call(POST, { body: MAIL })]);
    expect(both.map((r) => !!r.body.updated).sort()).toEqual([false, true]);
    expect(both.every((r) => r.body.created === false)).toBe(true);
    expect(rows()).toMatchObject([{ kind: 'cold_mail', status: 'sent', person_name: 'Asha', done_by: 'me' }]);
    expect(rows()[0].sent_at).toBeTruthy();
    // And never back to a plan.
    expect((await call(POST, { body: { ...MAIL, status: 'planned' } })).body.entry.status).toBe('sent');
  });

  it('is applied or sent by default, and refuses what is about nobody', async () => {
    expect((await call(POST, { body: JOB })).body.entry.status).toBe('applied');
    expect((await call(POST, { body: { kind: 'other' } })).status).toBe(400);
    expect((await call(POST, { body: { ...DM, user_id: 'ub' } })).status).toBe(400);
  });

  it('cannot be reached by an edit either', async () => {
    const a = (await call(POST, { body: MAIL })).body.entry;
    const b = (await call(POST, { body: { ...MAIL, person_email: 'b@example.com' } })).body.entry;
    const r = await call(PATCH, { id: b.id, body: { person_email: a.person_email } });
    expect(r).toMatchObject({ status: 409, body: { entry: { id: a.id } } });
    expect(rows()[1].person_email).toBe('b@example.com');
  });
});

describe('PATCH', () => {
  it('stamps a reply and a send, and keeps a time that is there', async () => {
    const { id } = (await call(POST, { body: { ...DM, status: 'planned' } })).body.entry;
    const sent = (await call(PATCH, { id, body: { status: 'sent' } })).body.entry;
    expect(sent.sent_at).toBeTruthy();
    const replied = (await call(PATCH, { id, body: { status: 'replied' } })).body.entry;
    expect(replied).toMatchObject({ status: 'replied', sent_at: sent.sent_at });
    expect(replied.last_reply_at).toBeTruthy();
  });
  it('reads the keys again, and never leaves a row about nobody', async () => {
    const { id } = (await call(POST, { body: MAIL })).body.entry;
    await call(PATCH, { id, body: { person_email: 'New@Example.com' } });
    expect(rows()[0]).toMatchObject({ email_key: 'new@example.com', dedupe_key: 'mail:new@example.com' });
    expect((await call(PATCH, { id, body: { person_email: null, company: null } })).status).toBe(400);
  });
});

describe('one owner’s rows', () => {
  it('every query carries the caller, and another account’s row is not found', async () => {
    const mine = clerk.userId!;
    const theirs = fake.add('outreach_log', {
      ...DM,
      status: 'planned',
      user_id: 'ub',
      dedupe_key: 'dm:linkedin.com/in/asha-test',
      profile_key: 'linkedin.com/in/asha-test',
      tags: [],
    });
    const before = structuredClone(theirs);
    expect((await call(check, { path: '/check?profile=linkedin.com/in/asha-test' })).body.exists).toBe(false);
    expect((await call(GET, { path: '?stats=1' })).body).toMatchObject({ entries: [], total: 0 });
    expect(await call(exportCsv)).toMatchObject({ status: 200, body: expect.not.stringContaining('asha-test') });
    expect((await call(PATCH, { id: theirs.id, body: { status: 'closed' } })).status).toBe(404);
    expect((await call(drop, { id: theirs.id, body: {} })).status).toBe(404);
    expect((await call(POST, { body: DM })).status).toBe(201);
    expect((await call(POST, { body: DM })).status).toBe(200);
    expect((await call(importList, { body: { entries: [{ ...DM, person_name: 'A' }, JOB] } })).status).toBe(200);
    expect(theirs).toEqual(before);
    const pinned = (q: Recorded) => {
      const written = q.calls.find((c) => c[0] === 'insert' || c[0] === 'upsert')?.[1];
      return written
        ? ([] as Row[]).concat(written as Row).every((r) => r.user_id === mine)
        : called(q, 'eq', 'user_id', mine);
    };
    expect(outreachQueries().length).toBeGreaterThan(10);
    expect(outreachQueries().filter((q) => !pinned(q))).toEqual([]);
  });
});

describe('check', () => {
  it('says what matched, and a plan is not done', async () => {
    await call(POST, { body: { ...DM, status: 'planned' } });
    const path = '/check?profile=https://in.linkedin.com/in/asha-test&company=ACME%20Inc';
    expect((await call(check, { path })).body).toMatchObject({
      exists: true,
      done: false,
      matches: [{ by: ['profile', 'company'] }],
    });
    // Someone else at the company was written to: worth knowing, but this person was not.
    await call(POST, { body: MAIL });
    const both = (await call(check, { path })).body;
    expect([both.done, both.matches.length]).toEqual([false, 2]);
    expect(both.matches[0]).not.toHaveProperty('email_key');
    expect((await call(check, { path: '/check?email=ASHA@example.com' })).body.done).toBe(true);
  });
  it('needs something to look for', async () => {
    expect((await call(check, { path: '/check?profile=&x=1' })).status).toBe(400);
    expect((await call(check, { path: '/check?profile=https://' })).status).toBe(400);
  });
});

describe('the list', () => {
  const sent = () => outreachQueries()[0].calls;
  it('turns its filters into a query, with the search text as text', async () => {
    const q = encodeURIComponent('a,b)"%_*\\');
    const path = `?kind=cold_mail,linkedin_dm&status=sent&q=${q}&from=2026-12-01&to=2026-12-02&due=1&sort=followup&limit=900&offset=5`;
    expect((await call(GET, { path })).status).toBe(200);
    expect(sent()).toContainEqual(['in', 'kind', ['cold_mail', 'linkedin_dm']]);
    expect(sent()).toContainEqual(['in', 'status', ['sent']]);
    expect(sent()).toContainEqual(['in', 'status', ['sent', 'applied', 'no_reply']]);
    expect(sent()).toContainEqual(['range', 5, 204]);
    const ors = sent()
      .filter((c) => c[0] === 'or')
      .map((c) => String(c[1]));
    expect(ors[0]).toContain(String.raw`person_name.ilike."%a,b)\"\\%\\__\\\\%",company.`);
    // Midnight in India.
    expect(ors[1]).toContain('sent_at.gte."2026-11-30T18:30:00.000Z"');
    expect(ors[2]).toContain('created_at.lt."2026-12-02T18:30:00.000Z"');
  });
  it('refuses a filter it does not know', async () => {
    for (const path of ['?kind=fax', '?status=x', '?from=1st', '?tz=Mars/Base', '?limit=0', '?sort=x'])
      expect((await call(GET, { path })).status, path).toBe(400);
  });
});

describe('import', () => {
  const list = [MAIL, { ...MAIL, notes: 'again' }, JOB, { ...DM, status: 'planned' }];
  it('previews, then merges, and says which rows were already there', async () => {
    const dry = await call(importList, { body: { entries: list, dryRun: true } });
    expect(dry.body).toEqual({ created: 3, merged: 0, results: ['created', 'repeat', 'created', 'created'] });
    expect(rows()).toEqual([]);
    expect((await call(importList, { body: { entries: list } })).body).toEqual(dry.body);
    expect(rows()[0].notes).toBe('again');
    const twice = (await call(importList, { body: { entries: list } })).body;
    expect(twice).toEqual({ created: 0, merged: 3, results: ['exists', 'repeat', 'exists', 'exists'] });
    expect(rows()).toHaveLength(3);
  });
  it('fills what is empty, keeps what is there, and never moves a status back', async () => {
    await call(POST, { body: { ...MAIL, notes: 'mine', status: 'replied' } });
    await call(importList, {
      body: { entries: [{ ...MAIL, company: '', notes: 'theirs', person_name: 'Asha', status: 'sent' }] },
    });
    expect(rows()).toMatchObject([{ notes: 'mine', company: 'Acme', person_name: 'Asha', status: 'replied' }]);
    await call(importList, { body: { entries: [{ ...MAIL, status: 'interview' }] } });
    expect(rows()[0].status).toBe('interview');
  });
  it('takes 500 at most', async () => {
    const entries = Array.from({ length: 501 }, (_, i) => ({ kind: 'other', company: 'c' + i }));
    expect((await call(importList, { body: { entries } })).status).toBe(400);
  });
});

it('before migration 052 the list is empty and everything else says so', async () => {
  open({ missing: true });
  expect(await call(GET, { path: '?stats=1' })).toEqual({ status: 200, body: { ready: false, entries: [], total: 0 } });
  const id = '00000000-0000-4000-8000-000000000001';
  for (const r of [
    await call(POST, { body: DM }),
    await call(PATCH, { id, body: { status: 'sent' } }),
    await call(drop, { id, body: {} }),
    await call(importList, { body: { entries: [DM] } }),
    await call(check, { path: '/check?company=x' }),
    await call(exportCsv),
  ])
    expect(r).toMatchObject({ status: 409, body: { error: expect.stringContaining('database') } });
});

describe('what the review of this page found', () => {
  const dm = { kind: 'linkedin_dm', person_profile_url: 'https://www.linkedin.com/in/asha' };
  const asha = '/check?profile=https://www.linkedin.com/in/asha';
  const log = async (body: Row) => (await call(POST, { body })).body.entry as Row;

  it('a plan that is closed was never done, and a closed act stays done', async () => {
    const { id } = await log({ ...dm, status: 'planned' });
    await call(PATCH, { id: id as string, body: { status: 'closed' } });
    expect((await call(check, { path: asha })).body).toMatchObject({ exists: true, done: false });
    // From a list without dates: when it is closed later, it still counts.
    open();
    await call(importList, { body: { entries: [{ ...dm, status: 'sent' }] } });
    const [row] = fake.tables.outreach_log;
    expect(row.sent_at).toBeNull();
    await call(PATCH, { id: row.id as string, body: { status: 'closed' } });
    expect((await call(check, { path: asha })).body.done).toBe(true);
  });

  it('a day alone is that day on both sides of the ocean', async () => {
    expect((await log({ ...dm, sent_at: '2026-12-25' })).sent_at).toBe('2026-12-25T12:00:00.000Z');
  });

  it('an edit that lands between the read and the write of another one is kept, keys included', async () => {
    const { id } = await log({ kind: 'cold_mail', person_email: 'a@x.example' });
    const [row] = fake.tables.outreach_log;
    // The other edit: right after the first read of this one.
    const from = fake.db.from.bind(fake.db);
    let reads = 0;
    db.current = {
      from: (t: string) => {
        if (t === 'outreach_log' && ++reads === 2)
          Object.assign(row, { person_email: 'b@x.example', email_key: 'b@x.example', updated_at: 'other' });
        return from(t);
      },
    };
    const { body } = await call(PATCH, { id: id as string, body: { notes: 'hi' } });
    expect(body.entry).toMatchObject({ notes: 'hi', person_email: 'b@x.example' });
    expect(row).toMatchObject({ email_key: 'b@x.example', dedupe_key: 'mail:b@x.example' });
  });

  it('a cleared follow-up does not come back with the next import', async () => {
    const entry = { ...dm, status: 'sent', followup_due: '2026-12-24' };
    await call(importList, { body: { entries: [entry] } });
    const [row] = fake.tables.outreach_log;
    await call(PATCH, { id: row.id as string, body: { followup_due: null } });
    await call(importList, { body: { entries: [{ ...entry, notes: 'new' }] } });
    expect(fake.tables.outreach_log[0]).toMatchObject({ followup_due: null, notes: 'new' });
  });

  it('refuses a check it cannot answer', async () => {
    expect((await call(check, { path: '/check?profile=asha' })).status).toBe(400);
  });
});
