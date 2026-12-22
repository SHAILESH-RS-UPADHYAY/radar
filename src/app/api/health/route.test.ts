import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { reconEveryHours } from '@/lib/env';
import { GET } from './route';

let lastRun: string | null;
vi.mock('@/lib/supabase/client', () => ({
  createServerClient: () =>
    fakeDb((q) => (q.table === 'source_state' && lastRun ? { data: { synced_at: lastRun } } : { data: null })).db,
}));

const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
const health = async () => (await GET()).json();

beforeEach(() => {
  for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'GEMINI_API_KEY']) vi.stubEnv(name, 'x');
  vi.stubEnv('RADAR_RECON_EVERY_H', '');
  vi.stubEnv('RADAR_SCOUT_EVERY_H', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('hours between Recon runs', () => {
  it('come from the new name, else the old one, else 6', () => {
    expect(reconEveryHours()).toBe(6);
    vi.stubEnv('RADAR_SCOUT_EVERY_H', '3');
    expect(reconEveryHours()).toBe(3);
    vi.stubEnv('RADAR_RECON_EVERY_H', '12');
    expect(reconEveryHours()).toBe(12);
  });

  it('are never a typo, zero or less than one', () => {
    vi.stubEnv('RADAR_RECON_EVERY_H', 'six');
    expect(reconEveryHours()).toBe(6);
    vi.stubEnv('RADAR_RECON_EVERY_H', '0');
    expect(reconEveryHours()).toBe(6);
    vi.stubEnv('RADAR_RECON_EVERY_H', '0.01');
    expect(reconEveryHours()).toBe(1);
  });
});

describe('/api/health', () => {
  it('reports the worker as recon, and under its old name too', async () => {
    lastRun = ago(5);
    const body = await health();
    expect(body.recon).toEqual({ lastRunAt: lastRun, stale: false });
    expect(body.scout).toEqual(body.recon);
  });

  it('calls it stale after two missed runs, by the old setting as well, and null before the first run', async () => {
    lastRun = ago(5);
    vi.stubEnv('RADAR_SCOUT_EVERY_H', '2');
    expect((await health()).recon.stale).toBe(true);
    lastRun = null;
    expect((await health()).recon).toBeNull();
  });
});
