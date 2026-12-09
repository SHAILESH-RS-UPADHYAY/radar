import { describe, expect, it } from 'vitest';
import { findEmployerPosting, isBoardUrl, slugsFor, titleScore } from './employer';

describe('employer posting lookup', () => {
  it('knows board links from employer forms', () => {
    expect(isBoardUrl('https://in.indeed.com/viewjob?jk=1')).toBe(true);
    expect(isBoardUrl('https://4dayweek.io/job/x')).toBe(true);
    expect(isBoardUrl('https://job-boards.greenhouse.io/bloomreach/jobs/1')).toBe(false);
    expect(isBoardUrl('https://jobs.ashbyhq.com/reducto?utm_source=Qp0OepaMn9')).toBe(true);
    expect(isBoardUrl('https://jobs.ashbyhq.com/reducto/aac35219-c38c-4490-8050-cee52e7dcf6b')).toBe(false);
    expect(isBoardUrl('https://jobs.lever.co/acme')).toBe(true);
  });

  it('turns a company name into board slugs', () => {
    expect(slugsFor('Logic Monitor Inc.')).toEqual(['logicmonitor', 'logic-monitor', 'logic']);
    expect(slugsFor('Bloomreach')).toEqual(['bloomreach']);
  });

  it('scores titles', () => {
    expect(titleScore('Software Engineer II (Fullstack)', 'Software Engineer II')).toBe(1);
    expect(titleScore('Software Engineer - AI', 'QA Engineer')).toBeLessThan(0.75);
  });

  it('picks the same-titled role and gives the board URL', async () => {
    const get = async (url: string) =>
      url.includes('greenhouse') && url.includes('/bloomreach/')
        ? {
            jobs: [
              { id: 1, title: 'HR Generalist' },
              { id: 8088545, title: 'Software Engineer II (Fullstack)' },
            ],
          }
        : null;
    expect(await findEmployerPosting('Bloomreach', 'Software Engineer II (Fullstack)', get)).toBe(
      'https://job-boards.greenhouse.io/bloomreach/jobs/8088545',
    );
    expect(await findEmployerPosting('Bloomreach', 'Chief Pilot', get)).toBeNull();
  });
});

it('titleScore reads ML as machine learning', () => {
  expect(titleScore('ML Engineer', 'Machine Learning Engineer')).toBe(1);
});
