import { describe, expect, it } from 'vitest';
import { ASKED } from './store';
import { parseLog, toCsv } from './table';
import type { Entry } from './entry';

const one = (csv: string) => parseLog(csv).rows[0].entry!;
const status = (said: string) => one(`Company,Job link,Status\nAcme,https://x.example/1,"${said}"`).status;

describe('what a log says in its own words', () => {
  it('takes what stands first as the act', () => {
    for (const said of ['Applied (Easy Apply)', 'Applied, response pending', 'Applied'])
      expect(status(said)).toBe('applied');
    const mail = (said: string) => one(`Name,Email,Status\nAsha,asha@acme.example,"${said}"`).status;
    expect(mail('Sent, follow up later')).toBe('sent');
    expect(mail('Sent, she replied')).toBe('replied');
  });
  it('never takes an act that did not happen for one that did', () => {
    for (const said of [
      'to be sent',
      'not messaged',
      'not connected',
      'not yet applied',
      'unsent',
      'in progress',
      'hot lead',
    ])
      expect(status(said), said).toBe('planned');
    expect(status('bounced')).toBe('closed');
  });
  it('knows an answer from none', () => {
    const reply = (said: string) => one(`Name,Email,Status,Reply\nAsha,asha@acme.example,sent,${said}`).status;
    expect(['not yet', 'none yet', 'waiting', 'no'].map(reply)).toEqual(['sent', 'sent', 'sent', 'sent']);
    expect(reply('yes')).toBe('replied');
    const dated = one('Name,Email,Status,Replied on\nAsha,asha@acme.example,sent,24 Dec 2026');
    expect(dated).toMatchObject({ status: 'replied', last_reply_at: '2026-12-24' });
  });
  it('gives a plain link to the job in a job tracker, and to the person in a list of people', () => {
    const job = 'https://careers.acme.example/roles/7';
    const row = one(`Company,Job title,Recruiter,Link,Status\nAcme,AI Engineer,Asha,${job},Applied`);
    expect(row.job_url).toBe(job);
    expect(row.person_profile_url).toBeUndefined();
    expect(one(`Name,Link\nAsha,https://asha.example/me`).person_profile_url).toBe('https://asha.example/me');
  });
  it('leaves the id of its own export out of the notes', () => {
    const own = {
      id: 'a1b2c3d4-0000-4000-8000-000000000601',
      kind: 'other',
      status: 'sent',
      person_name: 'Asha',
      tags: [],
    };
    expect(one(toCsv([own as unknown as Entry])).notes).toBeUndefined();
  });
});

it('the check refuses what it cannot look up', () => {
  expect(ASKED.email('Asha Rao <Asha@Acme.example>')).toBe('asha@acme.example');
  expect([ASKED.email('asha rao'), ASKED.profile('asha-rao'), ASKED.job('4012345678')]).toEqual([null, null, null]);
  expect(ASKED.profile('linkedin.com/in/asha-rao')).toBe('linkedin.com/in/asha-rao');
});
