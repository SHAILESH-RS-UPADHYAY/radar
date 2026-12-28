import type { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { called, fakeDb, methods } from '@/lib/supabase/fake';
import { POST } from './route';

const at = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@clerk/nextjs/webhooks', () => ({
  verifyWebhook: async () => ({ type: 'user.deleted', data: { id: 'user_a' } }),
}));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => at.db }));

const deleted = async (answer?: Parameters<typeof fakeDb>[0]) => {
  const { db, log } = fakeDb(answer);
  at.db = db;
  return { status: (await POST({} as NextRequest)).status, log };
};

it('a deleted account is gone from every table that names it, and nobody else loses anything', async () => {
  const { status, log } = await deleted();
  expect(status).toBe(200);
  const pinned = [
    ['user_profiles', 'id', 'user_a'],
    ['usage_daily', 'user_id', 'user_a'],
    ['audit_log', 'actor', 'user_a'],
    ['audit_log', 'target', 'user_a'],
    ['legacy_clerk_users', 'claimed_by', 'user_a'],
    ['source_state', 'source', 'alert-owner:user_a'],
  ];
  expect(log.map((q) => q.table)).toEqual(pinned.map((p) => p[0]));
  pinned.forEach(([, column, value], i) => expect(called(log[i], 'eq', column, value), column).toBe(true));
});

it('its alert jobs stay in a list, so they do not turn up in the account that linked Gmail first', async () => {
  const { log } = await deleted();
  const alerts = log.find((q) => q.table === 'source_state')!;
  expect(methods(alerts)).toEqual(['update', 'eq']);
  expect(JSON.stringify(alerts.calls[0])).toMatch(/"alert-owner:[0-9a-f-]{36}"/);
});

it('a delete that failed answers 5xx, so Clerk sends it again; a table that is not there yet does not', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const fail = (code: string) => (q: { table: string }) =>
    q.table === 'audit_log' ? { error: { code, message: 'down' } } : undefined;
  expect((await deleted(fail('57014'))).status).toBe(500);
  expect((await deleted(fail('42P01'))).status).toBe(200);
});
