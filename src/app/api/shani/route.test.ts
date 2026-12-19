import { NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeDb, type Row } from '@/test/fake-db';
import { PATCH } from './route';

const tables: Record<string, Row[]> = {};
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => fakeDb(tables) }));

const TOKEN = 'a'.repeat(40);
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const patch = (body: unknown) =>
  PATCH(
    new NextRequest('https://radar-jobs.tech/api/shani', {
      method: 'PATCH',
      headers: { authorization: 'Bearer ' + TOKEN },
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.stubEnv('SHANI_TOKEN_SHA256', createHash('sha256').update(TOKEN).digest('hex'));
  vi.stubEnv('SHANI_USER_ID', 'user_1');
  tables.match_scores = [
    { id: A, user_id: 'user_1', status: 'applied', stage: 'interview' },
    { id: B, user_id: 'user_1', status: 'new', stage: null },
  ];
});

it('never logs a job as applied from the laptop', async () => {
  expect((await patch({ ids: [B], status: 'applied' })).status).toBe(400);
  expect(tables.match_scores[1].status).toBe('new');
});

it('leaves an application and its stage alone, and moves the rest', async () => {
  const res = await patch({ ids: [A, B], status: 'dismissed' });
  expect(await res.json()).toEqual({ updated: 1 });
  expect(tables.match_scores[0]).toMatchObject({ status: 'applied', stage: 'interview' });
  expect(tables.match_scores[1].status).toBe('dismissed');
});

it('refuses a request without the token', async () => {
  const res = await PATCH(new NextRequest('https://radar-jobs.tech/api/shani', { method: 'PATCH', body: '{}' }));
  expect(res.status).toBe(401);
});
