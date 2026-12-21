import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyFilters, DEFAULT_FILTERS, parseFilters } from '@/lib/vault/filters';
import type { MatchedJob } from '@/components/dashboard/types';
import { AI_COMPANIES, aiSeeds, isAiCompany, isAiRole } from './ai-companies';
import { isRelevantTitle } from './utils';
import { ensureCompaniesSeeded } from './seed';
import { fakeDb, methods } from '@/lib/supabase/fake';

describe('the AI company list', () => {
  it('has a board and a public source on every row, and no board twice', () => {
    expect(AI_COMPANIES.length).toBeGreaterThan(50);
    const boards = new Set<string>();
    for (const c of AI_COMPANIES) {
      expect(['ashby', 'greenhouse', 'lever'], c.name).toContain(c.ats);
      expect(c.careers_url, c.name).toContain(c.slug);
      expect(c.source.length, c.name).toBeGreaterThan(10);
      expect(boards.has(c.ats + ':' + c.slug), c.name).toBe(false);
      boards.add(c.ats + ':' + c.slug);
    }
  });

  it('knows a job by its board or by the employer a job board names, and nothing else', () => {
    expect(isAiCompany({ provider: 'greenhouse', identifier: 'anthropic' })).toBe(true);
    expect(isAiCompany({ provider: 'ashby', identifier: 'OpenAI' })).toBe(true);
    expect(isAiCompany({ provider: 'jsearch', identifier: null, name: 'Cohere Inc' })).toBe(true);
    expect(isAiCompany({ provider: 'hackernews', name: 'Mistral AI' })).toBe(true);
    expect(isAiCompany({ provider: 'greenhouse', identifier: 'stripe', name: 'Stripe' })).toBe(false);
    expect(isAiCompany({ name: 'Writer' })).toBe(false);
    expect(isAiCompany({})).toBe(false);
  });

  it('seeds as startups, India or global, read remotely', () => {
    const s = aiSeeds().find((c) => c.name === 'Sarvam AI')!;
    expect(s).toMatchObject({ ats_provider: 'ashby', ats_identifier: 'sarvam', category: 'Startup', country: 'India' });
  });
});

describe('AI roles', () => {
  it('tags the titles only AI teams use', () => {
    for (const t of [
      'Member of Technical Staff',
      'Founding Engineer',
      'Research Engineer, Pretraining',
      'Applied Scientist',
      'LLM Engineer',
      'Agentic Systems Engineer',
      'Forward Deployed Engineer',
      'Solutions Engineer',
    ])
      expect(isAiRole(t), t).toBe(true);
    for (const t of ['Frontend Engineer', 'Customer Support Agent', 'Data Analyst']) expect(isAiRole(t), t).toBe(false);
  });

  it('keeps a Member of Technical Staff role, which had none of the title words before', () => {
    expect(isRelevantTitle('Member of Technical Staff, Inference')).toBe(true);
    expect(isRelevantTitle('LLM Researcher')).toBe(true);
    expect(isRelevantTitle('Account Executive, AI')).toBe(false);
  });
});

describe('AI FIRST', () => {
  const m = (id: string, score: number, ai?: boolean) => ({ id, score, ai, job: {} }) as unknown as MatchedJob;

  it('puts tagged jobs first and keeps the list order inside each group', () => {
    const list = [m('a', 90), m('b', 85, true), m('c', 80), m('d', 70, true)];
    const sorted = applyFilters(list, { ...DEFAULT_FILTERS, sort: 'ai' }).map((x) => x.id);
    expect(sorted).toEqual(['b', 'd', 'a', 'c']);
    expect(parseFilters(JSON.stringify({ sort: 'ai' })).sort).toBe('ai');
  });
});

describe('seeding with the ai_feeds flag', () => {
  afterEach(() => vi.unstubAllEnvs());
  const inserted = async () => {
    const { db, log } = fakeDb((q) => (q.table === 'companies' && methods(q).includes('select') ? { data: [] } : {}));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await ensureCompaniesSeeded(db);
    return log
      .filter((q) => methods(q).includes('insert'))
      .map((q) => (q.calls.find((c) => c[0] === 'insert')![1] as { name: string }).name);
  };

  it('adds the AI boards only when the flag is on, and never a name twice', async () => {
    const off = await inserted();
    expect(off).not.toContain('Black Forest Labs');
    vi.stubEnv('RADAR_FLAGS', 'ai_feeds');
    const on = await inserted();
    expect(on).toContain('Black Forest Labs');
    expect(on.length).toBeGreaterThan(off.length);
    expect(new Set(on.map((n) => n.toLowerCase())).size).toBe(on.length);
  });
});
