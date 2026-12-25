import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { hashKey } from '@/lib/outreach/agent-key';
import { called } from '@/lib/supabase/fake';
import { outreachDb } from '@/test/outreach-db';
import { DELETE, GET, POST } from './route';

const { db, clerk } = vi.hoisted(() => ({
  db: { current: null as unknown },
  clerk: { userId: null as string | null },
}));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => clerk }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

let fake: ReturnType<typeof outreachDb>;
let user = 0;
const open = (missing = false) => {
  fake = outreachDb({ missing });
  db.current = fake.db;
  clerk.userId = 'uk' + ++user;
};
beforeEach(() => open());
const call = async (handler: (req: NextRequest) => Promise<Response>, body?: unknown, key?: string) => {
  const res = await handler(
    new NextRequest('https://radar.test/api/settings/agent-keys', {
      method: body ? 'POST' : 'GET',
      ...(body ? { body: JSON.stringify(body) } : {}),
      headers: key ? { authorization: 'Bearer ' + key } : {},
    }),
  );
  return { status: res.status, body: await res.json() };
};

it('shows a key once, and keeps only its hash', async () => {
  const made = await call(POST, { name: 'laptop' });
  expect(made.status).toBe(201);
  const { key, last4, id } = made.body;
  expect(key).toMatch(/^radar_ak_[\w-]{43}$/);
  expect(fake.tables.agent_keys).toMatchObject([{ user_id: clerk.userId, key_hash: hashKey(key), last4 }]);
  expect(JSON.stringify(fake.log)).not.toContain(key);
  const list = await call(GET);
  expect(list.body).toMatchObject({ available: true, keys: [{ id, name: 'laptop', last4 }] });
  expect(fake.log.filter((q) => q.table === 'agent_keys' && q.calls[0][0] === 'select')[0].calls[0][1]).not.toMatch(
    /key_hash/,
  );
  expect((await call(DELETE, { id })).status).toBe(200);
  expect((await call(GET)).body.keys).toEqual([]);
  expect((await call(DELETE, { id })).status).toBe(404);
  expect(fake.tables.audit_log.map((r) => r.action)).toEqual(['agent_key.create', 'agent_key.revoke']);
});

it('opens for a session alone: never for an agent key, nor for another account', async () => {
  const { key, id } = (await call(POST, { name: 'laptop' })).body;
  for (const r of [
    await call(GET, undefined, key),
    await call(POST, { name: 'x' }, key),
    await call(DELETE, { id }, key),
  ])
    expect(r.status).toBe(401);
  clerk.userId = 'someone else';
  expect((await call(GET)).body.keys).toEqual([]);
  expect((await call(DELETE, { id })).status).toBe(404);
  expect(fake.tables.agent_keys[0].revoked_at).toBeNull();
  expect(called(fake.log.at(-1)!, 'eq', 'user_id', 'someone else')).toBe(true);
  clerk.userId = null;
  expect((await call(GET)).status).toBe(401);
});

it('holds ten live keys, each with a name', async () => {
  expect((await call(POST, { name: ' ' })).status).toBe(400);
  for (let i = 0; i < 10; i++) fake.add('agent_keys', { user_id: clerk.userId, name: 'k' + i });
  expect((await call(POST, { name: 'one more' })).status).toBe(400);
  expect(fake.tables.agent_keys).toHaveLength(10);
});

it('says when the table is not there yet', async () => {
  open(true);
  expect(await call(GET)).toEqual({ status: 200, body: { available: false, keys: [] } });
  expect((await call(POST, { name: 'x' })).status).toBe(409);
  expect((await call(DELETE, { id: '00000000-0000-4000-8000-000000000001' })).status).toBe(409);
});
