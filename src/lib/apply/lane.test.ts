import { describe, expect, it } from 'vitest';
import { applyLane, postingKey } from './lane';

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
});
