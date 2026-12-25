import { describe, expect, it } from 'vitest';
import { emailKey, jobUrlKey, keysOf, NewEntry, profileKey } from './entry';

describe('one spelling per person, address and job', () => {
  it('reads a LinkedIn profile the same from every country, language and tracking link', () => {
    for (const url of [
      'https://www.linkedin.com/in/Asha-Rao-12/',
      'linkedin.com/in/asha-rao-12?utm_source=share',
      'https://in.linkedin.com/in/asha-rao-12/details/experience/',
      'http://linkedin.com/in/asha-rao-12/en#about',
    ])
      expect(profileKey(url), url).toBe('linkedin.com/in/asha-rao-12');
    expect(profileKey('https://www.linkedin.com/in/asha-rao-13')).not.toBe('linkedin.com/in/asha-rao-12');
    expect(profileKey('  ')).toBeNull();
    expect(profileKey('https://x.io/%')).toBe('x.io/%');
  });
  it('reads an address without case or mailto', () => {
    expect(emailKey(' mailto:Asha@X.io?subject=hi')).toBe('asha@x.io');
    expect(emailKey('')).toBeNull();
  });
  it('reads a job by its number, or by its link without tracking', () => {
    const li = 'linkedin.com/jobs/4012345678';
    expect(jobUrlKey('https://www.linkedin.com/jobs/view/ai-engineer-at-acme-4012345678/?refId=a')).toBe(li);
    expect(jobUrlKey('https://in.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=ai')).toBe(li);
    expect(jobUrlKey('https://jobs.lever.co/acme/ab-1/apply?lever-source=LinkedIn')).toBe('jobs.lever.co/acme/ab-1');
    expect(jobUrlKey('https://acme.io/careers?gh_jid=77&utm_source=x')).toBe('greenhouse/77');
    expect(jobUrlKey('https://boards.greenhouse.io/acme/jobs/77')).toBe('greenhouse/77');
    // A number the site itself needs stays: these are two jobs.
    expect(jobUrlKey('https://acme.io/job?id=1')).not.toBe(jobUrlKey('https://acme.io/job?id=2'));
  });
});

describe('the same act', () => {
  const key = (e: object) => keysOf(NewEntry.parse(e)).dedupe_key;
  const person_profile_url = 'https://linkedin.com/in/asha';
  it('is one row whoever logs it, and another kind of act is another row', () => {
    expect(key({ kind: 'linkedin_dm', person_profile_url })).toBe(
      key({
        kind: 'linkedin_dm',
        person_profile_url: 'in.linkedin.com/in/Asha/',
        person_name: 'Asha',
        done_by: 'duet',
      }),
    );
    expect(key({ kind: 'linkedin_dm', person_profile_url })).not.toBe(
      key({ kind: 'linkedin_connect', person_profile_url }),
    );
  });
  it('is one row for a draft and the mail it became, and for one job applied to on two sites', () => {
    expect(key({ kind: 'gmail_draft', person_email: 'A@x.io' })).toBe(
      key({ kind: 'cold_mail', person_email: 'a@x.io' }),
    );
    const job_url = 'https://jobs.lever.co/acme/1';
    expect(key({ kind: 'careers_apply', job_url })).toBe(key({ kind: 'linkedin_apply', job_url }));
  });
  it('without a link goes by the company, the person and the title', () => {
    expect(key({ kind: 'yc_apply', company: 'Acme, Inc.', job_title: 'AI Engineer' })).toBe(
      key({ kind: 'yc_apply', company: 'acme', job_title: 'AI  engineer' }),
    );
    expect(key({ kind: 'yc_apply', company: 'Acme', job_title: 'AI Engineer' })).not.toBe(
      key({ kind: 'yc_apply', company: 'Acme', job_title: 'Data Engineer' }),
    );
  });
  it('counts a follow-up once a day', () => {
    const f = { kind: 'followup', person_profile_url };
    expect(key({ ...f, sent_at: '2026-12-25' })).toBe(key({ ...f, sent_at: '2026-12-25T10:00:00Z' }));
    expect(key({ ...f, sent_at: '2026-12-25' })).not.toBe(key({ ...f, sent_at: '2027-01-01' }));
  });
});

describe('a new entry', () => {
  it('needs someone or something it was for, and only http links', () => {
    expect(NewEntry.safeParse({ kind: 'linkedin_dm' }).success).toBe(false);
    expect(NewEntry.safeParse({ kind: 'linkedin_dm', company: 'Acme', job_url: 'javascript:alert(1)' }).success).toBe(
      false,
    );
    expect(NewEntry.safeParse({ kind: 'linkedin_dm', company: 'Acme', job_url: '', person_email: '' }).success).toBe(
      true,
    );
    expect(NewEntry.safeParse({ kind: 'linkedin_dm', company: 'Acme', user_id: 'x' }).success).toBe(false);
  });
});
