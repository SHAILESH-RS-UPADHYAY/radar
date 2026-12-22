import { describe, expect, it } from 'vitest';
import { applyLane, postingKey, postingUrl } from './lane';

const j = (apply_url: string, resolved_url: string | null = null) => ({ apply_url, resolved_url, form_url: null });

describe('applyLane', () => {
  it('sorts each job to RADAR or you', () => {
    expect(applyLane(j('https://job-boards.greenhouse.io/x/jobs/1'))).toEqual({ lane: 'auto', via: 'ATS' });
    expect(applyLane(j('https://jobs.ashbyhq.com/x/1'))).toEqual({ lane: 'auto', via: 'ATS' });
    expect(applyLane(j('https://in.indeed.com/viewjob?jk=1')).via).toBe('INDEED');
    expect(applyLane(j('https://www.linkedin.com/jobs/view/1/')).via).toBe('LINKEDIN');
    expect(applyLane(j('https://visa.wd5.myworkdayjobs.com/x')).via).toBe('WORKDAY');
    expect(applyLane(j('https://4dayweek.io/job/1')).via).toBe('BOARD');
    expect(applyLane(j('https://careers.acme.com/1')).via).toBe('SITE');
  });
  it('a board job resolved to its employer ATS goes to RADAR', () => {
    expect(applyLane(j('https://in.indeed.com/viewjob?jk=1', 'https://jobs.lever.co/x/1')).lane).toBe('auto');
  });
});

describe('postingKey', () => {
  it('the same posting reached by different links has one key', () => {
    const a = postingKey('https://jobs.smartrecruiters.com/oneclick-ui/company/X/publication/fc4a?dcr_ci=X');
    expect(postingKey('https://jobs.smartrecruiters.com/oneclick-ui/company/X/publication/fc4a/')).toBe(a);
    expect(postingKey('https://jobs.lever.co/e/123/apply')).toBe(postingKey('https://jobs.lever.co/e/123'));
    expect(postingKey('https://jobs.lever.co/e/124')).not.toBe(postingKey('https://jobs.lever.co/e/123'));
  });

  it('a Jobs by Workable listing is one posting with or without its title in the link', () => {
    const a = postingKey('https://jobs.workable.com/view/1NA2K6nYoSsytq6bSksL4h/remote-ai-engineer-in-india-at-pavago');
    expect(a).toBe('jobs.workable.com/view/1na2k6nyossytq6bsksl4h');
    expect(postingKey('https://jobs.workable.com/view/1NA2K6nYoSsytq6bSksL4h')).toBe(a);
    expect(postingKey('https://jobs.workable.com/view/1NA2K6nYoSsytq6bSksL4h/remote-ai-engineer/apply?x=1')).toBe(a);
    expect(postingKey('https://jobs.workable.com/view/or2XHWZxSZeMviKxng7Xgp/remote-ai-engineer')).not.toBe(a);
    expect(applyLane({ apply_url: 'https://jobs.workable.com/view/1NA2K6nYoSsytq6bSksL4h/x' })).toEqual({
      lane: 'auto',
      via: 'ATS',
    });
  });
});

describe('postingKey ids', () => {
  it('two Greenhouse embeds are two postings; an embed and its board page are one', () => {
    const a = postingKey('https://job-boards.greenhouse.io/embed/job_app?for=digicert&token=1');
    expect(a).not.toBe(postingKey('https://job-boards.greenhouse.io/embed/job_app?for=gitlab&token=2'));
    expect(postingKey('https://job-boards.greenhouse.io/digicert/jobs/1')).toBe(a);
  });
  it("jobs on one page of a company's own site differ by the id in the query", () => {
    for (const [page, id] of [
      ['https://acme.com/careers', 'ashby_jid'],
      ['https://acme.com/jobs', 'gh_jid'],
      ['https://acme.taleo.net/careersection/2/jobdetail.ftl', 'job'],
      ['https://recruiting.ultipro.com/ACM1/JobBoard/a/OpportunityDetail', 'opportunityId'],
    ]) {
      expect(postingKey(`${page}?${id}=1&utm_source=x`), id).toBe(postingKey(`${page}/?${id}=1`));
      expect(postingKey(`${page}?${id}=1`), id).not.toBe(postingKey(`${page}?${id}=2`));
    }
  });
  it('Indeed jobs differ by jk; a mail link is no posting', () => {
    expect(postingKey('https://in.indeed.com/viewjob?jk=a')).not.toBe(postingKey('https://in.indeed.com/viewjob?jk=b'));
    expect(postingKey('https://mail.google.com/mail/u/0')).toBeNull();
  });
});

describe('postingUrl', () => {
  const job = (apply_url: string, resolved_url: string | null = null) => ({
    apply_url,
    resolved_url,
    title: "'AI Solutions Engineer'",
    company: { name: 'Acme' },
  });
  it('opens the posting, never the Gmail inbox', () => {
    expect(postingUrl(job('https://jobs.lever.co/acme/1'))).toBe('https://jobs.lever.co/acme/1');
    expect(postingUrl(job('https://in.indeed.com/x', 'https://boards.greenhouse.io/acme/jobs/2'))).toBe(
      'https://boards.greenhouse.io/acme/jobs/2',
    );
    expect(postingUrl(job('https://mail.google.com/'))).toBe(
      'https://www.google.com/search?q=' + encodeURIComponent('Acme AI Solutions Engineer job'),
    );
  });
});
