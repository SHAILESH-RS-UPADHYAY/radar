import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeDb, type Row } from '@/test/fake-db';
import { PATCH } from './route';

const tables: Record<string, Row[]> = {};
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => fakeDb(tables) }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'user_1' }) }));

const MAIL = '11111111-1111-4111-8111-111111111111';
const POSTED = '22222222-2222-4222-8222-222222222222';
const THEIRS = '33333333-3333-4333-8333-333333333333';
const job = {
  url: 'https://jobs.lever.co/acme/1',
  title: 'AI Engineer',
  company: 'Acme',
  description: 'Build agents.',
};
const patch = (id: string, details: unknown) =>
  PATCH(
    new NextRequest('https://radar-jobs.tech/api/ops', { method: 'PATCH', body: JSON.stringify({ id, job: details }) }),
  );

beforeEach(() => {
  tables.match_scores = [
    { id: MAIL, user_id: 'user_1', job_id: 'j1', status: 'applied', stage: 'interview' },
    { id: POSTED, user_id: 'user_1', job_id: 'j2', status: 'applied', stage: 'applied' },
    { id: THEIRS, user_id: 'user_2', job_id: 'j3', status: 'applied', stage: 'applied' },
  ];
  tables.jobs = ['mail:a', 'gh-2', 'mail:b'].map((external_id, i) => ({
    id: 'j' + (i + 1),
    external_id,
    title: 'Application',
    employer: 'Acme Hiring',
    apply_url: 'https://mail.google.com/',
  }));
});

it('fills in an application read from Gmail and keeps its stage', async () => {
  expect((await patch(MAIL, job)).status).toBe(200);
  expect(tables.jobs[0]).toMatchObject({
    title: 'AI Engineer',
    employer: 'Acme',
    apply_url: job.url,
    description: 'Build agents.',
  });
  expect(tables.match_scores[0].stage).toBe('interview');
});

it("leaves a shared posting and another user's application alone", async () => {
  expect((await patch(POSTED, job)).status).toBe(409);
  expect((await patch(THEIRS, job)).status).toBe(404);
  expect(tables.jobs.every((j) => j.title === 'Application')).toBe(true);
});

it('refuses a link that is not https', async () => {
  expect((await patch(MAIL, { ...job, url: 'javascript:alert(1)' })).status).toBe(400);
});
