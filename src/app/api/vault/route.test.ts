// PATCH { ids, lane }: only your own new matches, and only RADAR's own mark is written over.
import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { BROUGHT_BACK } from '@/lib/discovery/filters';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'user_a' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

const ID = '00000000-0000-4000-8000-00000000000a';
const patch = async (lane: string, rows: unknown[] = [{ id: ID }]) => {
  const fake = fakeDb(() => ({ data: rows }));
  db.current = fake.db;
  const { PATCH } = await import('./route');
  const res = await PATCH(
    new NextRequest('https://x.io/api/vault', { method: 'PATCH', body: JSON.stringify({ ids: [ID], lane }) }),
  );
  return { status: res.status, body: await res.json(), log: fake.log };
};

it.each([
  ['main', { notes: BROUGHT_BACK }, ['is', 'notes', null]],
  ['maybe', { notes: null }, ['eq', 'notes', BROUGHT_BACK]],
])('lane %s writes the mark on your own new matches only', async (lane, written, only) => {
  const { body, log } = await patch(lane);
  expect(body).toEqual({ updated: 1 });
  expect(log).toHaveLength(1);
  const { calls } = log[0] as Recorded;
  for (const call of [
    ['update', written],
    ['eq', 'user_id', 'user_a'],
    ['eq', 'status', 'new'],
    ['in', 'id', [ID]],
    only,
  ])
    expect(calls).toContainEqual(call);
});

it('says when nothing was moved, and takes no other lane', async () => {
  expect((await patch('main', [])).body).toEqual({ updated: 0 });
  const other = await patch('elsewhere');
  expect(other.status).toBe(400);
  expect(other.log).toHaveLength(0);
});
