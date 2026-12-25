import { describe, expect, it } from 'vitest';
import type { MatchedJob, OpsEvent } from '@/components/dashboard/types';
import { called, fakeDb } from '@/lib/supabase/fake';
import { loadOutreach, loadSources, mergeOps, noteSource, type LoggedApply } from './merge';
import { cameFrom, platformOf, sourceCounts, type Source } from './origin';

const MAIL = 'https://mail.google.com/';
const row = (
  id: string,
  source: Source | null,
  company: string,
  title: string,
  applied_at: string,
  apply_url = MAIL,
  over: object = {},
) =>
  ({
    ...{ id, source, other_sources: [], status: 'applied', stage: 'applied', stage_changed_at: applied_at, applied_at },
    ...{ notes: null, events: [], last_event: null },
    job: { title, apply_url, form_url: apply_url, resolved_url: null, company: { name: company, provider: 'custom' } },
    ...over,
  }) as unknown as MatchedJob;
const logged = (id: string, company: string | null, job_title: string | null, over: Partial<LoggedApply> = {}) =>
  ({
    ...{ id, kind: 'linkedin_apply', status: 'applied', company, job_title, job_url: null, company_careers_url: null },
    ...{ sent_at: '2026-12-10T09:00:00+00:00', last_reply_at: null, notes: null, created_at: '2026-12-10T09:00:00Z' },
    ...over,
  }) as LoggedApply;
/** Each card as "id: source + others". */
const seen = (cards: MatchedJob[]) =>
  cards.map((m) => `${m.id}: ${[m.source, ...(m.other_sources ?? [])].join(' + ')}`);

const FORM = 'https://jobs.lever.co/alder/11111111-aaaa';
const radar = row('r', 'radar', 'Alder Labs', 'AI-Native Engineer, New Grad', '2026-12-10T10:00:00Z', FORM);

describe('one application, one card', () => {
  it('joins a mail to the row RADAR sent, the first source first and the newest stage kept', () => {
    const said: OpsEvent = { source: 'gmail', kind: 'rejection', summary: 'No', occurred_at: '2026-12-14T08:00:00Z' };
    const mail = row('g', 'gmail', 'Alder Labs', 'AI-Native Engineer', '2026-12-10T09:59:00Z', MAIL, {
      ...{ stage: 'rejected', stage_changed_at: '2026-12-14T08:00:00Z', events: [said] },
    });
    const cards = mergeOps([mail, radar], []);
    // The mail's clock is a minute early: a receipt never comes before what it confirms.
    expect(seen(cards)).toEqual(['r: radar + gmail']);
    expect(cards[0]).toMatchObject({ stage: 'rejected', last_event: said, applied_at: radar.applied_at });
  });

  it('joins a line of the outreach log by its link or by company, role and date', () => {
    const byLink = logged('1', 'Alder', 'Something else', {
      job_url: FORM + '/apply?utm_source=x',
      kind: 'careers_apply',
    });
    const byName = logged('2', 'Alder Labs Inc', 'AI-Native Engineer', { sent_at: '2026-12-20T00:00:00+00:00' });
    expect(seen(mergeOps([radar], [byLink]))).toEqual(['r: manual + radar']);
    expect(seen(mergeOps([radar], [byName]))).toEqual(['r: radar + manual']);
    // A day without a time does not count as earlier than what RADAR sent that day.
    const sameDay = logged('3', 'Alder Labs', 'AI-Native Engineer, New Grad', { sent_at: '2026-12-10T00:00:00+00:00' });
    expect(seen(mergeOps([radar], [sameDay]))).toEqual(['r: radar + manual']);
  });

  it('shows an application only the log knows, and joins the receipt that names no role', () => {
    const log = [logged('1', 'Birch', 'Data Engineer', { status: 'interview', last_reply_at: '2026-12-12T09:00:00Z' })];
    expect(mergeOps([], log)).toMatchObject([
      { id: 'outreach:1', source: 'manual', stage: 'interview', job: { title: 'Data Engineer' } },
    ]);
    const receipt = row('g', 'gmail', 'Birch', 'Application', '2026-12-10T09:01:00Z');
    const [card, ...more] = mergeOps([receipt], log);
    expect([seen([card]), card.job.title, more]).toEqual([['g: manual + gmail'], 'Data Engineer', []]);
  });

  it('keeps apart what is not one job', () => {
    const month = logged('1', 'Alder Labs', 'AI-Native Engineer, New Grad', { sent_at: '2026-10-01T09:00:00Z' });
    const other = logged('2', 'Alder Labs', 'Designer');
    const city = logged('3', 'Alder Labs', 'AI-Native Engineer, New Grad', {
      job_url: 'https://jobs.lever.co/alder/2222',
    });
    const twice = row(
      'r2',
      'radar',
      'Alder Labs',
      'AI-Native Engineer, New Grad',
      '2026-12-11T10:00:00Z',
      'https://jobs.lever.co/alder/3333',
    );
    expect(mergeOps([radar, twice], [month, other, city])).toHaveLength(5);
  });

  it('gives one mail to the nearest of two applications', () => {
    const later = row(
      'r2',
      'radar',
      'Alder Labs',
      'AI-Native Engineer, New Grad',
      '2026-12-15T10:00:00Z',
      'https://jobs.lever.co/alder/3333',
    );
    const mail = row('g', 'gmail', 'Alder Labs', 'AI-Native Engineer', '2026-12-15T10:01:00Z');
    expect(seen(mergeOps([radar, later, mail], []))).toEqual(['r: radar', 'r2: radar + gmail']);
  });
});

describe('noting a source', () => {
  const note = async (had: object, source: Source, error?: object) => {
    const { db, log } = fakeDb((q) => (q.calls[0][0] === 'select' ? { data: [{ id: 'a', ...had }], error } : {}));
    await noteSource(db, 'ua', ['a'], source);
    expect(log.every((q) => called(q, 'eq', 'user_id', 'ua'))).toBe(true);
    return log.flatMap((q) => q.calls.filter((c) => c[0] === 'update').map((c) => c[1]));
  };
  it('keeps the first and lists a later one once', async () => {
    expect(await note({ source: null, other_sources: [] }, 'gmail')).toEqual([{ source: 'gmail' }]);
    expect(await note({ source: 'radar', other_sources: [] }, 'gmail')).toEqual([{ other_sources: ['gmail'] }]);
    expect(await note({ source: 'radar', other_sources: ['gmail'] }, 'gmail')).toEqual([]);
    expect(await note({ source: 'radar', other_sources: [] }, 'radar')).toEqual([]);
  });
});

it('reads no source and no log on a database without migrations 052 and 053', async () => {
  const { db } = fakeDb(() => ({ data: null, error: { code: '42703', message: 'column does not exist' } }));
  expect(await loadSources(db, 'ua')).toBeNull();
  expect(await loadOutreach(db, 'ua')).toEqual([]);
  await noteSource(db, 'ua', ['a'], 'radar');
});

it('leaves plans and messages of the log out', async () => {
  const { db, log } = fakeDb();
  await loadOutreach(db, 'ua');
  expect(called(log[0], 'in', 'kind', ['linkedin_apply', 'yc_apply', 'careers_apply'])).toBe(true);
  const statuses = log[0].calls.find((c) => c[0] === 'in' && c[1] === 'status')![2] as string[];
  expect(statuses).toContain('applied');
  expect(statuses).not.toContain('planned');
});

describe('platforms and counts', () => {
  const at = (url: string, over: object = {}) => platformOf(row('x', 'radar', 'Acme', 'Dev', '', url, over));
  const mail = (summary: string) =>
    at(MAIL, { events: [{ source: 'gmail', kind: 'received', summary, occurred_at: '' }] });
  it('reads the platform from the log, the link or the mail', () => {
    expect(at('https://in.linkedin.com/jobs/view/12345')).toBe('linkedin');
    expect(at('https://www.workatastartup.com/jobs/1')).toBe('yc');
    expect(at('https://news.ycombinator.com/item?id=1')).toBe('other');
    expect(at('https://in.indeed.com/viewjob?jk=1')).toBe('indeed');
    expect(at('https://www.naukri.com/job-1')).toBe('naukri');
    expect(at('https://remotive.com/jobs/1')).toBe('other');
    expect(at(FORM)).toBe('careers');
    expect(at(FORM, { apply_kind: 'yc_apply' })).toBe('yc');
    expect(mail('Asha, your application was sent to Acme — LinkedIn')).toBe('linkedin');
    expect(mail('Thank you for applying — Acme Hiring Team')).toBe('careers');
    expect(at(MAIL)).toBe('other');
  });

  it('counts each chip with the other filter as it is, and the three add up', () => {
    const li = 'https://www.linkedin.com/jobs/view/12345';
    const rows = [
      row('1', 'radar', 'A', 'x', '', FORM, { other_sources: ['gmail'] }),
      row('2', 'radar', 'B', 'x', '', li),
      row('3', 'gmail', 'C', 'x', '', li),
      row('4', 'manual', 'D', 'x', '', FORM),
      row('5', null, 'E', 'x', '', FORM), // marked in the page a moment ago
    ];
    expect(sourceCounts(rows, { source: null, platform: null })).toMatchObject({
      ...{ all: 5, source: { radar: 3, gmail: 1, manual: 1 }, platform: { linkedin: 2, careers: 3, yc: 0 } },
    });
    expect(sourceCounts(rows, { source: 'radar', platform: 'linkedin' })).toMatchObject({
      ...{ all: 2, source: { radar: 1, gmail: 1, manual: 0 }, platform: { linkedin: 1, careers: 2 } },
    });
    expect(rows.filter((m) => cameFrom(m, { source: 'gmail', platform: null })).map((m) => m.id)).toEqual(['3']);
  });
});
