import { describe, expect, it } from 'vitest';
import { outreachDb, type Row } from '@/test/outreach-db';
import { dayStart, outreachStats } from './store';

describe('the counters', () => {
  const now = new Date('2026-12-25T20:00:00Z'); // 26 December, 01:30 in India
  const count = (list: Row[], tz = 'Asia/Kolkata') => {
    const { db, add } = outreachDb();
    for (const r of list)
      add('outreach_log', {
        user_id: 'ua',
        kind: 'cold_mail',
        status: 'sent',
        followup_due: null,
        last_reply_at: null,
        ...r,
      });
    return outreachStats(db, 'ua', tz, now);
  };

  it('go past the 1000 rows one read gives', async () => {
    const many = Array.from({ length: 2300 }, () => ({ sent_at: '2026-12-25T19:00:00Z' }));
    expect(await count(many)).toMatchObject({ today: 2300, week: 2300, total: 2300 });
    expect((await count(many.slice(0, 1000))).total).toBe(1000);
  });

  it('count by the calendar day of the time zone, and leave plans out', async () => {
    const list = [
      { sent_at: '2026-12-25T18:29:00Z' }, // yesterday in India
      { sent_at: '2026-12-25T18:31:00Z', kind: 'linkedin_connect', status: 'replied' },
      { sent_at: '2026-12-19T18:31:00Z', kind: 'yc_apply', status: 'applied', followup_due: '2026-12-26' },
      { sent_at: '2026-12-19T18:29:00Z', kind: 'followup', followup_due: '2026-12-27' },
      { sent_at: null, created_at: '2026-12-25T19:00:00Z', kind: 'gmail_draft' },
      { sent_at: null, kind: 'gmail_draft', status: 'drafted', followup_due: '2026-12-01' },
      { sent_at: '2026-01-01T00:00:00Z', kind: 'linkedin_dm', status: 'closed', followup_due: '2026-01-05' },
    ];
    const s = await count(list);
    expect(s).toMatchObject({ today: 2, week: 4, total: 6, replies: 1, due: 1 });
    expect(s.byKind).toEqual({
      dm: { today: 1, week: 1, total: 2 },
      mail: { today: 1, week: 2, total: 2 },
      linkedin_apply: { today: 0, week: 0, total: 0 },
      yc_apply: { today: 0, week: 1, total: 1 },
      careers_apply: { today: 0, week: 0, total: 0 },
    });
    expect((await count(list, 'UTC')).today).toBe(3);
  });
});

it('a day starts at that zone’s own midnight, also when the clocks change', () => {
  expect(dayStart('2026-12-25', 'Asia/Kolkata')).toBe('2026-12-24T18:30:00.000Z');
  expect(dayStart('2026-03-29', 'Europe/Berlin')).toBe('2026-03-28T23:00:00.000Z');
  expect(dayStart('2026-03-30', 'Europe/Berlin')).toBe('2026-03-29T22:00:00.000Z');
  expect(dayStart('2026-11-01', 'America/New_York')).toBe('2026-11-01T04:00:00.000Z');
});
