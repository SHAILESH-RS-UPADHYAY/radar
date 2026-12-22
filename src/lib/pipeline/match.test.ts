import { describe, expect, it } from 'vitest';
import { titleKey, titleTwins, vaultMoves, type VaultRow } from './match';

describe('titleTwins', () => {
  it('reads a title without its team, place or level suffix', () => {
    expect(titleKey('Software Engineer - Platform')).toBe('software engineer');
    expect(titleKey('AI Engineer (Remote, India)')).toBe('ai engineer');
    expect(titleKey('Backend Engineer | Bengaluru')).toBe('backend engineer');
    expect(titleKey('C++ / C# Developer')).toBe('c++ c# developer');
  });
  it('gives a job without a vector the median similarity of open jobs with its title', () => {
    const jobs = [
      { id: 'a', title: 'AI Engineer' },
      { id: 'b', title: 'AI Engineer - Agents' },
      { id: 'c', title: 'AI Engineer (Remote)' },
      { id: 'd', title: 'Account Executive' },
    ];
    const twin = titleTwins(
      jobs,
      new Map([
        ['a', 0.7],
        ['b', 0.6],
        ['c', 0.65],
        ['d', 0.4],
      ]),
    );
    expect(twin('AI Engineer | London')).toBe(0.65);
    expect(twin('Account Executive')).toBe(0.4);
    expect(twin('Data Scientist')).toBeUndefined();
  });
});

describe('vaultMoves', () => {
  const row = (
    id: string,
    score: number,
    more: Partial<VaultRow> & { title?: string; exp?: string } = {},
  ): VaultRow => ({
    id,
    job_id: 'j' + id,
    status: 'new',
    auto_saved: false,
    score,
    reasoning: null,
    jobs: {
      title: more.title ?? 'AI Engineer ' + id,
      employer: null,
      experience_required: more.exp ?? null,
      companies: { name: 'Acme' },
    },
    ...more,
  });
  it('takes every new match at or above the bar, however many one company has', () => {
    const rows = [row('a', 90), row('b', 85), row('c', 70), row('d', 69)];
    expect(vaultMoves(rows, 70, 1, []).add.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
  it('keeps jobs over your max experience out of the Vault, and sends back those RADAR saved', () => {
    const rows = [
      row('a', 90, { exp: '1-3' }),
      row('b', 90, { exp: '3-5' }),
      row('c', 90, { title: 'Senior AI Engineer', exp: '1-3', status: 'saved', auto_saved: true }),
    ];
    expect(vaultMoves(rows, 70, 5, [], 2)).toMatchObject({ add: [{ id: 'a' }], drop: ['c'] });
    expect(vaultMoves(rows, 70, 5, []).add.map((r) => r.id)).toEqual(['a', 'b']);
    expect(vaultMoves(rows, 70, 5, []).drop).toEqual([]);
  });
  it('never saves a MAYBE job or a job abroad, and sends back one RADAR saved before', () => {
    const abroad = (id: string, more: Partial<VaultRow> = {}): VaultRow => {
      const r = row(id, 90, more);
      return { ...r, jobs: { ...r.jobs, location: 'Berlin, Germany', work_type: 'onsite' } };
    };
    const rows = [
      row('a', 90, { notes: 'Maybe: remote, needs the right to work in the United States' }),
      abroad('b'),
      abroad('c', { status: 'saved', auto_saved: true }),
      row('d', 90),
    ];
    const moves = vaultMoves(rows, 70, 1, []);
    expect(moves.add.map((r) => r.id)).toEqual(['d']);
    expect(moves.drop).toEqual(['c']);
  });
  it('sends what RADAR saved back once the bar rises past it, the role is too senior or was applied to elsewhere', () => {
    const saved = (id: string, score: number, more: Partial<VaultRow> & { title?: string; exp?: string } = {}) =>
      row(id, score, { status: 'saved', auto_saved: true, ...more });
    const rows = [
      saved('a', 92),
      saved('b', 78),
      saved('c', 95, { exp: '5+' }),
      saved('d', 90, { title: 'Backend Engineer' }),
      row('mine', 40, { status: 'saved' }),
    ];
    expect(vaultMoves(rows, 80, 1, [{ company: 'Acme', title: 'Backend Engineer' }]).drop).toEqual(['b', 'c', 'd']);
  });
  it('leaves out early estimates, too-senior roles and roles already applied to', () => {
    const rows = [
      row('est', 88, { reasoning: 'Early estimate from open jobs with the same title · Title matches' }),
      row('senior', 88, { title: 'Senior AI Engineer' }),
      row('twin', 88, { title: 'Backend Engineer' }),
      row('ok', 88),
    ];
    const applied = [{ company: 'Acme', title: 'Backend Engineer' }];
    expect(vaultMoves(rows, 80, 1, applied).add.map((r) => r.id)).toEqual(['ok']);
  });
  it('leaves out a role you applied to on another site, read from Gmail under a longer company name', () => {
    const rows = [row('emerson', 100, { title: 'AI Agent Project Engineer' }), row('ok', 88)];
    const applied = [{ company: 'Acme Human Resources', title: 'AI Agent Project Engineer', gmail: true }];
    expect(vaultMoves(rows, 80, 1, applied).add.map((r) => r.id)).toEqual(['ok']);
  });
});
