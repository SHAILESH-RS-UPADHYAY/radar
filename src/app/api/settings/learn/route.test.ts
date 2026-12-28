import { expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { POST } from './route';

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: 'ua' }) }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));

/** What is kept as your current pay after you answer a form's question about it. */
const kept = async (country: string, answer: string, kit: object = {}) => {
  const { db: fake, log } = fakeDb((q) =>
    q.table === 'user_profiles' && q.calls[0][0] === 'select' ? { data: { country, application_kit: kit } } : undefined,
  );
  db.current = fake;
  const body = JSON.stringify({ question: 'What is your current annual salary?', answer });
  const res = await POST(new Request('https://radar.test/api/settings/learn', { method: 'POST', body }) as never);
  expect(res.status).toBe(200);
  const saved = log.flatMap((q) => q.calls).find((c) => c[0] === 'update')![1] as {
    application_kit: { current_ctc: string };
  };
  return saved.application_kit.current_ctc;
};

it('a salary is kept in lakhs only for an account that is paid in rupees', async () => {
  expect(await kept('India', '6,50,000')).toBe('6.5');
  expect(await kept('Germany', '60,000')).toBe('60,000');
  expect(await kept('Germany', '6,50,000', { currency: 'INR' })).toBe('6.5');
});
