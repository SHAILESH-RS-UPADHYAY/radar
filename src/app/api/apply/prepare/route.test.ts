// A form's answers follow the account that asks for them: its own country, its own city and its own languages.
import { afterEach, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { POST } from './route';

const { db } = vi.hoisted(() => ({ db: { current: null as unknown } }));
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'ua' }),
  currentUser: async () => ({ fullName: 'Maya Klein', primaryEmailAddress: { emailAddress: 'maya@example.com' } }),
}));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => db.current }));
vi.mock('@/lib/guard', () => ({ guard: async () => null }));
vi.mock('@/lib/apply/fx', async (real) => ({
  ...(await real<typeof import('@/lib/apply/fx')>()),
  usdRates: async () => null,
}));
afterEach(() => vi.unstubAllEnvs());

const asked = ['Country', 'City', 'Which languages do you speak fluently?', 'Will you require visa sponsorship?'];
const answers = async (admin: string) => {
  vi.stubEnv('RADAR_ADMIN_EMAIL', admin);
  const jobs = {
    id: 'j1',
    external_id: '1',
    title: 'Nurse',
    location: 'Berlin, Germany',
    apply_url: 'https://klinik.example/jobs/1',
    companies: { name: 'Klinik', ats_provider: 'manual', ats_identifier: 'klinik' },
  };
  db.current = fakeDb((q) => {
    if (q.table === 'match_scores') return { data: { id: 'm1', job_id: 'j1', jobs } };
    if (q.table !== 'user_profiles') return;
    return {
      data: {
        country: 'Germany',
        location: 'Hamburg, Berlin, Remote',
        resume_text: 'Maya Klein\nBerlin, Germany\nNurse for six years',
        application_kit: { languages: 'German, English', needs_sponsorship: 'no' },
      },
    };
  }).db;
  const fields = asked.map((label, i) => ({ name: 'q' + i, label, type: 'text', required: true }));
  const body = JSON.stringify({ matchId: '3b0f7c5e-8a52-4c0e-9a43-1f0c5b1f2a10', draft: false, fields });
  const res = await POST(new Request('https://radar.test/api/apply/prepare', { method: 'POST', body }) as never);
  expect(res.status).toBe(200);
  return ((await res.json()).fields as { value: string }[]).map((f) => f.value);
};

it('an account in Germany is answered as someone who lives there', async () => {
  expect(await answers('owner@example.com')).toEqual(['Germany', 'Berlin', 'German and English', 'No']);
});

it('the owner’s own account is answered by the owner’s rules, as before', async () => {
  const [, city, languages, visa] = await answers('maya@example.com');
  expect([city, languages, visa]).toEqual(['Hamburg', 'English and Hindi', 'Yes']);
});
